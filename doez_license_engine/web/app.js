/**
 * ==============================================================================
 * DOEZ LICENSE AUTHORITY ENGINE — FRONTEND CLIENT SCRIPT
 * Sovereign Cryptographic Minting & Token Audit Portal (Port 8005)
 * ==============================================================================
 */

// 21 Core Banking System Modules Definition
const CBS_MODULE_DEFINITIONS = {
    TELLER: { name: "Teller & Cash Counter", category: "Core Operations", icon: "🏧" },
    ACCOUNTS: { name: "Current & Savings (CASA)", category: "Core Operations", icon: "💳" },
    DEPOSITS: { name: "Fixed Term Deposits", category: "Core Operations", icon: "📈" },
    PAYMENTS: { name: "Interbank & Switch Payments", category: "Core Operations", icon: "⚡" },
    TRANSACTIONS: { name: "Double-Entry Transaction Engine", category: "Core Operations", icon: "🔄" },

    LOANS: { name: "Credit & Lending Suite", category: "Credit & Risk", icon: "📑" },
    PROVISIONING: { name: "Loan Loss Provisioning (IFRS-9 / BNR)", category: "Credit & Risk", icon: "⚖️" },
    RECONCILIATION: { name: "Automated Reconciliation", category: "Credit & Risk", icon: "🔍" },

    GL: { name: "General Ledger & Chart of Accounts", category: "Accounting & Treasury", icon: "🏛️" },
    EOD: { name: "End of Day (EOD) Batch Engine", category: "Accounting & Treasury", icon: "⏱️" },
    FOREX: { name: "Forex & Multi-Currency Engine", category: "Accounting & Treasury", icon: "💱" },
    REPORTS: { name: "Regulatory & Financial Reporting", category: "Accounting & Treasury", icon: "📊" },

    CLIENTS: { name: "Customer & KYC Management", category: "Security & Governance", icon: "👥" },
    USERS: { name: "Staff & User Access Control", category: "Security & Governance", icon: "👤" },
    PERMISSIONS: { name: "Granular RBAC Matrix", category: "Security & Governance", icon: "🛡️" },
    BRANCHES: { name: "Multi-Branch & Agency Banking", category: "Security & Governance", icon: "🏢" },
    LOOKUPS: { name: "System Lookups & Parameters", category: "Security & Governance", icon: "⚙️" },
    DOCUMENTS: { name: "Document & KYC Repository", category: "Security & Governance", icon: "📁" },
    NOTIFICATIONS: { name: "Real-time Notification Center", category: "Security & Governance", icon: "🔔" },
    FACE_AUTH: { name: "Facial Biometric Authentication", category: "Security & Governance", icon: "👤" },
    INTEGRATION: { name: "Open Banking & Webhook APIs", category: "Security & Governance", icon: "🔌" },
};

// Global State
const state = {
    engineBaseUrl: localStorage.getItem("doez_lic_engine_url") || window.location.origin || "http://localhost:8005",
    authorityKey: localStorage.getItem("doez_lic_authority_key") || "DOEZ-LIC-AUTHORITY-MASTER-2026",
    selectedModules: new Set(Object.keys(CBS_MODULE_DEFINITIONS)),
    activeCategory: "ALL",
    lastIssuedToken: null,
    lastIssuedSerial: null,
    detectedFingerprint: null,
};

