-- ============================================================
-- DOEZ CBS — Master Lookup Loader (CSV + System Lookups)
-- Run: psql -U doez_cbs_user -d doez_cbs_db -f db_load_lookups.sql
-- Must be run from the directory containing the csv/ subfolder.
-- ============================================================

-- ============================================================
-- SECTION 1: TEMPORARY STAGING TABLES
-- ============================================================
CREATE TEMP TABLE _stage_2 (
    code VARCHAR(100),
    name VARCHAR(500)
);

CREATE TEMP TABLE _stage_3 (
    code  VARCHAR(100),
    name  VARCHAR(500),
    extra TEXT
);

CREATE TEMP TABLE _stage_4 (
    col1 VARCHAR(100),
    col2 VARCHAR(500),
    col3 VARCHAR(100),
    col4 VARCHAR(500)
);

CREATE TEMP TABLE _stage_5 (
    col1 VARCHAR(100),
    col2 VARCHAR(500),
    col3 VARCHAR(100),
    col4 VARCHAR(500),
    col5 TEXT
);

CREATE TEMP TABLE _stage_6 (
    col1 VARCHAR(100),
    col2 VARCHAR(500),
    col3 TEXT,
    col4 TEXT,
    col5 TEXT,
    col6 TEXT
);

CREATE TEMP TABLE _stage_8 (
    col1 VARCHAR(100),
    col2 VARCHAR(500),
    col3 VARCHAR(100),
    col4 VARCHAR(500),
    col5 VARCHAR(100),
    col6 VARCHAR(500),
    col7 VARCHAR(100),
    col8 VARCHAR(500)
);

CREATE TEMP TABLE _stage_10 (
    v_code VARCHAR(100),
    v_name VARCHAR(500),
    c_code VARCHAR(100),
    c_name VARCHAR(500),
    s_code VARCHAR(100),
    s_name VARCHAR(500),
    d_code VARCHAR(100),
    d_name VARCHAR(500),
    p_code VARCHAR(100),
    p_name VARCHAR(500)
);

-- ============================================================
-- SECTION 2: 2-COLUMN CSV DATASETS
-- ============================================================

-- ---------- 1. Account Ownership ----------
\copy _stage_2 FROM 'csv/Account_Ownership.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'ACCOUNT_OWNERSHIP', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 2. Account Status ----------
\copy _stage_2 FROM 'csv/Account_Status.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'ACCOUNT_STATUS', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 3. Action Taken ----------
\copy _stage_2 FROM 'csv/Action_Taken.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'ACTION_TAKEN', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 4. Age Bucket ----------
\copy _stage_2 FROM 'csv/Age_Bucket.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'AGE_BUCKET', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 5. Anticipated Maturity Tenor Code ----------
\copy _stage_2 FROM 'csv/Anticipated_Mat_Tenor_Code.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'ANTICIPATED_MAT_TENOR_CODE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 6. Assets / Liabilities Flag ----------
\copy _stage_2 FROM 'csv/Assets_Liabilities_Flag.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'ASSETS_LIABILITIES_FLAG', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 7. Bounce Cheque Reasons ----------
\copy _stage_2 FROM 'csv/Bounce_Cheque_Reason.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'BOUNCE_CHEQUE_REASON', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 8. Branch Category ----------
\copy _stage_2 FROM 'csv/Branch_Category.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'BRANCH_CATEGORY', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 9. Branch Category 2 ----------
\copy _stage_2 FROM 'csv/Branch_Category_2.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'BRANCH_CATEGORY_2', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 10. Card Products ----------
\copy _stage_2 FROM 'csv/Card_Product.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'CARD_PRODUCT', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 11. Card Types ----------
\copy _stage_2 FROM 'csv/Card_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'CARD_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 12. CAR Credit Quantity List ----------
\copy _stage_2 FROM 'csv/CAR_Credit_Qty_List.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'CAR_CREDIT_QTY_LIST', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 13. CAR Level of Application ----------
\copy _stage_2 FROM 'csv/CAR_Level_Of_Application.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'CAR_LEVEL_OF_APPLICATION', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 14. CAR Lines ----------
\copy _stage_2 FROM 'csv/CAR_Lines.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'CAR_LINES', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 15. CAR Off-Balance Sheet Category ----------
\copy _stage_2 FROM 'csv/CAR_Off_BS_Category.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'CAR_OFF_BS_CATEGORY', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 16. CAR Tier Instrument Types ----------
\copy _stage_2 FROM 'csv/CAR_Tier_Instrument_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'CAR_TIER_INSTRUMENT_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 17. Coffee Types ----------
\copy _stage_2 FROM 'csv/Coffee_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'COFFEE_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 18. Committee Types ----------
\copy _stage_2 FROM 'csv/Committee_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'COMMITTEE_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 19. Credit Categories ----------
\copy _stage_2 FROM 'csv/Credit_Category.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'CREDIT_CATEGORY', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 20. Credit Nature ----------
\copy _stage_2 FROM 'csv/Credit_Nature.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'CREDIT_NATURE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 21. Cross Border Clearance Types ----------
\copy _stage_2 FROM 'csv/Cross_Border_Clearance_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'CROSS_BORDER_CLEARANCE_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 22. Currencies ----------
\copy _stage_2 FROM 'csv/CURRENCIES_CODE_AND_COUNTRY.CSV' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'CURRENCY', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 23. Custom Categories ----------
\copy _stage_2 FROM 'csv/Custom_Category.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'CUSTOM_CATEGORY', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 24. Day Sessions ----------
\copy _stage_2 FROM 'csv/Day_Session.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'DAY_SESSION', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 25. District Codes ----------
\copy _stage_2 FROM 'csv/District_Code.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'DISTRICT_CODE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 26. Downtime Reason Types ----------
\copy _stage_2 FROM 'csv/DownTime_Reason_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'DOWNTIME_REASON_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 27. Economic Sectors ----------
\copy _stage_2 FROM 'csv/economic_sector.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'ECONOMIC_SECTOR', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 28. Education Levels ----------
\copy _stage_2 FROM 'csv/Education.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'EDUCATION', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 29. Fraud Perpetrators (Fraud By) ----------
\copy _stage_2 FROM 'csv/fraud_by.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'FRAUD_BY', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 30. Fraud Report Types ----------
\copy _stage_2 FROM 'csv/Fraud_Report_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'FRAUD_REPORT_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 31. Fraud Transaction Statuses ----------
\copy _stage_2 FROM 'csv/Fraud_Txn_Status.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'FRAUD_TXN_STATUS', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 32. Fraud Types ----------
\copy _stage_2 FROM 'csv/Fraud_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'FRAUD_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 33. Freeze Statuses ----------
\copy _stage_2 FROM 'csv/Freeze_Status.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'FREEZE_STATUS', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 34. FX Client Flags ----------
\copy _stage_2 FROM 'csv/fx_client_flag.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'FX_CLIENT_FLAG', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 35. GL Enrichment IDs ----------
\copy _stage_2 FROM 'csv/GL_Enrich_ID.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'GL_ENRICH_ID', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 36. GL Types ----------
\copy _stage_2 FROM 'csv/GL_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'GL_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 37. Grade Codes ----------
\copy _stage_2 FROM 'csv/Grade_Code.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'GRADE_CODE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 38. Identity Verification Methods ----------
\copy _stage_2 FROM 'csv/Identity_Verified.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'IDENTITY_VERIFIED', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 39. ID Types ----------
\copy _stage_2 FROM 'csv/id_type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'ID_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 40. Import / Export Indicators ----------
\copy _stage_2 FROM 'csv/Import_Export_Ind.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'IMPORT_EXPORT_INDICATOR', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 41. Income Frequency ----------
\copy _stage_2 FROM 'csv/income_frequence.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'INCOME_FREQUENCY', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 42. Insider Types ----------
\copy _stage_2 FROM 'csv/Insider_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'INSIDER_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 43. Legal Status ----------
\copy _stage_2 FROM 'csv/legal_status.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'LEGAL_STATUS', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 44. Loan Reschedule Types ----------
\copy _stage_2 FROM 'csv/Loan_Reschedule_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'LOAN_RESCHEDULE_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 45. Marital Status ----------
\copy _stage_2 FROM 'csv/marital_status.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'MARITAL_STATUS', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 46. Material Impact Flags ----------
\copy _stage_2 FROM 'csv/Material_Impact.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'MATERIAL_IMPACT', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 47. Merchant Types ----------
\copy _stage_2 FROM 'csv/Merchant_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'MERCHANT_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 48. Management Member Types ----------
\copy _stage_2 FROM 'csv/MGT_Member_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'MGT_MEMBER_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 49. Occupations ----------
\copy _stage_2 FROM 'csv/occupation.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'OCCUPATION', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 50. Performance Classes ----------
\copy _stage_2 FROM 'csv/Performance_Class.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'PERFORMANCE_CLASS', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 51. Production Company List ----------
\copy _stage_2 FROM 'csv/Production_Company_List.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'PRODUCTION_COMPANY_LIST', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 52. Province List ----------
\copy _stage_2 FROM 'csv/Province_List.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'PROVINCE_LIST', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 53. Regimes ----------
\copy _stage_2 FROM 'csv/Regime.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'REGIME', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 54. Relationship Types ----------
\copy _stage_2 FROM 'csv/relationship.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'RELATIONSHIP_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 55. Remittance Types ----------
\copy _stage_2 FROM 'csv/Remittance_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'REMITTANCE_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 56. Repayment Frequency ----------
\copy _stage_2 FROM 'csv/Repayment_Frequency.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'REPAYMENT_FREQUENCY', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 57. Report Flags ----------
\copy _stage_2 FROM 'csv/Report_Flag.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'REPORT_FLAG', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 58. Residents Flags ----------
\copy _stage_2 FROM 'csv/Residents_Flag.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'RESIDENTS_FLAG', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 59. Revenue Collection Sub Types ----------
\copy _stage_2 FROM 'csv/Revenue_Collection_Sub_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'REVENUE_COLLECTION_SUB_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 60. Revenue Collection Types ----------
\copy _stage_2 FROM 'csv/Revenue_Collection_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'REVENUE_COLLECTION_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 61. Revenue Transaction Types ----------
\copy _stage_2 FROM 'csv/Revenue_Transaction_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'REVENUE_TRANSACTION_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 62. Role Codes ----------
\copy _stage_2 FROM 'csv/Role_Code.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'ROLE_CODE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 63. Salutations ----------
\copy _stage_2 FROM 'csv/salutations.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'SALUTATION', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 64. Senior Management Company Types ----------
\copy _stage_2 FROM 'csv/Senior_MGT_Company_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'SENIOR_MGT_COMPANY_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 65. Source IDs ----------
\copy _stage_2 FROM 'csv/Source_ID.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'SOURCE_ID', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 66. Staff Statuses ----------
\copy _stage_2 FROM 'csv/Staff_Status.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'STAFF_STATUS', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 67. Sub Branch Flags ----------
\copy _stage_2 FROM 'csv/Sub_Branch_Flag.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'SUB_BRANCH_FLAG', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 68. Switch Session Categories ----------
\copy _stage_2 FROM 'csv/Switch_Session_Category.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'SWITCH_SESSION_CATEGORY', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 69. Terminal Locations ----------
\copy _stage_2 FROM 'csv/Terminal_Location.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'TERMINAL_LOCATION', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 70. Terminal Statuses ----------
\copy _stage_2 FROM 'csv/Terminal_Status.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'TERMINAL_STATUS', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 71. Transaction Channels ----------
\copy _stage_2 FROM 'csv/transaction_channel.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'TRANSACTION_CHANNEL', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 72. Transaction Types ----------
\copy _stage_2 FROM 'csv/transaction_type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'TRANSACTION_TYPE', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;

-- ---------- 73. Trust Account Flags ----------
\copy _stage_2 FROM 'csv/Trust_Account_Flag.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'TRUST_ACCOUNT_FLAG', TRIM(code), TRIM(name)
  FROM _stage_2
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_2;


-- ============================================================
-- SECTION 3: MULTI-COLUMN CSV DATASETS
-- ============================================================

-- ---------- 74. Account Types (with sub-classification) ----------
\copy _stage_3 FROM 'csv/account_type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name, description)
SELECT 'ACCOUNT_TYPE', TRIM(code), TRIM(name), TRIM(extra)
  FROM _stage_3
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name, description = COALESCE(EXCLUDED.description, lookup_values.description);
TRUNCATE _stage_3;

