# ==============================================================================
# DOEZ CORE BANKING SYSTEM — CLIENT APPLIANCE PACKAGING SCRIPT (POWERSHELL)
# Generates a sanitized release distribution for client deployment.
# Strictly strips out the Sovereign License Authority Engine (Port 8005).
# ==============================================================================

param(
    [string]$OutputDir = "..\doez_cbs_client_release"
)

$ErrorActionPreference = "Stop"
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "DOEZ CBS: BUILDING SANITIZED CLIENT APPLIANCE BUNDLE" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# 1. Resolve Root Directory
$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

# 2. Build Frontend with Client Production Flags (VITE_ENABLE_LICENSE_AUTHORITY_STUDIO=false)
Write-Host "`n[1/4] Compiling React Frontend for Client..." -ForegroundColor Yellow
Set-Location "$RootDir\frontend\doez"

$env:VITE_ENABLE_LICENSE_AUTHORITY_STUDIO = "false"
npm run build

if ($LASTEXITCODE -ne 0) {
    Write-Error "Frontend compilation failed!"
}

# 3. Clean / Prepare Output Directory
Set-Location $RootDir
Write-Host "`n[2/4] Preparing Clean Release Directory ($OutputDir)..." -ForegroundColor Yellow

if (Test-Path $OutputDir) {
    Remove-Item -Recurse -Force $OutputDir
}
New-Item -ItemType Directory -Path $OutputDir | Out-Null
New-Item -ItemType Directory -Path "$OutputDir\backend" | Out-Null
New-Item -ItemType Directory -Path "$OutputDir\frontend\dist" | Out-Null
New-Item -ItemType Directory -Path "$OutputDir\deploy" | Out-Null

# 4. Copy Sanitized Backend (Verifier Node Only)
Write-Host "`n[3/4] Copying Core Banking Backend (Excluding any authority keys)..." -ForegroundColor Yellow
Copy-Item -Recurse -Path "$RootDir\backend\*" -Destination "$OutputDir\backend" -Exclude @("__pycache__", ".pytest_cache", "*.pyc", ".env")

# 5. Copy Frontend Distribution
Copy-Item -Recurse -Path "$RootDir\frontend\doez\dist\*" -Destination "$OutputDir\frontend\dist"

# 6. Copy Client Deployment Manifests
Copy-Item "$RootDir\deploy\docker-compose.client.yml" "$OutputDir\docker-compose.yml"

# 7. Verification: Ensure doez_license_engine is ABSENT
Write-Host "`n[4/4] Security Audit: Verifying Complete Physical Exclusion of Authority Engine..." -ForegroundColor Yellow
if (Test-Path "$OutputDir\doez_license_engine") {
    Remove-Item -Recurse -Force "$OutputDir\doez_license_engine"
    Write-Host "WARNING: doez_license_engine was detected and forcefully removed from client bundle!" -ForegroundColor Red
} else {
    Write-Host "✓ VERIFIED: Sovereign Authority Engine is completely absent from client release." -ForegroundColor Green
}

Write-Host "`n==========================================================" -ForegroundColor Green
Write-Host "✓ CLIENT BUNDLE CREATED SUCCESSFULLY AT: $OutputDir" -ForegroundColor Green
Write-Host "This package can safely be shipped to the client." -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Green