// DOM Elements Cache
const DOM = {
    tabs: document.querySelectorAll(".nav-tab"),
    panes: document.querySelectorAll(".tab-pane"),
    engineStatusPill: document.getElementById("engine-status-pill"),
    engineStatusText: document.getElementById("engine-status-text"),
    keyStatusLabel: document.getElementById("key-status-label"),
    btnToggleKeyModal: document.getElementById("btn-toggle-key-modal"),
    cfgEngineUrl: document.getElementById("cfg-engine-url"),
    cfgMasterKey: document.getElementById("cfg-master-key"),
    btnSaveConfig: document.getElementById("btn-save-config"),
    btnPingEngine: document.getElementById("btn-ping-engine"),
    
    // Mint Form
    mintForm: document.getElementById("mint-form"),
    instName: document.getElementById("inst-name"),
    licenseType: document.getElementById("license-type"),
    licenseTier: document.getElementById("license-tier"),
    licenseEnv: document.getElementById("license-env"),
    validUntil: document.getElementById("valid-until"),
    isPerpetual: document.getElementById("is-perpetual"),
    gracePeriod: document.getElementById("grace-period"),
    hwFingerprint: document.getElementById("hw-fingerprint"),
    btnAutofillHw: document.getElementById("btn-autofill-hw"),
    maxBranches: document.getElementById("max-branches"),
    maxUsers: document.getElementById("max-users"),
    maxAccounts: document.getElementById("max-accounts"),
    maxClients: document.getElementById("max-clients"),
    moduleGrid: document.getElementById("module-grid"),
    modulesSelectedCount: document.getElementById("modules-selected-count"),
    btnSelectAllModules: document.getElementById("btn-select-all-modules"),
    btnClearModules: document.getElementById("btn-clear-modules"),
    filterChips: document.querySelectorAll(".filter-chip"),
    btnGenerateLicense: document.getElementById("btn-generate-license"),

    // Output Result
    resultPlaceholder: document.getElementById("result-placeholder"),
    resultContainer: document.getElementById("result-container"),
    outputBadge: document.getElementById("output-badge"),
    resSerial: document.getElementById("res-serial"),
    resKey: document.getElementById("res-key"),
    resToken: document.getElementById("res-token"),
    tokenSizeBytes: document.getElementById("token-size-bytes"),
    btnCopyToken: document.getElementById("btn-copy-token"),
    btnDownloadLic: document.getElementById("btn-download-lic"),
    btnVerifyIssued: document.getElementById("btn-verify-issued"),
    claimInst: document.getElementById("claim-inst"),
    claimTier: document.getElementById("claim-tier"),
    claimEnv: document.getElementById("claim-env"),
    claimExpiry: document.getElementById("claim-expiry"),
    claimHw: document.getElementById("claim-hw"),
    claimModules: document.getElementById("claim-modules"),

    // Audit Tab
    auditTokenInput: document.getElementById("audit-token-input"),
    btnRunAudit: document.getElementById("btn-run-audit"),
    btnClearAudit: document.getElementById("btn-clear-audit"),
    dropzone: document.getElementById("dropzone"),
    fileUpload: document.getElementById("file-upload"),
    auditPlaceholder: document.getElementById("audit-placeholder"),
    auditResults: document.getElementById("audit-results"),
    auditBadge: document.getElementById("audit-badge"),
    auditStatusBanner: document.getElementById("audit-status-banner"),
    auditStatusIcon: document.getElementById("audit-status-icon"),
    auditStatusTitle: document.getElementById("audit-status-title"),
    auditStatusDesc: document.getElementById("audit-status-desc"),
    audInst: document.getElementById("aud-inst"),
    audSerial: document.getElementById("aud-serial"),
    audKey: document.getElementById("aud-key"),
    audTier: document.getElementById("aud-tier"),
    audExpiry: document.getElementById("aud-expiry"),
    audHw: document.getElementById("aud-hw"),
    audModules: document.getElementById("aud-modules"),
    audSig: document.getElementById("aud-sig"),

    // Telemetry Tab
    telemHw: document.getElementById("telem-hw-fingerprint"),
    telemTimestamp: document.getElementById("telem-timestamp"),
    toastContainer: document.getElementById("toast-container"),
};

// =============================================================================
// TOAST NOTIFICATIONS
// =============================================================================
function showToast(message, type = "info") {
    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    
    let icon = "ℹ️";
    if (type === "success") icon = "✓";
    if (type === "error") icon = "⚠️";

    toast.innerHTML = `<span>${icon}</span><span>${message}</span>`;
    DOM.toastContainer.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = "0";
        toast.style.transform = "translateX(50px)";
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}

