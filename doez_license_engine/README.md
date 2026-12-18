# DOEZ CBS - Sovereign License Generation Authority Engine

> **Isolated Security Microservice & CLI for Core Banking Cryptographic Licensing**
> **Port: 8005** *(Physically separated from Core Banking System on Port 8000)*

---

## 1. Architectural Separation & Security Boundary

In modern enterprise banking software architectures, **license minting** and **license consumption** are strictly segregated:

| Component | Default Port | Security Role |
| :--- | :--- | :--- |
| **Core Banking System (CBS)** | `8000` | **Client / Consumer**: Installed in the bank/institution environment. Only verifies and activates signed `.lic` packages. License generation endpoints are disabled. |
| **License Authority Engine (This Project)** | `8005` | **Vendor Sovereign Authority**: Held exclusively by the software authority (Doez Technologies Ltd). Holds master HMAC-SHA256 signing seeds to issue verifiable license packages. |

---

## 2. Installation & Quick Start

### Installation
```bash
cd doez_license_engine
python -m venv venv
# Windows
.\venv\Scripts\activate
# Linux/macOS
source venv/bin/activate

pip install -r requirements.txt
```

### Running the Authority Server (Port 8005)
```bash
python run.py --port 8005
```
Or using uvicorn directly:
```bash
uvicorn main:app --host 0.0.0.0 --port 8005 --reload
```

Interactive Web UI & Documentation:
- **Visual License Studio Portal:** `http://localhost:8005/` (Dedicated Web UI for minting, token verification, and tier management)
- **Swagger API Docs:** `http://localhost:8005/docs`
- **Health Check:** `http://localhost:8005/health`

### Running the Standalone Frontend via Node (Optional)
```bash
cd web
npm run dev
# Serves visual studio at http://localhost:5174
```

---

## 3. CLI Direct License Generation

You can mint signed cryptographic licenses offline directly using the CLI:

### Commercial Bank (Tier 1 Perpetual Enterprise)
```bash
python cli.py --institution "National Bank" --tier TIER_1 --type ENTERPRISE --perpetual --out national_bank.lic
```

### SACCO / Microfinance Institution (Tier 2 1-Year License)
```bash
python cli.py --institution "Kigali SACCO" --tier TIER_2 --type STANDARD --days 365 --branches 10 --users 50 --out sacco.lic
```

### Hardware-Locked Node License
```bash
python cli.py --institution "Apex Bank" --tier TIER_1 --fingerprint "DA5675CF57A20560E122AD0F1F282443" --out apex.lic
```

### Verifying a License File
```bash
python cli.py --verify national_bank.lic
```

---

## 4. API Endpoints

All generation and verification endpoints are secured by the master authority key (`X-License-Authority-Key`):

- `GET /api/v1/license/health`: Engine health status and security boundary info.
- `GET /api/v1/license/presets`: Standard banking tier presets with regulatory quotas.
- `GET /api/v1/license/fingerprint`: Host machine hardware fingerprint.
- `POST /api/v1/license/generate`: Mints new signed cryptographic licenses.
- `POST /api/v1/license/verify`: Cryptographically checks and audits any license token.
