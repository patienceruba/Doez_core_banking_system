# Doez MoMo - Standalone Native Android Mobile App

A dedicated native Android application built in **Kotlin** for **Android Studio** to manage **MTN Mobile Money (MoMo) Push and Pull** transactions independently from the Core Banking System monolith.

---

## 🏛️ Architecture Overview

```
               [ Android Studio Mobile App ]
             (Kotlin + MVVM + Material 3)
                          │
                          │ HTTP REST (Port 8001)
                          ▼
            [ Standalone MoMo Microservice ]
               (FastAPI on Port 8001)
                          │
         ┌────────────────┴────────────────┐
         ▼                                 ▼
[ Dedicated Database ]             [ MTN MoMo API ]
  (doez_momo_db)             (sandbox.momodeveloper.mtn.com)
```

- **Dedicated MoMo Microservice**: Running on port `8001` with its own PostgreSQL database (`doez_momo_db`).
- **Complete Isolation**: Core banking operations remain untouched; MoMo transactions, float balances, and audit logs are persisted exclusively in `doez_momo_db`.
- **MTN MoMo Integration**: Configured with MTN API User Reference ID, Subscription Key, and API Key for Push (RequestToPay) and Pull (Disbursement/Transfer).

---

## 🚀 How to Open & Run in Android Studio

1. **Launch Android Studio**.
2. Click **Open** (or **File > Open...**).
3. Navigate to and select the directory:
   ```
   c:\Users\TC KIRA\Desktop\project\Doez_CBS\android_momo_app
   ```
4. Allow Android Studio to sync Gradle dependencies.
5. Select an **Android Emulator** (or connect a physical Android device via USB debugging).
6. Click the green **Run (▶)** button.

### 🌐 Network Configuration for Emulator / Physical Device:
- **Android Studio Emulator**: Automatically uses `http://10.0.2.2:8001` (pre-configured as default in the app).
- **Physical Android Phone**: In the app's **Settings** tab, update the Server URL to your computer's local IP address (e.g. `http://192.168.1.15:8001`), then click **Test Microservice Connection**.

---

## 📱 Features

1. **Dashboard (Home)**:
   - Live MoMo Float balance display
   - Real-time Microservice & Dedicated Database connection health pill
   - Quick action shortcuts for Push & Pull
   - Recent activity list

2. **MoMo Push (Collection / Deposit)**:
   - Prompt customer's phone for MTN MoMo PIN approval
   - Rwandan phone number format validation
   - CBS target account linking

3. **MoMo Pull (Disbursement / Withdrawal)**:
   - Send funds from float/CBS to mobile subscriber phone number
   - Instant transaction ID confirmation

4. **Transactions Ledger**:
   - Filterable transaction history loaded from `doez_momo_db`
   - Detailed status indicators (`SUCCESSFUL`, `PENDING`, `FAILED`)
   - Pull-to-refresh synchronization

5. **Settings**:
   - Dynamic microservice endpoint configuration
   - One-tap connection diagnostic test