// =============================================================================
// TAB NAVIGATION
// =============================================================================
function setupNavigation() {
    DOM.tabs.forEach((tab) => {
        tab.addEventListener("click", () => {
            const targetId = `tab-${tab.dataset.tab}`;
            DOM.tabs.forEach((t) => t.classList.remove("active"));
            DOM.panes.forEach((p) => p.classList.remove("active"));

            tab.classList.add("active");
            const targetPane = document.getElementById(targetId);
            if (targetPane) targetPane.classList.add("active");
        });
    });

    // Master Key quick toggle to telemetry settings
    DOM.btnToggleKeyModal?.addEventListener("click", () => {
        document.querySelector('.nav-tab[data-tab="telemetry"]')?.click();
        DOM.cfgMasterKey?.focus();
    });
}

// =============================================================================
// MODULE GRID RENDERING & FILTERING
// =============================================================================
function renderModuleGrid() {
    if (!DOM.moduleGrid) return;
    DOM.moduleGrid.innerHTML = "";

    Object.entries(CBS_MODULE_DEFINITIONS).forEach(([code, def]) => {
        const isMatch = state.activeCategory === "ALL" || def.category === state.activeCategory;
        if (!isMatch) return;

        const isChecked = state.selectedModules.has(code);

        const label = document.createElement("label");
        label.className = "module-label";
        label.title = def.name;

        label.innerHTML = `
            <input type="checkbox" class="module-checkbox" value="${code}" ${isChecked ? "checked" : ""}>
            <div class="module-text-wrap">
                <span class="module-name">${def.icon} ${def.name}</span>
                <span class="module-code">${code}</span>
            </div>
        `;

        const checkbox = label.querySelector(".module-checkbox");
        checkbox.addEventListener("change", (e) => {
            if (e.target.checked) {
                state.selectedModules.add(code);
            } else {
                state.selectedModules.delete(code);
            }
            updateModuleCounts();
        });

        DOM.moduleGrid.appendChild(label);
    });

    updateModuleCounts();
}

function updateModuleCounts() {
    if (DOM.modulesSelectedCount) {
        DOM.modulesSelectedCount.textContent = state.selectedModules.size;
    }
}

function setupModuleControls() {
    DOM.btnSelectAllModules?.addEventListener("click", () => {
        Object.keys(CBS_MODULE_DEFINITIONS).forEach((code) => state.selectedModules.add(code));
        renderModuleGrid();
    });

    DOM.btnClearModules?.addEventListener("click", () => {
        state.selectedModules.clear();
        renderModuleGrid();
    });

    DOM.filterChips.forEach((chip) => {
        chip.addEventListener("click", () => {
            DOM.filterChips.forEach((c) => c.classList.remove("active"));
            chip.classList.add("active");
            state.activeCategory = chip.dataset.cat;
            renderModuleGrid();
        });
    });
}

// =============================================================================
// ENGINE CONNECTIVITY & TELEMETRY
// =============================================================================
async function checkEngineHealth() {
    try {
        const res = await fetch(`${state.engineBaseUrl}/api/v1/license/health`, {
            headers: { "X-License-Authority-Key": state.authorityKey }
        });
        if (res.ok) {
            const data = await res.json();
            DOM.engineStatusPill.className = "status-pill status-online";
            DOM.engineStatusText.textContent = `ONLINE :${data.port}`;
            if (DOM.telemTimestamp) DOM.telemTimestamp.textContent = data.timestamp;
            return true;
        } else {
            throw new Error(`HTTP ${res.status}`);
        }
    } catch (err) {
        DOM.engineStatusPill.className = "status-pill status-offline";
        DOM.engineStatusText.textContent = "OFFLINE (Port 8005)";
        return false;
    }
}

async function fetchHostFingerprint() {
    try {
        const res = await fetch(`${state.engineBaseUrl}/api/v1/license/fingerprint`);
        if (res.ok) {
            const data = await res.json();
            state.detectedFingerprint = data.hardware_fingerprint;
            if (DOM.telemHw) DOM.telemHw.textContent = data.hardware_fingerprint;
            return data.hardware_fingerprint;
        }
    } catch (err) {
        console.warn("Could not retrieve host fingerprint:", err);
    }
    return null;
}