-- ---------- 75. CAR Nature of Items ----------
\copy _stage_3 FROM 'csv/CAR_Nature_Of_Items.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name, description)
SELECT 'CAR_NATURE_OF_ITEMS', TRIM(code), TRIM(name), TRIM(extra)
  FROM _stage_3
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name, description = COALESCE(EXCLUDED.description, lookup_values.description);
TRUNCATE _stage_3;

-- ---------- 76. Collateral Types & Loan Collateral Types ----------
\copy _stage_3 FROM 'csv/Collateral_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name, description)
SELECT 'COLLATERAL_TYPE', TRIM(code), TRIM(name), TRIM(extra)
  FROM _stage_3
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name, description = COALESCE(EXCLUDED.description, lookup_values.description);

INSERT INTO lookup_values (domain, code, name, description)
SELECT 'LOAN_COLLATERAL_TYPE', TRIM(code), TRIM(name), TRIM(extra)
  FROM _stage_3
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name, description = COALESCE(EXCLUDED.description, lookup_values.description);
TRUNCATE _stage_3;

-- ---------- 77. Contract Statuses ----------
\copy _stage_6 FROM 'csv/Contract_Status.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name, description)
SELECT 'CONTRACT_STATUS', TRIM(col1), TRIM(col2), TRIM(col3)
  FROM _stage_6
 WHERE col1 IS NOT NULL AND TRIM(col1) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name, description = COALESCE(EXCLUDED.description, lookup_values.description);
TRUNCATE _stage_6;

-- ---------- 78. Economic Sub Sectors (ISIC) & Level 5 Sectors ----------
\copy _stage_4 FROM 'csv/Economic_Sub_Sector_Code_ISIC.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name, description)
SELECT 'ECONOMIC_SUB_SECTOR', TRIM(col3), TRIM(col4), TRIM(col2)
  FROM _stage_4
 WHERE col3 IS NOT NULL AND TRIM(col3) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name, description = COALESCE(EXCLUDED.description, lookup_values.description);

INSERT INTO lookup_values (domain, code, name)
SELECT DISTINCT 'ECONOMIC_SECTOR_L5', TRIM(col1), TRIM(col2)
  FROM _stage_4
 WHERE col1 IS NOT NULL AND TRIM(col1) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_4;

-- ---------- 79. Fraud Schemes ----------
\copy _stage_3 FROM 'csv/fraud_schema.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name, description)
SELECT 'FRAUD_SCHEME', TRIM(code), TRIM(name), TRIM(extra)
  FROM _stage_3
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name, description = COALESCE(EXCLUDED.description, lookup_values.description);
TRUNCATE _stage_3;

-- ---------- 80. FRL Financial Reporting Lines & Types ----------
\copy _stage_8 FROM 'csv/FRL_Lines.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name, description)
SELECT DISTINCT 'FRL_LINES', TRIM(col1), TRIM(col2), TRIM(col4)
  FROM _stage_8
 WHERE col1 IS NOT NULL AND TRIM(col1) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name, description = COALESCE(EXCLUDED.description, lookup_values.description);

INSERT INTO lookup_values (domain, code, name)
SELECT DISTINCT 'FRL_TYPE', TRIM(col3), TRIM(col4)
  FROM _stage_8
 WHERE col3 IS NOT NULL AND TRIM(col3) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_8;

-- ---------- 81. FX Transaction Types ----------
\copy _stage_4 FROM 'csv/FX_Transaction_Type.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name, description)
SELECT 'FX_TRANSACTION_TYPE', TRIM(col1), TRIM(col2), TRIM(col3)
  FROM _stage_4
 WHERE col1 IS NOT NULL AND TRIM(col1) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name, description = COALESCE(EXCLUDED.description, lookup_values.description);
TRUNCATE _stage_4;

-- ---------- 82. Institutional Sector Codes ----------
\copy _stage_3 FROM 'csv/Institutional_Sector_Code.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name, description)
SELECT 'INSTITUTIONAL_SECTOR_CODE', TRIM(code), TRIM(name), TRIM(extra)
  FROM _stage_3
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name, description = COALESCE(EXCLUDED.description, lookup_values.description);
TRUNCATE _stage_3;

-- ---------- 83. Banking Products ----------
\copy _stage_3 FROM 'csv/Product.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name)
SELECT 'PRODUCT', TRIM(code), TRIM(name)
  FROM _stage_3
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;
TRUNCATE _stage_3;

-- ---------- 84. Terminal Functionality ----------
\copy _stage_3 FROM 'csv/Terminal_Functionality.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name, description)
SELECT 'TERMINAL_FUNCTIONALITY', TRIM(code), TRIM(name), TRIM(extra)
  FROM _stage_3
 WHERE code IS NOT NULL AND TRIM(code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name, description = COALESCE(EXCLUDED.description, lookup_values.description);
TRUNCATE _stage_3;

-- ---------- 85. Transaction Codes ----------
\copy _stage_5 FROM 'csv/Transaction_Code.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')
INSERT INTO lookup_values (domain, code, name, description)
SELECT DISTINCT 'TRANSACTION_CODE', TRIM(col3), TRIM(col4), TRIM(col5)
  FROM _stage_5
 WHERE col3 IS NOT NULL AND TRIM(col3) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name, description = COALESCE(EXCLUDED.description, lookup_values.description);
TRUNCATE _stage_5;

-- ---------- 86. Administrative Hierarchy (Villages, Cells, Sectors, Districts, Provinces) ----------
\copy _stage_10 FROM 'csv/Sector_List.csv' WITH (FORMAT csv, HEADER true, DELIMITER E'\t')

