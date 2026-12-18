# Doez CBS — System Documentation

## 1. Overview

**Doez CBS** is a modular, microservices-based Core Banking System designed for financial institutions, microfinance institutions (MFIs), and SACCOs. It provides end-to-end banking operations including client onboarding, deposit/savings accounts, general ledger accounting, loan origination and daily interest accrual, collateral registry, BNR/IFRS 9 provisioning, teller/cheque/ATM operations, fee tarification, End-of-Day (EOD) batch processing, and regulatory reporting.

---

## 2. System Architecture

![Doez CBS System Architecture](./images/doez_cbs_architecture.jpg)

### Architectural Flow

```mermaid
flowchart TD
    Web["Web Portal (React 19 + TypeScript + Vite + Tailwind)"]
    Android["Android MoMo App"]
    GW["API Gateway (FastAPI :8000)\nLongest-Prefix Routing • CORS • Health Check"]

    ID["Identity Service (:8001)\nAuth, RBAC, Institution, System, Licensing, Notifications"]
    ACC["Accounts Service (:8002)\nClients, Accounts, Savings, Documents"]
    LDG["Ledger Service (:8003)\nTransactions, GL, Fees, Reconciliation"]
    LN["Loans Service (:8004)\nOrigination, Collateral, Daily Accrual, IFRS 9"]
    AST["Assets Service (:8006)\nFixed Assets & Depreciation"]
    PAY["Payments Service (:8007)\nTeller, Cheques, ATM, Mobile, Integrations"]
    RPT["Reporting Service (:8009)\nEOD, Provisioning, Reports, Dashboard"]

    LIC["License Engine (:8005)\nEd25519 License Authority"]
    MOMO["MTN MoMo Gateway (:8008)\nMobile Money Bridge"]

    PG[("PostgreSQL\nPer-Service Isolated Databases")]

    Web --> GW
    Android --> GW
    GW --> ID
    GW --> ACC
    GW --> LDG
    GW --> LN
    GW --> AST
    GW --> PAY
    GW --> RPT
    GW --> LIC
    GW --> MOMO

    ID --> PG
    ACC --> PG
    LDG --> PG
    LN --> PG
    AST --> PG
    PAY --> PG
    RPT --> PG
    MOMO --> PG
```

---

## 3. Technology Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend Web Portal** | React 19, TypeScript, Vite 8, Tailwind CSS 4, React Router 7, TanStack React Query 5, Axios |
| **API Gateway & Microservices** | Python 3.13, FastAPI, Uvicorn, SQLAlchemy ORM, Pydantic |
| **Database** | PostgreSQL (dedicated database per microservice) |
| **Licensing & Cryptography** | Standalone Ed25519 License Authority (`doez_license_engine`) |
| **Mobile Money Integration** | Standalone MTN MoMo Gateway (`momo_service`) + Android app (`android_momo_app`) |
| **Packaging & Deployment** | Docker Compose (`deploy/`), Debian `.deb` packaging (`packaging/`), Windows/Linux scripts |

---

## 4. Microservices & Port Map

All external API traffic enters through the **API Gateway** on port **`8000`**, which routes requests via longest-prefix matching (`backend/microservices/registry.py`) to the target microservice:

| Service | Port | Module(s) | API Prefixes |
| :--- | :--- | :--- | :--- |
| **API Gateway** | `8000` | `gateway.py` | `/api/v1/*`, `/api/v1/health` |
| **Identity** | `8001` | `auth`, `admin`, `rbac`, `security`, `institution`, `system`, `licensing`, `currencies`, `notifications` | `/api/v1/auth`, `/api/v1/admin`, `/api/v1/rbac`, `/api/v1/security`, `/api/v1/institution`, `/api/v1/system`, `/api/v1/licensing`, `/api/v1/currencies`, `/api/v1/notifications` |
| **Accounts** | `8002` | `client`, `account`, `savings`, `documents` | `/api/v1/clients`, `/api/v1/accounts`, `/api/v1/savings`, `/api/v1/documents` |
| **Ledger** | `8003` | `transactions`, `gl`, `fees`, `reconciliation` | `/api/v1/transactions`, `/api/v1/gl`, `/api/v1/fees`, `/api/v1/reconciliation` |
| **Loans** | `8004` | `loans` | `/api/v1/loans` |
| **License Engine** | `8005` | `doez_license_engine` | `/api/v1/license-authority` |
| **Assets** | `8006` | `assets` | `/api/v1/assets` |
| **Payments** | `8007` | `payments`, `teller`, `mobile`, `integration`, `cheques`, `atm` | `/api/v1/payments`, `/api/v1/teller`, `/api/v1/mobile`, `/api/v1/integrations`, `/api/v1/cheques`, `/api/v1/atm` |
| **MoMo Gateway** | `8008` | `momo_service` | `/api/v1/momo` |
| **Reporting** | `8009` | `eod`, `provisioning`, `repoting`, `dashboard` | `/api/v1/eod`, `/api/v1/provisioning`, `/api/v1/reports`, `/api/v1/dashboard` |