// =============================================================================
// PRESETS APPLICATION
// =============================================================================
function setupPresets() {
    const presetButtons = document.querySelectorAll(".preset-btn");
    presetButtons.forEach((btn) => {
        btn.addEventListener("click", () => {
            const type = btn.dataset.preset;
            applyPreset(type);
        });
    });

    // Default 1-year expiry date for mint form
    const oneYearLater = new Date();
    oneYearLater.setFullYear(oneYearLater.getFullYear() + 1);
    if (DOM.validUntil) {
        DOM.validUntil.value = oneYearLater.toISOString().split("T")[0];
    }

    // Perpetual checkbox toggles expiry input
    DOM.isPerpetual?.addEventListener("change", (e) => {
        if (DOM.validUntil) {
            DOM.validUntil.disabled = e.target.checked;
        }
    });

    // Autofill hardware node fingerprint
    DOM.btnAutofillHw?.addEventListener("click", async () => {
        if (!state.detectedFingerprint) {
            await fetchHostFingerprint();
        }
        if (state.detectedFingerprint && DOM.hwFingerprint) {
            DOM.hwFingerprint.value = state.detectedFingerprint;
            showToast("Host hardware node fingerprint bound successfully!", "success");
        } else {
            showToast("Hardware fingerprint engine offline on Port 8005", "error");
        }
    });
}

function applyPreset(presetId) {
    const today = new Date();
    const oneYear = new Date();
    oneYear.setFullYear(today.getFullYear() + 1);
    const thirtyDays = new Date();
    thirtyDays.setDate(today.getDate() + 30);

    if (presetId === "ENTERPRISE_TIER1") {
        DOM.licenseType.value = "ENTERPRISE";
        DOM.licenseTier.value = "TIER_1";
        DOM.licenseEnv.value = "PRODUCTION";
        DOM.validUntil.value = oneYear.toISOString().split("T")[0];
        DOM.isPerpetual.checked = false;
        DOM.validUntil.disabled = false;
        DOM.gracePeriod.value = 30;
        DOM.maxBranches.value = 50;
        DOM.maxUsers.value = 500;
        DOM.maxAccounts.value = 250000;
        DOM.maxClients.value = 100000;
        Object.keys(CBS_MODULE_DEFINITIONS).forEach((c) => state.selectedModules.add(c));
        showToast("Applied Commercial Bank (Tier 1) Enterprise Preset", "info");
    } else if (presetId === "SACCO_TIER2") {
        DOM.licenseType.value = "ENTERPRISE";
        DOM.licenseTier.value = "TIER_2";
        DOM.licenseEnv.value = "PRODUCTION";
        DOM.validUntil.value = oneYear.toISOString().split("T")[0];
        DOM.isPerpetual.checked = false;
        DOM.validUntil.disabled = false;
        DOM.gracePeriod.value = 21;
        DOM.maxBranches.value = 15;
        DOM.maxUsers.value = 60;
        DOM.maxAccounts.value = 50000;
        DOM.maxClients.value = 25000;
        showToast("Applied SACCO / MFI (Tier 2) Preset", "info");
    } else if (presetId === "TRIAL_30") {
        DOM.licenseType.value = "TRIAL";
        DOM.licenseTier.value = "TIER_1";
        DOM.licenseEnv.value = "PILOT";
        DOM.validUntil.value = thirtyDays.toISOString().split("T")[0];
        DOM.isPerpetual.checked = false;
        DOM.validUntil.disabled = false;
        DOM.gracePeriod.value = 7;
        DOM.maxBranches.value = 3;
        DOM.maxUsers.value = 15;
        DOM.maxAccounts.value = 5000;
        DOM.maxClients.value = 2000;
        showToast("Applied 30-Day Evaluation Preset", "info");
    } else if (presetId === "PERPETUAL") {
        DOM.licenseType.value = "PERPETUAL";
        DOM.licenseTier.value = "TIER_1";
        DOM.licenseEnv.value = "PRODUCTION";
        DOM.isPerpetual.checked = true;
        DOM.validUntil.disabled = true;
        DOM.gracePeriod.value = 60;
        DOM.maxBranches.value = 999;
        DOM.maxUsers.value = 9999;
        DOM.maxAccounts.value = 1000000;
        DOM.maxClients.value = 500000;
        showToast("Applied Perpetual Lifetime Enterprise Preset", "success");
    }

    renderModuleGrid();
}