INSERT INTO lookup_values (domain, code, name)
SELECT DISTINCT 'VILLAGE_LIST', TRIM(v_code), TRIM(v_name)
  FROM _stage_10 WHERE v_code IS NOT NULL AND TRIM(v_code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;

INSERT INTO lookup_values (domain, code, name)
SELECT DISTINCT 'CELL_LIST', TRIM(c_code), TRIM(c_name)
  FROM _stage_10 WHERE c_code IS NOT NULL AND TRIM(c_code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;

INSERT INTO lookup_values (domain, code, name)
SELECT DISTINCT 'SECTOR_LIST', TRIM(s_code), TRIM(s_name)
  FROM _stage_10 WHERE s_code IS NOT NULL AND TRIM(s_code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;

INSERT INTO lookup_values (domain, code, name)
SELECT DISTINCT 'DISTRICT_LIST', TRIM(d_code), TRIM(d_name)
  FROM _stage_10 WHERE d_code IS NOT NULL AND TRIM(d_code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;

INSERT INTO lookup_values (domain, code, name)
SELECT DISTINCT 'PROVINCE_LIST', TRIM(p_code), TRIM(p_name)
  FROM _stage_10 WHERE p_code IS NOT NULL AND TRIM(p_code) <> ''
ON CONFLICT (domain, code) DO UPDATE SET name = EXCLUDED.name;

TRUNCATE _stage_10;

-- Drop all temporary staging tables
DROP TABLE IF EXISTS _stage_2;
DROP TABLE IF EXISTS _stage_3;
DROP TABLE IF EXISTS _stage_4;
DROP TABLE IF EXISTS _stage_5;
DROP TABLE IF EXISTS _stage_6;
DROP TABLE IF EXISTS _stage_8;
DROP TABLE IF EXISTS _stage_10;


-- ============================================================
-- SECTION 4: CORE APPLICATION & SYSTEM DOMAINS
-- ============================================================
-- These system enums support business logic, database triggers,
-- workflows, security, reporting, and foreign key relations.

INSERT INTO lookup_values (domain, code, name) VALUES
    -- Institution status
    ('INSTITUTION_STATUS','ACTIVE','Active'),
    ('INSTITUTION_STATUS','INACTIVE','Inactive'),
    ('INSTITUTION_STATUS','SUSPENDED','Suspended'),
    -- Branch status
    ('BRANCH_STATUS','ACTIVE','Active'),
    ('BRANCH_STATUS','INACTIVE','Inactive'),
    ('BRANCH_STATUS','CLOSED','Closed'),
    -- Employee status
    ('EMPLOYEE_STATUS','ACTIVE','Active'),
    ('EMPLOYEE_STATUS','INACTIVE','Inactive'),
    ('EMPLOYEE_STATUS','TERMINATED','Terminated'),
    ('EMPLOYEE_STATUS','ON_LEAVE','On Leave'),
    -- Login status
    ('LOGIN_STATUS','SUCCESS','Success'),
    ('LOGIN_STATUS','FAILED','Failed'),
    ('LOGIN_STATUS','LOGOUT','Logout'),
    -- Denomination type
    ('DENOMINATION_TYPE','NOTES','Notes'),
    ('DENOMINATION_TYPE','COINS','Coins'),
    -- Client type
    ('CLIENT_TYPE','IND','Individual'),
    ('CLIENT_TYPE','CORP','Corporate'),
    ('CLIENT_TYPE','GOV','Government'),
    ('CLIENT_TYPE','NGO','Non-Government Organisation'),
    ('CLIENT_TYPE','GRP','Group / Joint'),
    -- Client status
    ('CLIENT_STATUS','ACTIVE','Active'),
    ('CLIENT_STATUS','INACTIVE','Inactive'),
    ('CLIENT_STATUS','DORMANT','Dormant'),
    ('CLIENT_STATUS','CLOSED','Closed'),
    ('CLIENT_STATUS','BLACKLISTED','Blacklisted'),
    -- KYC status
    ('KYC_STATUS','PENDING','Pending'),
    ('KYC_STATUS','VERIFIED','Verified'),
    ('KYC_STATUS','REJECTED','Rejected'),
    ('KYC_STATUS','EXPIRED','Expired'),
    -- Gender
    ('GENDER','M','Male'),
    ('GENDER','F','Female'),
    ('GENDER','O','Other'),
    ('GENDER','NA','Not Applicable (Corporate)')
ON CONFLICT (domain, code) DO NOTHING;

-- Client module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- Address types
    ('ADDRESS_TYPE','HOME',      'Home / Residential'),
    ('ADDRESS_TYPE','WORK',      'Work / Office'),
    ('ADDRESS_TYPE','POSTAL',    'Postal'),
    ('ADDRESS_TYPE','PERMANENT', 'Permanent'),
    ('ADDRESS_TYPE','TEMPORARY', 'Temporary'),

    -- Contact types
    ('CONTACT_TYPE','MOBILE',  'Mobile Phone'),
    ('CONTACT_TYPE','PHONE',   'Landline Phone'),
    ('CONTACT_TYPE','EMAIL',   'Email'),
    ('CONTACT_TYPE','FAX',     'Fax'),
    ('CONTACT_TYPE','WHATSAPP','WhatsApp'),
    ('CONTACT_TYPE','SKYPE',   'Skype'),

    -- Consent types
    ('CONSENT_TYPE','DATA_PROCESSING',  'Data Processing Consent'),
    ('CONSENT_TYPE','MARKETING',        'Marketing Consent'),
    ('CONSENT_TYPE','CREDIT_CHECK',     'Credit Check Consent'),
    ('CONSENT_TYPE','THIRD_PARTY_SHARE','Third-Party Data Sharing'),
    ('CONSENT_TYPE','CCTV',             'CCTV Consent'),

    -- FATCA / CRS
    ('FATCA_STATUS','US_PERSON',      'US Person'),
    ('FATCA_STATUS','NON_US',         'Non-US Person'),
    ('FATCA_STATUS','RECALCITRANT',   'Recalcitrant Account Holder'),
    ('FATCA_STATUS','PENDING',        'Pending Self-Certification'),
    ('FATCA_STATUS','NOT_APPLICABLE', 'Not Applicable')
ON CONFLICT (domain, code) DO NOTHING;

-- Accounts module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- Account types (core CBS fallbacks)
    ('ACCOUNT_TYPE','SAVINGS',        'Savings Account'),
    ('ACCOUNT_TYPE','CURRENT',        'Current Account'),
    ('ACCOUNT_TYPE','FIXED_DEPOSIT',  'Fixed Deposit'),
    ('ACCOUNT_TYPE','CALL_DEPOSIT',   'Call Deposit'),
    ('ACCOUNT_TYPE','LOAN',           'Loan Account'),
    ('ACCOUNT_TYPE','OVERDRAFT',      'Overdraft Account'),
    ('ACCOUNT_TYPE','WALLET',         'Mobile Wallet'),
    ('ACCOUNT_TYPE','INVESTMENT',     'Investment Account'),
    ('ACCOUNT_TYPE','GL',             'General Ledger'),
    ('ACCOUNT_TYPE','SUSPENSE',       'Suspense Account'),
    ('ACCOUNT_TYPE','INTERNAL',       'Internal Account'),

    -- Account statuses (core CBS fallbacks)
    ('ACCOUNT_STATUS','PENDING',    'Pending'),
    ('ACCOUNT_STATUS','ACTIVE',     'Active'),
    ('ACCOUNT_STATUS','DORMANT',    'Dormant'),
    ('ACCOUNT_STATUS','FROZEN',     'Frozen'),
    ('ACCOUNT_STATUS','BLOCKED',    'Blocked'),
    ('ACCOUNT_STATUS','SUSPENDED',  'Suspended'),
    ('ACCOUNT_STATUS','CLOSED',     'Closed'),
    ('ACCOUNT_STATUS','WRITTEN_OFF','Written Off'),

    -- Account holder roles
    ('ACCOUNT_HOLDER_ROLE','PRIMARY',    'Primary Holder'),
    ('ACCOUNT_HOLDER_ROLE','JOINT',      'Joint Holder'),
    ('ACCOUNT_HOLDER_ROLE','AUTHORIZED', 'Authorized Signatory'),
    ('ACCOUNT_HOLDER_ROLE','BENEFICIARY','Beneficiary'),
    ('ACCOUNT_HOLDER_ROLE','GUARDIAN',   'Guardian'),

    -- Account limit types
    ('ACCOUNT_LIMIT_TYPE','WITHDRAWAL',     'Withdrawal Limit'),
    ('ACCOUNT_LIMIT_TYPE','TRANSFER',       'Transfer Limit'),
    ('ACCOUNT_LIMIT_TYPE','POS',            'POS Transaction Limit'),
    ('ACCOUNT_LIMIT_TYPE','ATM',            'ATM Transaction Limit'),
    ('ACCOUNT_LIMIT_TYPE','ONLINE',         'Online Transaction Limit'),
    ('ACCOUNT_LIMIT_TYPE','MOBILE',         'Mobile Transaction Limit'),
    ('ACCOUNT_LIMIT_TYPE','PER_TRANSACTION','Per-Transaction Limit'),

    -- Account limit periods
    ('ACCOUNT_LIMIT_PERIOD','PER_TXN', 'Per Transaction'),
    ('ACCOUNT_LIMIT_PERIOD','DAILY',   'Daily'),
    ('ACCOUNT_LIMIT_PERIOD','WEEKLY',  'Weekly'),
    ('ACCOUNT_LIMIT_PERIOD','MONTHLY', 'Monthly'),
    ('ACCOUNT_LIMIT_PERIOD','QUARTERLY','Quarterly'),
    ('ACCOUNT_LIMIT_PERIOD','ANNUAL',  'Annual')
ON CONFLICT (domain, code) DO NOTHING;

-- Transactions module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- Transaction types
    ('TRANSACTION_TYPE','DEPOSIT',          'Deposit'),
    ('TRANSACTION_TYPE','WITHDRAWAL',       'Withdrawal'),
    ('TRANSACTION_TYPE','TRANSFER_IN',      'Incoming Transfer'),
    ('TRANSACTION_TYPE','TRANSFER_OUT',     'Outgoing Transfer'),
    ('TRANSACTION_TYPE','PAYMENT',          'Payment'),
    ('TRANSACTION_TYPE','FEE',              'Fee'),
    ('TRANSACTION_TYPE','INTEREST_CREDIT',  'Interest Credit'),
    ('TRANSACTION_TYPE','INTEREST_DEBIT',   'Interest Debit'),
    ('TRANSACTION_TYPE','REVERSAL',         'Reversal'),
    ('TRANSACTION_TYPE','ADJUSTMENT',       'Adjustment'),
    ('TRANSACTION_TYPE','CHARGEBACK',       'Chargeback'),
    ('TRANSACTION_TYPE','LOAN_DISBURSEMENT','Loan Disbursement'),
    ('TRANSACTION_TYPE','LOAN_REPAYMENT',   'Loan Repayment'),

    -- Transaction channels
    ('TRANSACTION_CHANNEL','BRANCH',  'Branch / Teller'),
    ('TRANSACTION_CHANNEL','ATM',     'ATM'),
    ('TRANSACTION_CHANNEL','POS',     'Point of Sale'),
    ('TRANSACTION_CHANNEL','MOBILE',  'Mobile Banking'),
    ('TRANSACTION_CHANNEL','ONLINE',  'Internet Banking'),
    ('TRANSACTION_CHANNEL','USSD',    'USSD'),
    ('TRANSACTION_CHANNEL','API',     'API / Partner'),
    ('TRANSACTION_CHANNEL','INTERNAL','Internal / System'),
    ('TRANSACTION_CHANNEL','AGENT',   'Agent Banking'),
    ('TRANSACTION_CHANNEL','SWIFT',   'SWIFT'),
    ('TRANSACTION_CHANNEL','RTGS',    'RTGS'),

    -- Transaction statuses
    ('TRANSACTION_STATUS','DRAFT',     'Draft'),
    ('TRANSACTION_STATUS','PENDING',   'Pending Approval'),
    ('TRANSACTION_STATUS','APPROVED',  'Approved'),
    ('TRANSACTION_STATUS','POSTED',    'Posted'),
    ('TRANSACTION_STATUS','COMPLETED', 'Completed'),
    ('TRANSACTION_STATUS','FAILED',    'Failed'),
    ('TRANSACTION_STATUS','REJECTED',  'Rejected'),
    ('TRANSACTION_STATUS','CANCELLED', 'Cancelled'),
    ('TRANSACTION_STATUS','REVERSED',  'Reversed'),

    -- Direction
    ('TRANSACTION_DIRECTION','DEBIT',  'Debit'),
    ('TRANSACTION_DIRECTION','CREDIT', 'Credit'),

    -- Transaction reference types
    ('TRANSACTION_REFERENCE_TYPE','EXTERNAL_REF', 'External Reference'),
    ('TRANSACTION_REFERENCE_TYPE','CHEQUE_NO',    'Cheque Number'),
    ('TRANSACTION_REFERENCE_TYPE','CARD_NO',      'Card Number'),
    ('TRANSACTION_REFERENCE_TYPE','MOBILE_REF',   'Mobile Reference'),
    ('TRANSACTION_REFERENCE_TYPE','BATCH_ID',     'Batch ID'),
    ('TRANSACTION_REFERENCE_TYPE','TERMINAL_ID',  'Terminal ID'),
    ('TRANSACTION_REFERENCE_TYPE','SWIFT_REF',    'SWIFT Reference'),
    ('TRANSACTION_REFERENCE_TYPE','RTGS_REF',     'RTGS Reference'),
    ('TRANSACTION_REFERENCE_TYPE','POS_RRN',      'POS Retrieval Reference'),

    -- Approval status
    ('APPROVAL_STATUS','PENDING',  'Pending'),
    ('APPROVAL_STATUS','APPROVED', 'Approved'),
    ('APPROVAL_STATUS','REJECTED', 'Rejected'),
    ('APPROVAL_STATUS','SKIPPED',  'Skipped'),
    ('APPROVAL_STATUS','DELEGATED','Delegated')
ON CONFLICT (domain, code) DO NOTHING;

-- GL module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- GL account categories
    ('GL_ACCOUNT_CATEGORY','ASSET',     'Asset'),
    ('GL_ACCOUNT_CATEGORY','LIABILITY', 'Liability'),
    ('GL_ACCOUNT_CATEGORY','EQUITY',    'Equity'),
    ('GL_ACCOUNT_CATEGORY','REVENUE',   'Revenue / Income'),
    ('GL_ACCOUNT_CATEGORY','EXPENSE',   'Expense'),

    -- GL account types
    ('GL_ACCOUNT_TYPE','CURRENT_ASSET',    'Current Asset'),
    ('GL_ACCOUNT_TYPE','NON_CURRENT_ASSET','Non-Current Asset'),
    ('GL_ACCOUNT_TYPE','CURRENT_LIABILITY','Current Liability'),
    ('GL_ACCOUNT_TYPE','NON_CURRENT_LIABILITY','Non-Current Liability'),
    ('GL_ACCOUNT_TYPE','EQUITY',           'Equity'),
    ('GL_ACCOUNT_TYPE','OPERATING_REVENUE','Operating Revenue'),
    ('GL_ACCOUNT_TYPE','NON_OPERATING_REVENUE','Non-Operating Revenue'),
    ('GL_ACCOUNT_TYPE','OPERATING_EXPENSE','Operating Expense'),
    ('GL_ACCOUNT_TYPE','NON_OPERATING_EXPENSE','Non-Operating Expense'),
    ('GL_ACCOUNT_TYPE','CONTRA',           'Contra Account'),

    -- Debit / credit
    ('DR_CR','DEBIT',  'Debit'),
    ('DR_CR','CREDIT', 'Credit'),

    -- Accounting period status
    ('ACCOUNTING_PERIOD_STATUS','FUTURE',  'Future'),
    ('ACCOUNTING_PERIOD_STATUS','OPEN',    'Open'),
    ('ACCOUNTING_PERIOD_STATUS','CLOSING', 'Closing'),
    ('ACCOUNTING_PERIOD_STATUS','CLOSED',  'Closed'),
    ('ACCOUNTING_PERIOD_STATUS','LOCKED',  'Locked'),

    -- Journal entry status
    ('JOURNAL_ENTRY_STATUS','DRAFT',     'Draft'),
    ('JOURNAL_ENTRY_STATUS','PENDING',   'Pending Approval'),
    ('JOURNAL_ENTRY_STATUS','APPROVED',  'Approved'),
    ('JOURNAL_ENTRY_STATUS','POSTED',    'Posted'),
    ('JOURNAL_ENTRY_STATUS','REVERSED',  'Reversed'),
    ('JOURNAL_ENTRY_STATUS','REJECTED',  'Rejected'),
    ('JOURNAL_ENTRY_STATUS','CANCELLED', 'Cancelled')
ON CONFLICT (domain, code) DO NOTHING;

-- Loans module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- Loan product / application statuses
    ('LOAN_APPLICATION_STATUS','DRAFT',        'Draft'),
    ('LOAN_APPLICATION_STATUS','SUBMITTED',    'Submitted'),
    ('LOAN_APPLICATION_STATUS','UNDER_REVIEW', 'Under Review'),
    ('LOAN_APPLICATION_STATUS','APPROVED',     'Approved'),
    ('LOAN_APPLICATION_STATUS','REJECTED',     'Rejected'),
    ('LOAN_APPLICATION_STATUS','WITHDRAWN',    'Withdrawn'),
    ('LOAN_APPLICATION_STATUS','CANCELLED',    'Cancelled'),

    -- Approval decisions
    ('LOAN_APPROVAL_DECISION','APPROVED',   'Approved'),
    ('LOAN_APPROVAL_DECISION','REJECTED',   'Rejected'),
    ('LOAN_APPROVAL_DECISION','CONDITIONAL','Approved with Conditions'),
    ('LOAN_APPROVAL_DECISION','ESCALATED',  'Escalated'),
    ('LOAN_APPROVAL_DECISION','DEFERRED',   'Deferred'),

    -- Loan statuses
    ('LOAN_STATUS','PENDING',      'Pending Disbursement'),
    ('LOAN_STATUS','ACTIVE',       'Active'),
    ('LOAN_STATUS','DISBURSED',    'Disbursed'),
    ('LOAN_STATUS','DELINQUENT',   'Delinquent'),
    ('LOAN_STATUS','DEFAULTED',    'Defaulted'),
    ('LOAN_STATUS','RESTRUCTURED', 'Restructured'),
    ('LOAN_STATUS','WRITTEN_OFF',  'Written Off'),
    ('LOAN_STATUS','SETTLED',      'Settled'),
    ('LOAN_STATUS','CLOSED',       'Closed'),
    ('LOAN_STATUS','CANCELLED',    'Cancelled'),

    -- Interest methods
    ('LOAN_INTEREST_METHOD','DEGRESSIVE_VARIABLE_DAILY_ACCRUAL', 'Degressive Variable with Daily Accrual'),
    ('LOAN_INTEREST_METHOD','DEGRESSIVE_DAILY_ACCRUAL',          'Degressive Daily Accrual'),
    ('LOAN_INTEREST_METHOD','DAILY_INTEREST_ACCRUAL', 'Daily Interest Accrual'),
    ('LOAN_INTEREST_METHOD','DAILY_ACCRUED_INTEREST', 'Daily Accrued Interest'),
    ('LOAN_INTEREST_METHOD','DECLINING_BALANCE',      'Declining Balance'),
    ('LOAN_INTEREST_METHOD','DEGRESSIVE_VARIABLE',    'Degressive Variable'),
    ('LOAN_INTEREST_METHOD','AMORTIZED',              'Amortized Annuity (PMT)'),
    ('LOAN_INTEREST_METHOD','FLAT',                   'Flat'),
    ('LOAN_INTEREST_METHOD','EFFECTIVE',              'Effective / Actuarial'),
    ('LOAN_INTEREST_METHOD','SIMPLE',                 'Simple'),
    ('LOAN_INTEREST_METHOD','COMPOUND',               'Compound'),

    -- Repayment frequencies
    ('LOAN_REPAYMENT_FREQUENCY','WEEKLY',      'Weekly'),
    ('LOAN_REPAYMENT_FREQUENCY','BIWEEKLY',    'Bi-Weekly'),
    ('LOAN_REPAYMENT_FREQUENCY','MONTHLY',     'Monthly'),
    ('LOAN_REPAYMENT_FREQUENCY','QUARTERLY',   'Quarterly'),
    ('LOAN_REPAYMENT_FREQUENCY','SEMIANNUALLY','Semi-Annually'),
    ('LOAN_REPAYMENT_FREQUENCY','ANNUALLY',    'Annually'),
    ('LOAN_REPAYMENT_FREQUENCY','BALLOON',     'Balloon'),

    -- Schedule line statuses
    ('LOAN_SCHEDULE_LINE_STATUS','PENDING',        'Pending'),
    ('LOAN_SCHEDULE_LINE_STATUS','PARTIALLY_PAID', 'Partially Paid'),
    ('LOAN_SCHEDULE_LINE_STATUS','PAID',           'Paid'),
    ('LOAN_SCHEDULE_LINE_STATUS','OVERDUE',        'Overdue'),
    ('LOAN_SCHEDULE_LINE_STATUS','WAIVED',         'Waived'),
    ('LOAN_SCHEDULE_LINE_STATUS','CANCELLED',      'Cancelled'),

    -- Restructure types
    ('LOAN_RESTRUCTURE_TYPE','RATE_REDUCTION',    'Rate Reduction'),
    ('LOAN_RESTRUCTURE_TYPE','TERM_EXTENSION',    'Term Extension'),
    ('LOAN_RESTRUCTURE_TYPE','PAYMENT_HOLIDAY',   'Payment Holiday'),
    ('LOAN_RESTRUCTURE_TYPE','INTEREST_CAPITALIZATION','Interest Capitalization'),
    ('LOAN_RESTRUCTURE_TYPE','BALLOON_RESCHEDULE','Balloon Reschedule'),
    ('LOAN_RESTRUCTURE_TYPE','PARTIAL_WRITE_OFF','Partial Write-Off'),

    -- Collateral types
    ('LOAN_COLLATERAL_TYPE','REAL_ESTATE',    'Real Estate / Land'),
    ('LOAN_COLLATERAL_TYPE','VEHICLE',        'Vehicle'),
    ('LOAN_COLLATERAL_TYPE','EQUIPMENT',      'Machinery / Equipment'),
    ('LOAN_COLLATERAL_TYPE','INVENTORY',      'Inventory / Stock'),
    ('LOAN_COLLATERAL_TYPE','CASH_DEPOSIT',   'Cash Deposit / Lien'),
    ('LOAN_COLLATERAL_TYPE','SECURITIES',     'Securities / Shares'),
    ('LOAN_COLLATERAL_TYPE','PERSONAL_GUARANTEE','Personal Guarantee'),
    ('LOAN_COLLATERAL_TYPE','INSURANCE',      'Life / Credit Insurance'),
    ('LOAN_COLLATERAL_TYPE','OTHER',          'Other')
ON CONFLICT (domain, code) DO NOTHING;

-- Savings / Deposits module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- Deposit product types
    ('DEPOSIT_PRODUCT_TYPE','SAVINGS',        'Savings Account'),
    ('DEPOSIT_PRODUCT_TYPE','CURRENT',        'Current Account'),
    ('DEPOSIT_PRODUCT_TYPE','FIXED_DEPOSIT',  'Fixed Deposit'),
    ('DEPOSIT_PRODUCT_TYPE','CALL_DEPOSIT',   'Call Deposit'),
    ('DEPOSIT_PRODUCT_TYPE','RECURRING',      'Recurring Deposit'),
    ('DEPOSIT_PRODUCT_TYPE','TERM_DEPOSIT',   'Term Deposit'),
    ('DEPOSIT_PRODUCT_TYPE','NOTICE',         'Notice Account'),
    ('DEPOSIT_PRODUCT_TYPE','YOUTH',          'Youth / Minor Account'),
    ('DEPOSIT_PRODUCT_TYPE','SENIOR',         'Senior Citizen Account'),
    ('DEPOSIT_PRODUCT_TYPE','CORPORATE',      'Corporate Deposit'),

    -- Interest compounding frequencies
    ('INTEREST_COMPOUNDING_FREQUENCY','DAILY',      'Daily'),
    ('INTEREST_COMPOUNDING_FREQUENCY','WEEKLY',     'Weekly'),
    ('INTEREST_COMPOUNDING_FREQUENCY','MONTHLY',    'Monthly'),
    ('INTEREST_COMPOUNDING_FREQUENCY','QUARTERLY',  'Quarterly'),
    ('INTEREST_COMPOUNDING_FREQUENCY','SEMIANNUALLY','Semi-Annually'),
    ('INTEREST_COMPOUNDING_FREQUENCY','ANNUALLY',   'Annually'),
    ('INTEREST_COMPOUNDING_FREQUENCY','AT_MATURITY','At Maturity'),

    -- Fixed deposit statuses
    ('FIXED_DEPOSIT_STATUS','PENDING',         'Pending Booking'),
    ('FIXED_DEPOSIT_STATUS','ACTIVE',          'Active'),
    ('FIXED_DEPOSIT_STATUS','MATURED',         'Matured'),
    ('FIXED_DEPOSIT_STATUS','PENDING_RENEWAL', 'Pending Renewal'),
    ('FIXED_DEPOSIT_STATUS','ROLLED_OVER',     'Rolled Over'),
    ('FIXED_DEPOSIT_STATUS','PREMATURE_CLOSED','Prematurely Closed'),
    ('FIXED_DEPOSIT_STATUS','CLOSED',          'Closed'),
    ('FIXED_DEPOSIT_STATUS','CANCELLED',       'Cancelled'),

    -- Maturity instructions
    ('MATURITY_INSTRUCTION','CREDIT_TO_ACCOUNT',            'Credit to Account'),
    ('MATURITY_INSTRUCTION','ROLLOVER_PRINCIPAL',           'Roll Over Principal Only'),
    ('MATURITY_INSTRUCTION','ROLLOVER_PRINCIPAL_AND_INTEREST','Roll Over Principal + Interest'),
    ('MATURITY_INSTRUCTION','HOLD',                         'Hold (await instructions)'),

    -- Deposit withdrawal types
    ('DEPOSIT_WITHDRAWAL_TYPE','MATURITY',           'Maturity Payout'),
    ('DEPOSIT_WITHDRAWAL_TYPE','PREMATURE',          'Premature Withdrawal'),
    ('DEPOSIT_WITHDRAWAL_TYPE','PARTIAL',            'Partial Withdrawal'),
    ('DEPOSIT_WITHDRAWAL_TYPE','ROLLOVER_PAYOUT',    'Rollover Payout'),
    ('DEPOSIT_WITHDRAWAL_TYPE','CANCELLATION',       'Cancellation'),
    ('DEPOSIT_WITHDRAWAL_TYPE','LEGAL_HOLD',         'Legal / Court Order'),
    ('DEPOSIT_WITHDRAWAL_TYPE','DECEASED_CLAIM',     'Deceased Estate Claim'),

    -- Interest accrual status
    ('INTEREST_ACCRUAL_STATUS','ACCRUED',    'Accrued'),
    ('INTEREST_ACCRUAL_STATUS','CAPITALIZED','Capitalized'),
    ('INTEREST_ACCRUAL_STATUS','POSTED',     'Posted'),
    ('INTEREST_ACCRUAL_STATUS','REVERSED',   'Reversed')
ON CONFLICT (domain, code) DO NOTHING;

-- Teller / Cash Management module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- Teller session statuses
    ('TELLER_SESSION_STATUS','OPEN',         'Open'),
    ('TELLER_SESSION_STATUS','CLOSING',      'Closing'),
    ('TELLER_SESSION_STATUS','CLOSED',       'Closed'),
    ('TELLER_SESSION_STATUS','RECONCILED',   'Reconciled'),
    ('TELLER_SESSION_STATUS','SUSPENDED',    'Suspended'),
    ('TELLER_SESSION_STATUS','CANCELLED',    'Cancelled'),

    -- Cash transaction direction
    ('CASH_TRANSACTION_DIRECTION','CASH_IN',  'Cash In'),
    ('CASH_TRANSACTION_DIRECTION','CASH_OUT', 'Cash Out'),

    -- Cash transfer statuses
    ('CASH_TRANSFER_STATUS','PENDING',    'Pending'),
    ('CASH_TRANSFER_STATUS','APPROVED',   'Approved'),
    ('CASH_TRANSFER_STATUS','IN_TRANSIT', 'In Transit'),
    ('CASH_TRANSFER_STATUS','COMPLETED',  'Completed'),
    ('CASH_TRANSFER_STATUS','REJECTED',   'Rejected'),
    ('CASH_TRANSFER_STATUS','CANCELLED',  'Cancelled'),

    -- Cash count statuses
    ('CASH_COUNT_STATUS','DRAFT',     'Draft'),
    ('CASH_COUNT_STATUS','SUBMITTED', 'Submitted'),
    ('CASH_COUNT_STATUS','CONFIRMED', 'Confirmed'),
    ('CASH_COUNT_STATUS','DISPUTED',  'Disputed'),
    ('CASH_COUNT_STATUS','CANCELLED', 'Cancelled'),

    -- Cash discrepancy types
    ('CASH_DISCREPANCY_TYPE','SHORTAGE',  'Shortage'),
    ('CASH_DISCREPANCY_TYPE','OVERAGE',   'Overage'),
    ('CASH_DISCREPANCY_TYPE','BALANCED',  'Balanced'),
    ('CASH_DISCREPANCY_TYPE','WRITE_OFF', 'Write-Off'),

    -- Cash account types
    ('CASH_ACCOUNT_TYPE','TELLER_TILL',   'Teller Till'),
    ('CASH_ACCOUNT_TYPE','BRANCH_VAULT',  'Branch Vault'),
    ('CASH_ACCOUNT_TYPE','CENTRAL_VAULT', 'Central Vault'),
    ('CASH_ACCOUNT_TYPE','ATM',           'ATM Cassette'),
    ('CASH_ACCOUNT_TYPE','CASH_IN_TRANSIT','Cash In Transit')
ON CONFLICT (domain, code) DO NOTHING;

-- Payments & Transfers module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- Payment channels
    ('PAYMENT_CHANNEL','SWIFT',      'SWIFT'),
    ('PAYMENT_CHANNEL','RTGS',       'RTGS'),
    ('PAYMENT_CHANNEL','ACH',        'ACH'),
    ('PAYMENT_CHANNEL','SEPA',       'SEPA'),
    ('PAYMENT_CHANNEL','INTERNAL',   'Internal'),
    ('PAYMENT_CHANNEL','MOBILE',     'Mobile Money'),
    ('PAYMENT_CHANNEL','CARD',       'Card'),
    ('PAYMENT_CHANNEL','USSD',       'USSD'),
    ('PAYMENT_CHANNEL','AGENT',      'Agent'),
    ('PAYMENT_CHANNEL','BANK_DRAFT', 'Bank Draft'),
    ('PAYMENT_CHANNEL','CHEQUE',     'Cheque'),

    -- Payment order types
    ('PAYMENT_ORDER_TYPE','SINGLE',   'Single Payment'),
    ('PAYMENT_ORDER_TYPE','BULK',     'Bulk Payment'),
    ('PAYMENT_ORDER_TYPE','STANDING', 'Standing Order'),
    ('PAYMENT_ORDER_TYPE','SCHEDULED','Scheduled Payment'),
    ('PAYMENT_ORDER_TYPE','RECURRING','Recurring Payment'),
    ('PAYMENT_ORDER_TYPE','SALARY',   'Salary Payment'),
    ('PAYMENT_ORDER_TYPE','SUPPLIER', 'Supplier Payment'),
    ('PAYMENT_ORDER_TYPE','TAX',      'Tax Payment'),
    ('PAYMENT_ORDER_TYPE','UTILITY',  'Utility Payment'),

    -- Payment status
    ('PAYMENT_STATUS','DRAFT',      'Draft'),
    ('PAYMENT_STATUS','PENDING',    'Pending Approval'),
    ('PAYMENT_STATUS','APPROVED',   'Approved'),
    ('PAYMENT_STATUS','SUBMITTED',  'Submitted'),
    ('PAYMENT_STATUS','PROCESSING', 'Processing'),
    ('PAYMENT_STATUS','COMPLETED',  'Completed'),
    ('PAYMENT_STATUS','SETTLED',    'Settled'),
    ('PAYMENT_STATUS','FAILED',     'Failed'),
    ('PAYMENT_STATUS','REJECTED',   'Rejected'),
    ('PAYMENT_STATUS','CANCELLED',  'Cancelled'),
    ('PAYMENT_STATUS','REVERSED',   'Reversed'),
    ('PAYMENT_STATUS','RETURNED',   'Returned'),

    -- Transfer types
    ('TRANSFER_TYPE','INTERNAL',      'Internal Transfer'),
    ('TRANSFER_TYPE','EXTERNAL',      'External Transfer'),
    ('TRANSFER_TYPE','OWN_ACCOUNTS',  'Between Own Accounts'),
    ('TRANSFER_TYPE','STANDING',      'Standing Order'),
    ('TRANSFER_TYPE','SCHEDULED',     'Scheduled Transfer'),
    ('TRANSFER_TYPE','BULK',          'Bulk Transfer'),

    -- Transfer statuses
    ('TRANSFER_STATUS','DRAFT',      'Draft'),
    ('TRANSFER_STATUS','PENDING',    'Pending Approval'),
    ('TRANSFER_STATUS','APPROVED',   'Approved'),
    ('TRANSFER_STATUS','PROCESSING', 'Processing'),
    ('TRANSFER_STATUS','COMPLETED',  'Completed'),
    ('TRANSFER_STATUS','FAILED',     'Failed'),
    ('TRANSFER_STATUS','CANCELLED',  'Cancelled'),
    ('TRANSFER_STATUS','REVERSED',   'Reversed'),

    -- Payment provider types
    ('PAYMENT_PROVIDER_TYPE','BANK',       'Bank'),
    ('PAYMENT_PROVIDER_TYPE','MNO',        'Mobile Network Operator'),
    ('PAYMENT_PROVIDER_TYPE','PSP',        'Payment Service Provider'),
    ('PAYMENT_PROVIDER_TYPE','AGGREGATOR', 'Aggregator'),
    ('PAYMENT_PROVIDER_TYPE','SWIFT',      'SWIFT Network'),
    ('PAYMENT_PROVIDER_TYPE','CARD_NETWORK','Card Network'),
    ('PAYMENT_PROVIDER_TYPE','CLEARING',   'Clearing House'),
    ('PAYMENT_PROVIDER_TYPE','INTERNAL',   'Internal System'),

    -- Beneficiary types
    ('BENEFICIARY_TYPE','INDIVIDUAL', 'Individual'),
    ('BENEFICIARY_TYPE','COMPANY',    'Company'),
    ('BENEFICIARY_TYPE','GOVERNMENT', 'Government'),
    ('BENEFICIARY_TYPE','NGO',        'Non-Government Organisation'),
    ('BENEFICIARY_TYPE','INTERNAL',   'Internal Account')
ON CONFLICT (domain, code) DO NOTHING;

-- Budgeting module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- Budget period status
    ('BUDGET_PERIOD_STATUS','FUTURE',   'Future'),
    ('BUDGET_PERIOD_STATUS','OPEN',     'Open'),
    ('BUDGET_PERIOD_STATUS','CLOSING',  'Closing'),
    ('BUDGET_PERIOD_STATUS','CLOSED',   'Closed'),
    ('BUDGET_PERIOD_STATUS','LOCKED',   'Locked'),

    -- Budget status
    ('BUDGET_STATUS','DRAFT',     'Draft'),
    ('BUDGET_STATUS','PENDING',   'Pending Approval'),
    ('BUDGET_STATUS','APPROVED',  'Approved'),
    ('BUDGET_STATUS','ACTIVE',    'Active'),
    ('BUDGET_STATUS','REJECTED',  'Rejected'),
    ('BUDGET_STATUS','CLOSED',    'Closed'),
    ('BUDGET_STATUS','ARCHIVED',  'Archived'),
    ('BUDGET_STATUS','CANCELLED', 'Cancelled'),

    -- Budget revision types
    ('BUDGET_REVISION_TYPE','INITIAL',      'Initial'),
    ('BUDGET_REVISION_TYPE','INCREASE',     'Increase'),
    ('BUDGET_REVISION_TYPE','DECREASE',     'Decrease'),
    ('BUDGET_REVISION_TYPE','REALLOCATION', 'Reallocation'),
    ('BUDGET_REVISION_TYPE','CORRECTION',   'Correction'),

    -- Budget category types
    ('BUDGET_CATEGORY_TYPE','REVENUE',      'Revenue'),
    ('BUDGET_CATEGORY_TYPE','EXPENSE',      'Expense'),
    ('BUDGET_CATEGORY_TYPE','CAPEX',        'Capital Expenditure'),
    ('BUDGET_CATEGORY_TYPE','OPEX',         'Operating Expenditure'),
    ('BUDGET_CATEGORY_TYPE','HEADCOUNT',    'Headcount / Personnel'),
    ('BUDGET_CATEGORY_TYPE','OTHER',        'Other')
ON CONFLICT (domain, code) DO NOTHING;

-- Fees & Charges module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- Fee categories
    ('FEE_CATEGORY','TRANSACTION',  'Transaction Fee'),
    ('FEE_CATEGORY','ACCOUNT',      'Account Fee'),
    ('FEE_CATEGORY','LOAN',         'Loan Fee'),
    ('FEE_CATEGORY','DEPOSIT',      'Deposit Fee'),
    ('FEE_CATEGORY','PAYMENT',      'Payment Fee'),
    ('FEE_CATEGORY','TRANSFER',     'Transfer Fee'),
    ('FEE_CATEGORY','CARD',         'Card Fee'),
    ('FEE_CATEGORY','STATEMENT',    'Statement Fee'),
    ('FEE_CATEGORY','SMS',          'SMS / Alert Fee'),
    ('FEE_CATEGORY','PENALTY',      'Penalty'),
    ('FEE_CATEGORY','INTEREST',     'Interest Charge'),
    ('FEE_CATEGORY','SERVICE',      'Service Charge'),
    ('FEE_CATEGORY','ADMIN',        'Administrative Fee'),
    ('FEE_CATEGORY','OTHER',        'Other'),

    -- Fee calculation methods
    ('FEE_CALC_METHOD','FLAT',       'Flat Amount'),
    ('FEE_CALC_METHOD','PERCENTAGE', 'Percentage'),
    ('FEE_CALC_METHOD','TIERED',     'Tiered'),
    ('FEE_CALC_METHOD','EXPRESSION', 'Expression / Rule-Based'),

    -- Fee product types
    ('FEE_PRODUCT_TYPE','ACCOUNT_PRODUCT',   'Account Product'),
    ('FEE_PRODUCT_TYPE','LOAN_PRODUCT',      'Loan Product'),
    ('FEE_PRODUCT_TYPE','DEPOSIT_PRODUCT',   'Deposit Product'),
    ('FEE_PRODUCT_TYPE','PAYMENT_CHANNEL',   'Payment Channel'),
    ('FEE_PRODUCT_TYPE','TRANSACTION_TYPE',  'Transaction Type'),
    ('FEE_PRODUCT_TYPE','CARD_PRODUCT',      'Card Product'),

    -- Fee rule condition types
    ('FEE_RULE_CONDITION_TYPE','EXPRESSION',    'Expression'),
    ('FEE_RULE_CONDITION_TYPE','AMOUNT_RANGE',  'Amount Range'),
    ('FEE_RULE_CONDITION_TYPE','CHANNEL',       'Channel'),
    ('FEE_RULE_CONDITION_TYPE','CLIENT_TYPE',   'Client Type'),
    ('FEE_RULE_CONDITION_TYPE','PRODUCT',       'Product'),
    ('FEE_RULE_CONDITION_TYPE','TIME_WINDOW',   'Time Window'),
    ('FEE_RULE_CONDITION_TYPE','COMPOSITE',     'Composite'),

    -- Fee charge statuses
    ('FEE_CHARGE_STATUS','CHARGED',   'Charged'),
    ('FEE_CHARGE_STATUS','PENDING',   'Pending'),
    ('FEE_CHARGE_STATUS','PAID',      'Paid'),
    ('FEE_CHARGE_STATUS','WAIVED',    'Waived'),
    ('FEE_CHARGE_STATUS','REVERSED',  'Reversed'),
    ('FEE_CHARGE_STATUS','WRITTEN_OFF','Written Off'),
    ('FEE_CHARGE_STATUS','FAILED',    'Failed'),

    -- Fee exemption types
    ('FEE_EXEMPTION_TYPE','FULL',    'Full Exemption'),
    ('FEE_EXEMPTION_TYPE','PARTIAL', 'Partial Exemption'),

    -- Fee waiver reasons
    ('FEE_WAIVER_REASON','CUSTOMER_RELATIONSHIP', 'Customer Relationship'),
    ('FEE_WAIVER_REASON','PROMOTION',             'Promotion'),
    ('FEE_WAIVER_REASON','STAFF_BENEFIT',         'Staff Benefit'),
    ('FEE_WAIVER_REASON','VIP',                   'VIP Client'),
    ('FEE_WAIVER_REASON','RETENTION',             'Retention'),
    ('FEE_WAIVER_REASON','SYSTEM_ERROR',          'System Error'),
    ('FEE_WAIVER_REASON','REGULATORY',            'Regulatory'),
    ('FEE_WAIVER_REASON','GOODWILL',              'Goodwill'),
    ('FEE_WAIVER_REASON','OTHER',                 'Other')
ON CONFLICT (domain, code) DO NOTHING;

-- Branch / Cash Transfer module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- Branch transfer types
    ('BRANCH_TRANSFER_TYPE','CASH',         'Cash Transfer'),
    ('BRANCH_TRANSFER_TYPE','VALUABLES',    'Valuables Transfer'),
    ('BRANCH_TRANSFER_TYPE','DOCUMENTS',    'Documents Transfer'),
    ('BRANCH_TRANSFER_TYPE','CHEQUES',      'Cheques Transfer'),
    ('BRANCH_TRANSFER_TYPE','CARDS',        'Cards Transfer'),
    ('BRANCH_TRANSFER_TYPE','MIXED',        'Mixed Transfer'),
    ('BRANCH_TRANSFER_TYPE','ATM_RECON',    'ATM Replenishment'),

    -- Branch transfer item types
    ('BRANCH_TRANSFER_ITEM_TYPE','CASH',       'Cash'),
    ('BRANCH_TRANSFER_ITEM_TYPE','CHEQUE',     'Cheque'),
    ('BRANCH_TRANSFER_ITEM_TYPE','DOCUMENT',   'Document'),
    ('BRANCH_TRANSFER_ITEM_TYPE','CARD',       'Card'),
    ('BRANCH_TRANSFER_ITEM_TYPE','VALUABLE',   'Valuable'),
    ('BRANCH_TRANSFER_ITEM_TYPE','STAMP',      'Stamp / Seal'),
    ('BRANCH_TRANSFER_ITEM_TYPE','OTHER',      'Other'),

    -- Branch transfer statuses
    ('BRANCH_TRANSFER_STATUS','DRAFT',      'Draft'),
    ('BRANCH_TRANSFER_STATUS','PENDING',    'Pending Approval'),
    ('BRANCH_TRANSFER_STATUS','APPROVED',   'Approved'),
    ('BRANCH_TRANSFER_STATUS','DISPATCHED', 'Dispatched'),
    ('BRANCH_TRANSFER_STATUS','IN_TRANSIT', 'In Transit'),
    ('BRANCH_TRANSFER_STATUS','RECEIVED',   'Received'),
    ('BRANCH_TRANSFER_STATUS','SETTLED',    'Settled'),
    ('BRANCH_TRANSFER_STATUS','REJECTED',   'Rejected'),
    ('BRANCH_TRANSFER_STATUS','CANCELLED',  'Cancelled'),
    ('BRANCH_TRANSFER_STATUS','LOST',       'Lost / Missing'),

    -- Branch settlement statuses
    ('BRANCH_SETTLEMENT_STATUS','PENDING',   'Pending'),
    ('BRANCH_SETTLEMENT_STATUS','PARTIAL',   'Partially Settled'),
    ('BRANCH_SETTLEMENT_STATUS','SETTLED',   'Settled'),
    ('BRANCH_SETTLEMENT_STATUS','DISPUTED',  'Disputed'),
    ('BRANCH_SETTLEMENT_STATUS','WRITTEN_OFF','Written Off'),
    ('BRANCH_SETTLEMENT_STATUS','CANCELLED', 'Cancelled')
ON CONFLICT (domain, code) DO NOTHING;

-- Approvals / Workflow module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- Entity types that can be approved
    ('APPROVAL_ENTITY_TYPE','LOAN_APPLICATION',   'Loan Application'),
    ('APPROVAL_ENTITY_TYPE','LOAN_DISBURSEMENT',  'Loan Disbursement'),
    ('APPROVAL_ENTITY_TYPE','LOAN_RESTRUCTURE',   'Loan Restructure'),
    ('APPROVAL_ENTITY_TYPE','LOAN_WRITE_OFF',     'Loan Write-Off'),
    ('APPROVAL_ENTITY_TYPE','JOURNAL_ENTRY',      'Journal Entry'),
    ('APPROVAL_ENTITY_TYPE','ACCOUNTING_ADJUSTMENT','Accounting Adjustment'),
    ('APPROVAL_ENTITY_TYPE','PAYMENT_ORDER',      'Payment Order'),
    ('APPROVAL_ENTITY_TYPE','TRANSFER',           'Transfer'),
    ('APPROVAL_ENTITY_TYPE','BRANCH_TRANSFER',    'Branch Transfer'),
    ('APPROVAL_ENTITY_TYPE','CASH_TRANSFER',      'Cash Transfer'),
    ('APPROVAL_ENTITY_TYPE','FEE_WAIVER',         'Fee Waiver'),
    ('APPROVAL_ENTITY_TYPE','FEE_EXEMPTION',      'Fee Exemption'),
    ('APPROVAL_ENTITY_TYPE','BUDGET',             'Budget'),
    ('APPROVAL_ENTITY_TYPE','BUDGET_REVISION',    'Budget Revision'),
    ('APPROVAL_ENTITY_TYPE','CLIENT_ONBOARDING',  'Client Onboarding'),
    ('APPROVAL_ENTITY_TYPE','ACCOUNT_CLOSURE',    'Account Closure'),
    ('APPROVAL_ENTITY_TYPE','USER_CREATION',      'User Creation'),
    ('APPROVAL_ENTITY_TYPE','ROLE_ASSIGNMENT',    'Role Assignment'),
    ('APPROVAL_ENTITY_TYPE','OTHER',              'Other'),

    -- Request statuses
    ('APPROVAL_REQUEST_STATUS','PENDING',     'Pending'),
    ('APPROVAL_REQUEST_STATUS','IN_PROGRESS', 'In Progress'),
    ('APPROVAL_REQUEST_STATUS','APPROVED',    'Approved'),
    ('APPROVAL_REQUEST_STATUS','REJECTED',    'Rejected'),
    ('APPROVAL_REQUEST_STATUS','ESCALATED',   'Escalated'),
    ('APPROVAL_REQUEST_STATUS','EXPIRED',     'Expired'),
    ('APPROVAL_REQUEST_STATUS','CANCELLED',   'Cancelled'),
    ('APPROVAL_REQUEST_STATUS','ON_HOLD',     'On Hold'),

    -- Decision codes
    ('APPROVAL_DECISION','APPROVED',  'Approved'),
    ('APPROVAL_DECISION','REJECTED',  'Rejected'),
    ('APPROVAL_DECISION','RETURNED',  'Returned for Clarification'),
    ('APPROVAL_DECISION','DEFERRED',  'Deferred'),
    ('APPROVAL_DECISION','ESCALATED', 'Escalated'),
    ('APPROVAL_DECISION','SKIPPED',   'Skipped'),
    ('APPROVAL_DECISION','DELEGATED', 'Delegated'),

    -- Workflow statuses
    ('APPROVAL_WORKFLOW_STATUS','DRAFT',     'Draft'),
    ('APPROVAL_WORKFLOW_STATUS','ACTIVE',    'Active'),
    ('APPROVAL_WORKFLOW_STATUS','INACTIVE',  'Inactive'),
    ('APPROVAL_WORKFLOW_STATUS','ARCHIVED',  'Archived'),

    -- Step statuses
    ('APPROVAL_STEP_STATUS','PENDING',  'Pending'),
    ('APPROVAL_STEP_STATUS','APPROVED', 'Approved'),
    ('APPROVAL_STEP_STATUS','REJECTED', 'Rejected'),
    ('APPROVAL_STEP_STATUS','SKIPPED',  'Skipped'),
    ('APPROVAL_STEP_STATUS','RETURNED', 'Returned')
ON CONFLICT (domain, code) DO NOTHING;

-- Notifications module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- Notification channels
    ('NOTIFICATION_CHANNEL','SMS',      'SMS'),
    ('NOTIFICATION_CHANNEL','EMAIL',    'Email'),
    ('NOTIFICATION_CHANNEL','PUSH',     'Push Notification'),
    ('NOTIFICATION_CHANNEL','IN_APP',   'In-App Notification'),
    ('NOTIFICATION_CHANNEL','WHATSAPP', 'WhatsApp'),
    ('NOTIFICATION_CHANNEL','USSD',     'USSD'),
    ('NOTIFICATION_CHANNEL','WEBHOOK',  'Webhook'),
    ('NOTIFICATION_CHANNEL','SLACK',    'Slack'),
    ('NOTIFICATION_CHANNEL','TEAMS',    'Microsoft Teams'),
    ('NOTIFICATION_CHANNEL','VOICE',    'Voice Call'),

    -- Notification statuses
    ('NOTIFICATION_STATUS','DRAFT',      'Draft'),
    ('NOTIFICATION_STATUS','SCHEDULED',  'Scheduled'),
    ('NOTIFICATION_STATUS','QUEUED',     'Queued'),
    ('NOTIFICATION_STATUS','SENDING',    'Sending'),
    ('NOTIFICATION_STATUS','SENT',       'Sent'),
    ('NOTIFICATION_STATUS','DELIVERED',  'Delivered'),
    ('NOTIFICATION_STATUS','READ',       'Read'),
    ('NOTIFICATION_STATUS','RETRYING',   'Retrying'),
    ('NOTIFICATION_STATUS','FAILED',     'Failed'),
    ('NOTIFICATION_STATUS','BOUNCED',    'Bounced'),
    ('NOTIFICATION_STATUS','REJECTED',   'Rejected'),
    ('NOTIFICATION_STATUS','CANCELLED',  'Cancelled'),
    ('NOTIFICATION_STATUS','EXPIRED',    'Expired'),

    -- Priority
    ('NOTIFICATION_PRIORITY','URGENT', 'Urgent'),
    ('NOTIFICATION_PRIORITY','HIGH',   'High'),
    ('NOTIFICATION_PRIORITY','NORMAL', 'Normal'),
    ('NOTIFICATION_PRIORITY','LOW',    'Low'),

    -- Category
    ('NOTIFICATION_CATEGORY','TRANSACTIONAL', 'Transactional'),
    ('NOTIFICATION_CATEGORY','SECURITY',      'Security Alert'),
    ('NOTIFICATION_CATEGORY','MARKETING',     'Marketing'),
    ('NOTIFICATION_CATEGORY','SYSTEM',        'System Notification'),
    ('NOTIFICATION_CATEGORY','REMINDER',      'Reminder'),
    ('NOTIFICATION_CATEGORY','STATEMENT',     'Statement'),
    ('NOTIFICATION_CATEGORY','PROMOTIONAL',   'Promotional'),
    ('NOTIFICATION_CATEGORY','OTP',           'One-Time Password'),

    -- Recipient types
    ('NOTIFICATION_RECIPIENT_TYPE','USER',     'Internal User'),
    ('NOTIFICATION_RECIPIENT_TYPE','CLIENT',   'Client'),
    ('NOTIFICATION_RECIPIENT_TYPE','EXTERNAL', 'External Party'),
    ('NOTIFICATION_RECIPIENT_TYPE','GROUP',    'Distribution Group'),
    ('NOTIFICATION_RECIPIENT_TYPE','BROADCAST','Broadcast'),

    -- Languages
    ('NOTIFICATION_LANGUAGE','EN', 'English'),
    ('NOTIFICATION_LANGUAGE','FR', 'French'),
    ('NOTIFICATION_LANGUAGE','RW', 'Kinyarwanda'),
    ('NOTIFICATION_LANGUAGE','SW', 'Swahili')
ON CONFLICT (domain, code) DO NOTHING;

-- Reporting module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- Report categories
    ('REPORT_CATEGORY','ACCOUNTING',    'Accounting'),
    ('REPORT_CATEGORY','CUSTOMER',      'Customer'),
    ('REPORT_CATEGORY','LENDING',       'Lending'),
    ('REPORT_CATEGORY','OPERATIONS',    'Operations'),
    ('REPORT_CATEGORY','COMPLIANCE',    'Compliance & Regulatory'),
    ('REPORT_CATEGORY','RISK',          'Risk Management'),
    ('REPORT_CATEGORY','TREASURY',      'Treasury'),
    ('REPORT_CATEGORY','HR',            'Human Resources'),
    ('REPORT_CATEGORY','MANAGEMENT',    'Management Information'),
    ('REPORT_CATEGORY','AUDIT',         'Audit'),
    ('REPORT_CATEGORY','OTHER',         'Other'),

    -- Report formats
    ('REPORT_FORMAT','PDF',   'PDF'),
    ('REPORT_FORMAT','XLSX',  'Excel (XLSX)'),
    ('REPORT_FORMAT','XLS',   'Excel (XLS)'),
    ('REPORT_FORMAT','CSV',   'CSV'),
    ('REPORT_FORMAT','JSON',  'JSON'),
    ('REPORT_FORMAT','XML',   'XML'),
    ('REPORT_FORMAT','HTML',  'HTML'),
    ('REPORT_FORMAT','DOCX',  'Word (DOCX)'),
    ('REPORT_FORMAT','TXT',   'Plain Text'),

    -- Report frequencies
    ('REPORT_FREQUENCY','ONCE',       'One-Time'),
    ('REPORT_FREQUENCY','HOURLY',     'Hourly'),
    ('REPORT_FREQUENCY','DAILY',      'Daily'),
    ('REPORT_FREQUENCY','WEEKLY',     'Weekly'),
    ('REPORT_FREQUENCY','BIWEEKLY',   'Bi-Weekly'),
    ('REPORT_FREQUENCY','MONTHLY',    'Monthly'),
    ('REPORT_FREQUENCY','QUARTERLY',  'Quarterly'),
    ('REPORT_FREQUENCY','SEMIANNUALLY','Semi-Annually'),
    ('REPORT_FREQUENCY','ANNUALLY',   'Annually'),
    ('REPORT_FREQUENCY','CUSTOM',     'Custom Cron'),

    -- Report log statuses
    ('REPORT_LOG_STATUS','QUEUED',    'Queued'),
    ('REPORT_LOG_STATUS','RUNNING',   'Running'),
    ('REPORT_LOG_STATUS','SUCCESS',   'Success'),
    ('REPORT_LOG_STATUS','FAILED',    'Failed'),
    ('REPORT_LOG_STATUS','CANCELLED', 'Cancelled'),
    ('REPORT_LOG_STATUS','TIMEOUT',   'Timed Out'),

    -- Report parameter types
    ('REPORT_PARAMETER_TYPE','STRING',       'Text'),
    ('REPORT_PARAMETER_TYPE','TEXT',         'Long Text'),
    ('REPORT_PARAMETER_TYPE','INTEGER',      'Integer'),
    ('REPORT_PARAMETER_TYPE','DECIMAL',      'Decimal'),
    ('REPORT_PARAMETER_TYPE','NUMBER',       'Number'),
    ('REPORT_PARAMETER_TYPE','BOOLEAN',      'Boolean'),
    ('REPORT_PARAMETER_TYPE','DATE',         'Date'),
    ('REPORT_PARAMETER_TYPE','DATETIME',     'Date & Time'),
    ('REPORT_PARAMETER_TYPE','UUID',         'UUID'),
    ('REPORT_PARAMETER_TYPE','LOOKUP',       'Lookup'),
    ('REPORT_PARAMETER_TYPE','SELECT',       'Single Select'),
    ('REPORT_PARAMETER_TYPE','MULTI_SELECT', 'Multi Select'),

    -- Report schedule statuses
    ('REPORT_SCHEDULE_STATUS','ACTIVE',    'Active'),
    ('REPORT_SCHEDULE_STATUS','PAUSED',    'Paused'),
    ('REPORT_SCHEDULE_STATUS','SUSPENDED', 'Suspended'),
    ('REPORT_SCHEDULE_STATUS','CANCELLED', 'Cancelled'),
    ('REPORT_SCHEDULE_STATUS','EXPIRED',   'Expired'),

    -- Report output / delivery channels
    ('REPORT_OUTPUT_CHANNEL','EMAIL',     'Email'),
    ('REPORT_OUTPUT_CHANNEL','SMS',       'SMS'),
    ('REPORT_OUTPUT_CHANNEL','DOWNLOAD',  'Download Only'),
    ('REPORT_OUTPUT_CHANNEL','SFTP',      'SFTP Upload'),
    ('REPORT_OUTPUT_CHANNEL','WEBHOOK',   'Webhook'),
    ('REPORT_OUTPUT_CHANNEL','PRINTER',   'Print'),
    ('REPORT_OUTPUT_CHANNEL','IN_APP',    'In-App Notification')
ON CONFLICT (domain, code) DO NOTHING;

-- System Configuration module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- Sequence scopes
    ('SEQUENCE_SCOPE','GLOBAL',      'Global'),
    ('SEQUENCE_SCOPE','PER_BRANCH',  'Per Branch'),
    ('SEQUENCE_SCOPE','PER_USER',    'Per User'),
    ('SEQUENCE_SCOPE','PER_PRODUCT', 'Per Product'),

    -- Reference categories
    ('REFERENCE_CATEGORY','COUNTRY',      'Country'),
    ('REFERENCE_CATEGORY','REGION',       'Region'),
    ('REFERENCE_CATEGORY','PROVINCE',     'Province'),
    ('REFERENCE_CATEGORY','DISTRICT',     'District'),
    ('REFERENCE_CATEGORY','SECTOR',       'Sector'),
    ('REFERENCE_CATEGORY','RW_PROVINCE',  'Rwanda Province'),
    ('REFERENCE_CATEGORY','INDUSTRY',     'Industry'),
    ('REFERENCE_CATEGORY','CURRENCY_SYMBOL', 'Currency Symbol'),
    ('REFERENCE_CATEGORY','BANK_CODE',    'Bank Code'),
    ('REFERENCE_CATEGORY','BRANCH_CODE',  'Branch Code'),
    ('REFERENCE_CATEGORY','SWIFT_BIC',    'SWIFT BIC'),
    ('REFERENCE_CATEGORY','HOLIDAY_NAME', 'Holiday Name'),
    ('REFERENCE_CATEGORY','DOCUMENT_CODE','Document Code'),
    ('REFERENCE_CATEGORY','OTHER',        'Other'),

    -- Config value types
    ('CONFIG_VALUE_TYPE','STRING',   'Text'),
    ('CONFIG_VALUE_TYPE','INTEGER',  'Integer'),
    ('CONFIG_VALUE_TYPE','DECIMAL',  'Decimal'),
    ('CONFIG_VALUE_TYPE','BOOLEAN',  'Boolean'),
    ('CONFIG_VALUE_TYPE','DATE',     'Date'),
    ('CONFIG_VALUE_TYPE','TIME',     'Time'),
    ('CONFIG_VALUE_TYPE','DATETIME', 'Date & Time'),
    ('CONFIG_VALUE_TYPE','JSON',     'JSON'),
    ('CONFIG_VALUE_TYPE','LIST',     'List'),
    ('CONFIG_VALUE_TYPE','SECRET',   'Secret (encrypted)'),

    -- Days of week
    ('DAY_OF_WEEK','SUNDAY',    'Sunday'),
    ('DAY_OF_WEEK','MONDAY',    'Monday'),
    ('DAY_OF_WEEK','TUESDAY',   'Tuesday'),
    ('DAY_OF_WEEK','WEDNESDAY', 'Wednesday'),
    ('DAY_OF_WEEK','THURSDAY',  'Thursday'),
    ('DAY_OF_WEEK','FRIDAY',    'Friday'),
    ('DAY_OF_WEEK','SATURDAY',  'Saturday'),

    -- Business date statuses
    ('BUSINESS_DATE_STATUS','OPEN',       'Open'),
    ('BUSINESS_DATE_STATUS','EOD_RUNNING','EOD Running'),
    ('BUSINESS_DATE_STATUS','EOD_DONE',   'EOD Complete'),
    ('BUSINESS_DATE_STATUS','CLOSED',     'Closed'),
    ('BUSINESS_DATE_STATUS','LOCKED',     'Locked'),

    -- Holiday types
    ('HOLIDAY_TYPE','PUBLIC',        'Public Holiday'),
    ('HOLIDAY_TYPE','BANK',          'Bank Holiday'),
    ('HOLIDAY_TYPE','RELIGIOUS',     'Religious Holiday'),
    ('HOLIDAY_TYPE','NATIONAL',      'National Holiday'),
    ('HOLIDAY_TYPE','INTERNAL',      'Internal Holiday'),
    ('HOLIDAY_TYPE','REGIONAL',      'Regional Holiday')
ON CONFLICT (domain, code) DO NOTHING;

-- Reconciliation module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- Reconciliation sources
    ('RECONCILIATION_SOURCE','BANK_STATEMENT', 'Bank Statement'),
    ('RECONCILIATION_SOURCE','MOBILE_MONEY',   'Mobile Money'),
    ('RECONCILIATION_SOURCE','CARD_NETWORK',   'Card Network'),
    ('RECONCILIATION_SOURCE','INTERBANK',      'Interbank Clearing'),
    ('RECONCILIATION_SOURCE','SWIFT',          'SWIFT'),
    ('RECONCILIATION_SOURCE','ATM',            'ATM'),
    ('RECONCILIATION_SOURCE','POS',            'POS'),
    ('RECONCILIATION_SOURCE','AGENT',          'Agent Banking'),
    ('RECONCILIATION_SOURCE','INTERNAL',       'Internal'),
    ('RECONCILIATION_SOURCE','SUSPENSE',       'Suspense Account'),
    ('RECONCILIATION_SOURCE','OTHER',          'Other'),

    -- Batch statuses
    ('RECONCILIATION_BATCH_STATUS','DRAFT',              'Draft'),
    ('RECONCILIATION_BATCH_STATUS','IMPORTING',          'Importing'),
    ('RECONCILIATION_BATCH_STATUS','MATCHING',           'Matching'),
    ('RECONCILIATION_BATCH_STATUS','EXCEPTIONS_PENDING', 'Exceptions Pending'),
    ('RECONCILIATION_BATCH_STATUS','RECONCILED',         'Reconciled'),
    ('RECONCILIATION_BATCH_STATUS','REJECTED',           'Rejected'),
    ('RECONCILIATION_BATCH_STATUS','CANCELLED',          'Cancelled'),

    -- Item source
    ('RECONCILIATION_ITEM_SOURCE','INTERNAL', 'Internal'),
    ('RECONCILIATION_ITEM_SOURCE','EXTERNAL', 'External'),

    -- Item statuses
    ('RECONCILIATION_ITEM_STATUS','UNMATCHED',  'Unmatched'),
    ('RECONCILIATION_ITEM_STATUS','MATCHED',    'Matched'),
    ('RECONCILIATION_ITEM_STATUS','EXCLUDED',   'Excluded'),
    ('RECONCILIATION_ITEM_STATUS','WRITTEN_OFF','Written Off'),

    -- Match types
    ('RECONCILIATION_MATCH_TYPE','EXACT',      'Exact Match'),
    ('RECONCILIATION_MATCH_TYPE','TOLERANCE',  'Within Tolerance'),
    ('RECONCILIATION_MATCH_TYPE','MANUAL',     'Manual Match'),
    ('RECONCILIATION_MATCH_TYPE','SPLIT',      'Split Match'),
    ('RECONCILIATION_MATCH_TYPE','COMBINED',   'Combined Match'),
    ('RECONCILIATION_MATCH_TYPE','RULE_BASED', 'Rule-Based Match'),

    -- Exception types
    ('RECONCILIATION_EXCEPTION_TYPE','UNMATCHED_EXTERNAL',  'Unmatched External'),
    ('RECONCILIATION_EXCEPTION_TYPE','UNMATCHED_INTERNAL',  'Unmatched Internal'),
    ('RECONCILIATION_EXCEPTION_TYPE','AMOUNT_MISMATCH',     'Amount Mismatch'),
    ('RECONCILIATION_EXCEPTION_TYPE','DATE_MISMATCH',       'Date Mismatch'),
    ('RECONCILIATION_EXCEPTION_TYPE','DUPLICATE',           'Duplicate Entry'),
    ('RECONCILIATION_EXCEPTION_TYPE','MISSING_REFERENCE',   'Missing Reference'),
    ('RECONCILIATION_EXCEPTION_TYPE','DIRECTION_MISMATCH',  'Debit/Credit Mismatch'),
    ('RECONCILIATION_EXCEPTION_TYPE','CURRENCY_MISMATCH',   'Currency Mismatch'),
    ('RECONCILIATION_EXCEPTION_TYPE','UNKNOWN',             'Unknown'),

    -- Exception statuses
    ('RECONCILIATION_EXCEPTION_STATUS','OPEN',         'Open'),
    ('RECONCILIATION_EXCEPTION_STATUS','UNDER_REVIEW', 'Under Review'),
    ('RECONCILIATION_EXCEPTION_STATUS','ADJUSTED',     'Adjusted'),
    ('RECONCILIATION_EXCEPTION_STATUS','WRITTEN_OFF',  'Written Off'),
    ('RECONCILIATION_EXCEPTION_STATUS','RESOLVED',     'Resolved'),
    ('RECONCILIATION_EXCEPTION_STATUS','ESCALATED',    'Escalated'),
    ('RECONCILIATION_EXCEPTION_STATUS','CANCELLED',    'Cancelled'),

    -- Adjustment statuses
    ('RECONCILIATION_ADJUSTMENT_STATUS','DRAFT',    'Draft'),
    ('RECONCILIATION_ADJUSTMENT_STATUS','PENDING',  'Pending Approval'),
    ('RECONCILIATION_ADJUSTMENT_STATUS','APPROVED', 'Approved'),
    ('RECONCILIATION_ADJUSTMENT_STATUS','POSTED',   'Posted'),
    ('RECONCILIATION_ADJUSTMENT_STATUS','REVERSED', 'Reversed'),
    ('RECONCILIATION_ADJUSTMENT_STATUS','REJECTED', 'Rejected')
ON CONFLICT (domain, code) DO NOTHING;

-- Integration / External Systems module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- Integration provider types
    ('INTEGRATION_PROVIDER_TYPE','CORE_BANKING',  'Core Banking'),
    ('INTEGRATION_PROVIDER_TYPE','MOBILE_MONEY',  'Mobile Money'),
    ('INTEGRATION_PROVIDER_TYPE','CARD_PROCESSOR','Card Processor'),
    ('INTEGRATION_PROVIDER_TYPE','PAYMENT_GATEWAY','Payment Gateway'),
    ('INTEGRATION_PROVIDER_TYPE','CREDIT_BUREAU', 'Credit Bureau'),
    ('INTEGRATION_PROVIDER_TYPE','AML_KYC',       'AML / KYC Provider'),
    ('INTEGRATION_PROVIDER_TYPE','REGULATOR',     'Regulator / Central Bank'),
    ('INTEGRATION_PROVIDER_TYPE','TAX_AUTHORITY', 'Tax Authority'),
    ('INTEGRATION_PROVIDER_TYPE','SWIFT',         'SWIFT Network'),
    ('INTEGRATION_PROVIDER_TYPE','RTGS',          'RTGS Network'),
    ('INTEGRATION_PROVIDER_TYPE','SMS_GATEWAY',   'SMS Gateway'),
    ('INTEGRATION_PROVIDER_TYPE','EMAIL_GATEWAY', 'Email Gateway'),
    ('INTEGRATION_PROVIDER_TYPE','IDENTITY',      'Identity Provider (SSO)'),
    ('INTEGRATION_PROVIDER_TYPE','ANALYTICS',     'Analytics / BI'),
    ('INTEGRATION_PROVIDER_TYPE','OTHER',         'Other'),

    -- Integration statuses
    ('INTEGRATION_STATUS','INACTIVE',  'Inactive'),
    ('INTEGRATION_STATUS','ACTIVE',    'Active'),
    ('INTEGRATION_STATUS','DEGRADED',  'Degraded'),
    ('INTEGRATION_STATUS','SUSPENDED', 'Suspended'),
    ('INTEGRATION_STATUS','ERROR',     'Error'),
    ('INTEGRATION_STATUS','DEPRECATED','Deprecated'),

    -- Integration log statuses
    ('INTEGRATION_LOG_STATUS','SUCCESS',      'Success'),
    ('INTEGRATION_LOG_STATUS','FAILED',       'Failed'),
    ('INTEGRATION_LOG_STATUS','TIMEOUT',      'Timed Out'),
    ('INTEGRATION_LOG_STATUS','RATE_LIMITED', 'Rate Limited'),
    ('INTEGRATION_LOG_STATUS','PENDING',      'Pending'),
    ('INTEGRATION_LOG_STATUS','RETRYING',     'Retrying'),
    ('INTEGRATION_LOG_STATUS','SKIPPED',      'Skipped'),
    ('INTEGRATION_LOG_STATUS','UNKNOWN',      'Unknown'),

    -- Webhook statuses
    ('WEBHOOK_STATUS','ACTIVE',    'Active'),
    ('WEBHOOK_STATUS','SUSPENDED', 'Suspended'),
    ('WEBHOOK_STATUS','DISABLED',  'Disabled'),
    ('WEBHOOK_STATUS','FAILED',    'Failed'),
    ('WEBHOOK_STATUS','ARCHIVED',  'Archived'),

    -- Webhook event types
    ('WEBHOOK_EVENT_TYPE','TRANSACTION',   'Transaction Events'),
    ('WEBHOOK_EVENT_TYPE','PAYMENT',       'Payment Events'),
    ('WEBHOOK_EVENT_TYPE','LOAN',          'Loan Events'),
    ('WEBHOOK_EVENT_TYPE','ACCOUNT',       'Account Events'),
    ('WEBHOOK_EVENT_TYPE','CLIENT',        'Client Events'),
    ('WEBHOOK_EVENT_TYPE','CARD',          'Card Events'),
    ('WEBHOOK_EVENT_TYPE','FRAUD',         'Fraud / AML Events'),
    ('WEBHOOK_EVENT_TYPE','COMPLIANCE',    'Compliance Events'),
    ('WEBHOOK_EVENT_TYPE','SYSTEM',        'System Events'),
    ('WEBHOOK_EVENT_TYPE','CUSTOM',        'Custom Events'),

    -- API client statuses
    ('API_CLIENT_STATUS','ACTIVE',     'Active'),
    ('API_CLIENT_STATUS','SUSPENDED',  'Suspended'),
    ('API_CLIENT_STATUS','REVOKED',    'Revoked'),
    ('API_CLIENT_STATUS','EXPIRED',    'Expired'),
    ('API_CLIENT_STATUS','PENDING',    'Pending Approval'),
    ('API_CLIENT_STATUS','BLOCKED',    'Blocked'),

    -- API log statuses
    ('API_LOG_STATUS','SUCCESS',      'Success'),
    ('API_LOG_STATUS','REDIRECT',     'Redirect'),
    ('API_LOG_STATUS','CLIENT_ERROR', 'Client Error (4xx)'),
    ('API_LOG_STATUS','SERVER_ERROR', 'Server Error (5xx)'),
    ('API_LOG_STATUS','UNAUTHORIZED', 'Unauthorized'),
    ('API_LOG_STATUS','FORBIDDEN',    'Forbidden'),
    ('API_LOG_STATUS','RATE_LIMITED', 'Rate Limited'),
    ('API_LOG_STATUS','UNKNOWN',      'Unknown'),

    -- HTTP methods
    ('HTTP_METHOD','GET',     'GET'),
    ('HTTP_METHOD','POST',    'POST'),
    ('HTTP_METHOD','PUT',     'PUT'),
    ('HTTP_METHOD','PATCH',   'PATCH'),
    ('HTTP_METHOD','DELETE',  'DELETE'),
    ('HTTP_METHOD','HEAD',    'HEAD'),
    ('HTTP_METHOD','OPTIONS', 'OPTIONS'),

    -- Credential types
    ('CREDENTIAL_TYPE','API_KEY',       'API Key'),
    ('CREDENTIAL_TYPE','API_SECRET',    'API Secret'),
    ('CREDENTIAL_TYPE','OAUTH_CLIENT_ID','OAuth Client ID'),
    ('CREDENTIAL_TYPE','OAUTH_SECRET',  'OAuth Client Secret'),
    ('CREDENTIAL_TYPE','BEARER_TOKEN',  'Bearer Token'),
    ('CREDENTIAL_TYPE','BASIC_AUTH',    'Basic Auth'),
    ('CREDENTIAL_TYPE','CERTIFICATE',   'Certificate'),
    ('CREDENTIAL_TYPE','PRIVATE_KEY',   'Private Key'),
    ('CREDENTIAL_TYPE','PUBLIC_KEY',    'Public Key'),
    ('CREDENTIAL_TYPE','WEBHOOK_SECRET','Webhook Secret'),
    ('CREDENTIAL_TYPE','OTHER',         'Other')
ON CONFLICT (domain, code) DO NOTHING;

-- Security module domains
INSERT INTO lookup_values (domain, code, name) VALUES
    -- Password change reasons
    ('PASSWORD_CHANGE_REASON','USER_INITIATED',  'User Initiated'),
    ('PASSWORD_CHANGE_REASON','ADMIN_RESET',     'Admin Reset'),
    ('PASSWORD_CHANGE_REASON','POLICY_EXPIRED',  'Policy Expiry'),
    ('PASSWORD_CHANGE_REASON','FIRST_LOGIN',     'First Login'),
    ('PASSWORD_CHANGE_REASON','SECURITY_BREACH', 'Security Breach'),
    ('PASSWORD_CHANGE_REASON','ROLE_CHANGE',     'Role Change'),
    ('PASSWORD_CHANGE_REASON','MIGRATION',       'Data Migration'),

    -- Session statuses
    ('SESSION_STATUS','ACTIVE',   'Active'),
    ('SESSION_STATUS','ENDED',    'Ended'),
    ('SESSION_STATUS','EXPIRED',  'Expired'),
    ('SESSION_STATUS','REVOKED',  'Revoked'),
    ('SESSION_STATUS','SUSPENDED','Suspended'),

    -- Two-factor methods
    ('TWO_FACTOR_METHOD','TOTP',       'TOTP (Authenticator App)'),
    ('TWO_FACTOR_METHOD','SMS',        'SMS OTP'),
    ('TWO_FACTOR_METHOD','EMAIL',      'Email OTP'),
    ('TWO_FACTOR_METHOD','WHATSAPP',   'WhatsApp OTP'),
    ('TWO_FACTOR_METHOD','HARDWARE_KEY','Hardware Security Key'),
    ('TWO_FACTOR_METHOD','PUSH_APP',   'Push Notification App'),
    ('TWO_FACTOR_METHOD','BACKUP_CODES','Backup Codes'),

    -- Two-factor statuses
    ('TWO_FACTOR_STATUS','PENDING',   'Pending Enrollment'),
    ('TWO_FACTOR_STATUS','ACTIVE',    'Active'),
    ('TWO_FACTOR_STATUS','SUSPENDED', 'Suspended'),
    ('TWO_FACTOR_STATUS','DISABLED',  'Disabled'),
    ('TWO_FACTOR_STATUS','LOCKED',    'Locked'),

    -- Security event types
    ('SECURITY_EVENT_TYPE','LOGIN_SUCCESS',        'Login Success'),
    ('SECURITY_EVENT_TYPE','LOGIN_FAILED',         'Login Failed'),
    ('SECURITY_EVENT_TYPE','LOGOUT',               'Logout'),
    ('SECURITY_EVENT_TYPE','PASSWORD_CHANGE',      'Password Change'),
    ('SECURITY_EVENT_TYPE','PASSWORD_RESET',       'Password Reset'),
    ('SECURITY_EVENT_TYPE','PASSWORD_EXPIRED',     'Password Expired'),
    ('SECURITY_EVENT_TYPE','ACCOUNT_LOCKED',       'Account Locked'),
    ('SECURITY_EVENT_TYPE','ACCOUNT_UNLOCKED',     'Account Unlocked'),
    ('SECURITY_EVENT_TYPE','MFA_ENROLLED',         'MFA Enrolled'),
    ('SECURITY_EVENT_TYPE','MFA_ENABLED',          'MFA Enabled'),
    ('SECURITY_EVENT_TYPE','MFA_DISABLED',         'MFA Disabled'),
    ('SECURITY_EVENT_TYPE','MFA_STATUS_CHANGED',   'MFA Status Changed'),
    ('SECURITY_EVENT_TYPE','MFA_VERIFIED',         'MFA Verified'),
    ('SECURITY_EVENT_TYPE','MFA_FAILED',           'MFA Failed'),
    ('SECURITY_EVENT_TYPE','SESSION_STARTED',      'Session Started'),
    ('SECURITY_EVENT_TYPE','SESSION_ENDED',        'Session Ended'),
    ('SECURITY_EVENT_TYPE','SESSION_EXPIRED',      'Session Expired'),
    ('SECURITY_EVENT_TYPE','SESSION_REVOKED',      'Session Revoked'),
    ('SECURITY_EVENT_TYPE','SESSION_STATUS_CHANGED','Session Status Changed'),
    ('SECURITY_EVENT_TYPE','PERMISSION_DENIED',    'Permission Denied'),
    ('SECURITY_EVENT_TYPE','ROLE_GRANTED',         'Role Granted'),
    ('SECURITY_EVENT_TYPE','ROLE_REVOKED',         'Role Revoked'),
    ('SECURITY_EVENT_TYPE','SUSPICIOUS_ACTIVITY',  'Suspicious Activity'),
    ('SECURITY_EVENT_TYPE','BRUTE_FORCE_ATTEMPT',  'Brute Force Attempt'),
    ('SECURITY_EVENT_TYPE','DATA_EXPORT',          'Data Export'),
    ('SECURITY_EVENT_TYPE','CONFIG_CHANGE',        'Configuration Change'),
    ('SECURITY_EVENT_TYPE','IP_BLOCKED',           'IP Blocked'),
    ('SECURITY_EVENT_TYPE','POLICY_VIOLATION',     'Policy Violation'),

    -- Severity levels
    ('SECURITY_EVENT_SEVERITY','DEBUG',    'Debug'),
    ('SECURITY_EVENT_SEVERITY','INFO',     'Info'),
    ('SECURITY_EVENT_SEVERITY','NOTICE',   'Notice'),
    ('SECURITY_EVENT_SEVERITY','WARNING',  'Warning'),
    ('SECURITY_EVENT_SEVERITY','ERROR',    'Error'),
    ('SECURITY_EVENT_SEVERITY','CRITICAL', 'Critical'),
    ('SECURITY_EVENT_SEVERITY','ALERT',    'Alert'),

    -- Access actions
    ('ACCESS_ACTION','CREATE',    'Create'),
    ('ACCESS_ACTION','READ',      'Read'),
    ('ACCESS_ACTION','UPDATE',    'Update'),
    ('ACCESS_ACTION','DELETE',    'Delete'),
    ('ACCESS_ACTION','LIST',      'List'),
    ('ACCESS_ACTION','EXPORT',    'Export'),
    ('ACCESS_ACTION','IMPORT',    'Import'),
    ('ACCESS_ACTION','PRINT',     'Print'),
    ('ACCESS_ACTION','DOWNLOAD',  'Download'),
    ('ACCESS_ACTION','LOGIN',     'Login'),
    ('ACCESS_ACTION','LOGOUT',    'Logout'),
    ('ACCESS_ACTION','APPROVE',   'Approve'),
    ('ACCESS_ACTION','REJECT',    'Reject'),
    ('ACCESS_ACTION','EXECUTE',   'Execute'),
    ('ACCESS_ACTION','CONFIGURE', 'Configure'),
    ('ACCESS_ACTION','OTHER',     'Other')
ON CONFLICT (domain, code) DO NOTHING;

-- ============================================================
-- SECTION 5: VERIFICATION SUMMARY
-- ============================================================
SELECT domain, COUNT(*) AS total_values
  FROM lookup_values
  GROUP BY domain
  ORDER BY domain;