---

## 5. Core Banking Modules

### 5.1 Identity, Security & RBAC
- JWT authentication with role-based access control (`rbac`).
- Granular per-module `VIEW_<MODULE>` permissions controlling sidebar navigation and page access, plus maker-checker approval workflows across sensitive operations.
- Ed25519 cryptographic license verification (`doez_license_engine`).

### 5.2 Clients, Accounts & Savings
- Individual and corporate client KYC profiles, identity verification, and document uploads (`backend/uploads/clients`).
- Current/checking accounts, savings products, interest posting, account freezes, and account statements.

### 5.3 General Ledger, Transactions & Fee Tarification
- Double-entry General Ledger (`gl`) with Chart of Accounts, journal entries, trial balance, and automated reconciliation.
- Configurable **Fee Definitions** (`FLAT`, `PERCENTAGE`, `TIERED_FLAT`, `TIERED_PERCENTAGE`, `HYBRID`) with taxable flags, GL income/tax mapping, and maker-checker fee corrections.
- Automatic fee collection on teller, cheque book request, and ATM card issuance workflows.

### 5.4 Loans, Collateral & Daily Interest Accrual
- Multi-stage loan origination, disbursement, repayment, rescheduling, and write-off workflows.
- Supported amortization methods including **`DAILY_INTEREST_ACCRUAL`** (Actual/365 linear daily accrual starting from `0.00` per installment and accruing daily), `FLAT`, `AMORTIZED`, and `DECLINING_BALANCE`.
- **Collateral Registry** with mandatory linking to existing active loans, market/forced-sale valuations, and lien tracking.

### 5.5 Teller, Cheques & ATM Operations
- **Teller**: Cash deposits, withdrawals, cheque withdrawals, till assignment, and vault balancing.
- **Cheques**: 4-stage lifecycle (`Request -> Register (Serial Range) -> Issue -> Reports`) with configurable request fees and cheque clearing.
- **ATM**: Card issuance, status lifecycle management, and ATM transaction processing.

### 5.6 EOD, BNR Provisioning & Regulatory Reporting
- **End-of-Day (EOD)** engine: Business date advancement, CASA interest accrual, daily loan interest accrual, overdue DPD scan, and loan penalty accrual.
- **BNR / IFRS 9 Provisioning**: Collateral-netted Expected Credit Loss (ECL) and regulatory loan classification provisioning.
- **Regulatory & Operational Reports**: Loan repayment schedules (`REP_LOAN_REPAYMENT_SCHEDULE`), aging balance reports (`REP_AGING_BALANCE`), cheque/ATM/GL reports, and executive dashboards.

---

## 6. Directory Structure

```text
Doez_CBS/
├── backend/
│   ├── gateway.py                 # FastAPI API Gateway (:8000)
│   ├── microservices/             # Registry, HTTP client, DB bootstrap
│   ├── services/                  # Individual microservice entrypoints
│   ├── app/                       # Domain modules (auth, loans, gl, eod, etc.)
│   ├── start_microservices.ps1    # Windows microservice launcher
│   ├── stop_microservices.ps1     # Windows microservice stopper
│   └── start_all_services.bat     # Batch wrapper for Windows startup
├── frontend/doez/                 # React 19 + TypeScript + Vite web portal
├── doez_license_engine/           # Standalone Ed25519 License Authority (:8005)
├── momo_service/                  # MTN MoMo Gateway (:8008)
├── android_momo_app/              # Android mobile companion app
├── database_schemas/              # SQL init scripts & reference CSVs
├── deploy/                        # Docker Compose & client build scripts
├── packaging/                     # Debian (.deb) build configuration
└── docs/                          # System documentation & architecture diagrams
```

---

## 7. Running & Operations

### Start Backend Microservices (Windows)
Run from `backend\`:
```bat
start_all_services.bat
```
Or directly via PowerShell:
```powershell
cd backend
.\start_microservices.ps1
```

### Health Check
```text
GET http://127.0.0.1:8000/api/v1/health
```
Expected response reports `"status": "healthy"` and `"services_healthy": "7/7"`.

### Start Frontend Web Portal
```bash
cd frontend/doez
npm install
npm run dev
```

### Stop Services
Run `stop_all_services.bat` from the repository root (or `backend\stop_microservices.ps1`).