// =============================================================================
// MINTING & ISSUANCE CONTROLLER
// =============================================================================
function setupMintForm() {
    DOM.mintForm?.addEventListener("submit", async (e) => {
        e.preventDefault();

        const instName = DOM.instName.value.trim();
        if (!instName) {
            showToast("Institution Legal Name is required", "error");
            return;
        }

        const payload = {
            institution_name: instName,
            license_type: DOM.licenseType.value,
            tier: DOM.licenseTier.value,
            environment: DOM.licenseEnv.value,
            valid_from: new Date().toISOString(),
            valid_until: DOM.isPerpetual.checked ? null : (DOM.validUntil.value ? new Date(DOM.validUntil.value).toISOString() : null),
            grace_period_days: parseInt(DOM.gracePeriod.value || 30, 10),
            max_branches: parseInt(DOM.maxBranches.value || 1, 10),
            max_users: parseInt(DOM.maxUsers.value || 1, 10),
            max_accounts: parseInt(DOM.maxAccounts.value || 1, 10),
            max_clients: parseInt(DOM.maxClients.value || 1, 10),
            enabled_modules: Array.from(state.selectedModules),
            hardware_fingerprint: DOM.hwFingerprint.value.trim() || null,
        };

        DOM.btnGenerateLicense.classList.add("loading");
        DOM.btnGenerateLicense.disabled = true;

        try {
            const res = await fetch(`${state.engineBaseUrl}/api/v1/license/generate`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-License-Authority-Key": state.authorityKey,
                },
                body: JSON.stringify(payload),
            });

            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.detail || `Server returned ${res.status}`);
            }

            const data = await res.json();
            displayIssuedCertificate(data);
            showToast(`🎉 License ${data.serial_number} issued successfully!`, "success");
        } catch (err) {
            console.error("Minting Error:", err);
            showToast(`Issuance Error: ${err.message}`, "error");
        } finally {
            DOM.btnGenerateLicense.classList.remove("loading");
            DOM.btnGenerateLicense.disabled = false;
        }
    });

    // Copy Token Action
    DOM.btnCopyToken?.addEventListener("click", () => {
        if (!state.lastIssuedToken) return;
        navigator.clipboard.writeText(state.lastIssuedToken);
        showToast("✓ Armored license token copied to clipboard!", "success");
    });

    // Download .lic File Action
    DOM.btnDownloadLic?.addEventListener("click", () => {
        if (!state.lastIssuedToken) return;
        downloadLicFile(state.lastIssuedToken, state.lastIssuedSerial);
    });

    // Audit Issued Token in Verifier
    DOM.btnVerifyIssued?.addEventListener("click", () => {
        if (!state.lastIssuedToken) return;
        document.querySelector('.nav-tab[data-tab="audit"]')?.click();
        DOM.auditTokenInput.value = state.lastIssuedToken;
        DOM.btnRunAudit.click();
    });
}

function displayIssuedCertificate(data) {
    state.lastIssuedToken = data.license_token;
    state.lastIssuedSerial = data.serial_number;

    DOM.resultPlaceholder.classList.add("hidden");
    DOM.resultContainer.classList.remove("hidden");
    DOM.outputBadge.className = "badge badge-valid";
    DOM.outputBadge.textContent = "Issued & Signed";

    DOM.resSerial.textContent = data.serial_number;
    DOM.resKey.textContent = data.license_key;
    DOM.resToken.textContent = data.license_token;
    DOM.tokenSizeBytes.textContent = `${new Blob([data.license_token]).size} bytes`;

    const p = data.payload || {};
    DOM.claimInst.textContent = p.institution_name || "-";
    DOM.claimTier.textContent = `${p.license_type || "ENTERPRISE"} · ${p.tier || "TIER_1"}`;
    DOM.claimEnv.textContent = p.environment || "PRODUCTION";
    DOM.claimExpiry.textContent = p.valid_until ? p.valid_until.split("T")[0] : "Perpetual (No Expiration)";
    DOM.claimHw.textContent = p.hardware_fingerprint ? `${p.hardware_fingerprint.slice(0, 16)}...` : "Unrestricted (Portable)";
    DOM.claimModules.textContent = `${p.enabled_modules?.length || 0} Modules Authorized`;
}

function downloadLicFile(token, serial) {
    const blob = new Blob([token], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${serial || "doez_license"}.lic`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`Downloaded ${serial || "license"}.lic`, "info");
}

// =============================================================================
// TOKEN VERIFICATION & AUDIT LAB
// =============================================================================
function setupAuditLab() {
    DOM.btnRunAudit?.addEventListener("click", async () => {
        const token = DOM.auditTokenInput.value.trim();
        if (!token) {
            showToast("Please paste an armored token or drop a .lic file", "error");
            return;
        }

        DOM.btnRunAudit.classList.add("loading");
        DOM.btnRunAudit.disabled = true;

        try {
            const res = await fetch(`${state.engineBaseUrl}/api/v1/license/verify`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-License-Authority-Key": state.authorityKey,
                },
                body: JSON.stringify({ license_token: token }),
            });

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.detail || `Server returned ${res.status}`);
            }

            const data = await res.json();
            displayAuditResults(data);
        } catch (err) {
            console.error("Audit Failure:", err);
            displayAuditError(err.message);
        } finally {
            DOM.btnRunAudit.classList.remove("loading");
            DOM.btnRunAudit.disabled = false;
        }
    });

    DOM.btnClearAudit?.addEventListener("click", () => {
        DOM.auditTokenInput.value = "";
        DOM.auditPlaceholder.classList.remove("hidden");
        DOM.auditResults.classList.add("hidden");
        DOM.auditBadge.className = "badge badge-inactive";
        DOM.auditBadge.textContent = "No Token Tested";
    });

    // File Dropzone Handling
    DOM.dropzone?.addEventListener("click", () => DOM.fileUpload.click());

    DOM.dropzone?.addEventListener("dragover", (e) => {
        e.preventDefault();
        DOM.dropzone.classList.add("drag-over");
    });

    DOM.dropzone?.addEventListener("dragleave", () => {
        DOM.dropzone.classList.remove("drag-over");
    });

    DOM.dropzone?.addEventListener("drop", (e) => {
        e.preventDefault();
        DOM.dropzone.classList.remove("drag-over");
        const file = e.dataTransfer?.files?.[0];
        if (file) handleUploadedFile(file);
    });

    DOM.fileUpload?.addEventListener("change", (e) => {
        const file = e.target.files?.[0];
        if (file) handleUploadedFile(file);
    });
}

function handleUploadedFile(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
        const content = (e.target?.result || "").trim();
        DOM.auditTokenInput.value = content;
        showToast(`Loaded file: ${file.name}`, "info");
        DOM.btnRunAudit.click();
    };
    reader.readAsText(file);
}

function displayAuditResults(data) {
    DOM.auditPlaceholder.classList.add("hidden");
    DOM.auditResults.classList.remove("hidden");

    const p = data.payload || {};
    const isValid = data.valid;
    const isExpired = data.is_expired;

    if (isValid && !isExpired) {
        DOM.auditBadge.className = "badge badge-valid";
        DOM.auditBadge.textContent = "VALID CERTIFICATE";
        DOM.auditStatusBanner.className = "status-banner banner-valid";
        DOM.auditStatusIcon.textContent = "✓";
        DOM.auditStatusTitle.textContent = "Cryptographic Signature Authentic & Valid";
        DOM.auditStatusDesc.textContent = "Certificate signature matches Master HMAC-SHA256 authority key with zero tamper detections.";
    } else if (isValid && isExpired) {
        DOM.auditBadge.className = "badge badge-inactive";
        DOM.auditBadge.textContent = "EXPIRED";
        DOM.auditStatusBanner.className = "status-banner banner-expired";
        DOM.auditStatusIcon.textContent = "⏱️";
        DOM.auditStatusTitle.textContent = "Signature Authentic But License Has Expired";
        DOM.auditStatusDesc.textContent = "Certificate validly signed by authority, but operational validity window has lapsed.";
    } else {
        DOM.auditBadge.className = "badge badge-inactive";
        DOM.auditBadge.textContent = "INVALID / TAMPERED";
        DOM.auditStatusBanner.className = "status-banner banner-invalid";
        DOM.auditStatusIcon.textContent = "✕";
        DOM.auditStatusTitle.textContent = "Cryptographic Verification Failed";
        DOM.auditStatusDesc.textContent = "Signature mismatch! Payload claims have been modified or signed with an unrecognized key.";
    }

    DOM.audInst.textContent = p.institution_name || "-";
    DOM.audSerial.textContent = p.serial_number || "-";
    DOM.audKey.textContent = p.license_key || "-";
    DOM.audTier.textContent = `${p.license_type || "ENTERPRISE"} · ${p.tier || "TIER_1"} (${p.environment || "PRODUCTION"})`;
    
    if (p.valid_until) {
        const days = data.days_remaining !== null && data.days_remaining !== undefined ? ` (${data.days_remaining} days left)` : "";
        DOM.audExpiry.textContent = `${p.valid_until.split("T")[0]}${days}`;
    } else {
        DOM.audExpiry.textContent = "Perpetual (No Expiry Date)";
    }

    DOM.audHw.textContent = p.hardware_fingerprint || "None (Portable Appliance)";
    DOM.audModules.textContent = `${p.enabled_modules?.length || 0} Modules Activated`;
    DOM.audSig.textContent = data.signature || "-";
}

function displayAuditError(errMsg) {
    DOM.auditPlaceholder.classList.add("hidden");
    DOM.auditResults.classList.remove("hidden");
    DOM.auditBadge.className = "badge badge-inactive";
    DOM.auditBadge.textContent = "AUDIT ERROR";

    DOM.auditStatusBanner.className = "status-banner banner-invalid";
    DOM.auditStatusIcon.textContent = "✕";
    DOM.auditStatusTitle.textContent = "Failed to Audit License Token";
    DOM.auditStatusDesc.textContent = errMsg;

    DOM.audInst.textContent = "-";
    DOM.audSerial.textContent = "-";
    DOM.audKey.textContent = "-";
    DOM.audTier.textContent = "-";
    DOM.audExpiry.textContent = "-";
    DOM.audHw.textContent = "-";
    DOM.audModules.textContent = "-";
    DOM.audSig.textContent = "-";
}

// =============================================================================
// ENGINE CONFIGURATION CONTROLS
// =============================================================================
function setupConfigControls() {
    if (DOM.cfgEngineUrl) DOM.cfgEngineUrl.value = state.engineBaseUrl;
    if (DOM.cfgMasterKey) DOM.cfgMasterKey.value = state.authorityKey;

    DOM.btnSaveConfig?.addEventListener("click", () => {
        const url = DOM.cfgEngineUrl.value.trim() || "http://localhost:8005";
        const key = DOM.cfgMasterKey.value.trim() || "DOEZ-LIC-AUTHORITY-MASTER-2026";

        state.engineBaseUrl = url;
        state.authorityKey = key;

        localStorage.setItem("doez_lic_engine_url", url);
        localStorage.setItem("doez_lic_authority_key", key);

        showToast("Authority configuration saved!", "success");
        checkEngineHealth();
    });

    DOM.btnPingEngine?.addEventListener("click", async () => {
        showToast("Testing connection to Port 8005...", "info");
        const ok = await checkEngineHealth();
        if (ok) {
            showToast("✓ Connected to License Authority on Port 8005", "success");
        } else {
            showToast("Connection failed. Check if engine is running (python run.py)", "error");
        }
    });
}

// =============================================================================
// INITIALIZATION
// =============================================================================
document.addEventListener("DOMContentLoaded", async () => {
    setupNavigation();
    renderModuleGrid();
    setupModuleControls();
    setupPresets();
    setupMintForm();
    setupAuditLab();
    setupConfigControls();

    // Check health & fetch node fingerprint
    await checkEngineHealth();
    await fetchHostFingerprint();

    // Re-check health every 15 seconds
    setInterval(checkEngineHealth, 15000);
});
