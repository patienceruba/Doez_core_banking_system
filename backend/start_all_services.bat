@echo off
setlocal enabledelayedexpansion
set "PYTHONUTF8=1"
set "PYTHONIOENCODING=utf-8"

REM ============================================================================
REM Doez CBS - Start All Microservices, External Services and API Gateway (Windows)
REM Usage:
REM   start_all_services.bat
REM   start_all_services.bat --with-frontend
REM ============================================================================

set "SCRIPT_DIR=%~dp0"
if "%SCRIPT_DIR:~-1%"=="\" set "SCRIPT_DIR=%SCRIPT_DIR:~0,-1%"
if exist "%SCRIPT_DIR%\services\identity_service.py" (
    set "BACKEND_DIR=%SCRIPT_DIR%"
    for %%I in ("%SCRIPT_DIR%\..") do set "ROOT_DIR=%%~fI"
) else (
    set "ROOT_DIR=%SCRIPT_DIR%"
    set "BACKEND_DIR=%ROOT_DIR%\backend"
)
set "LOGS_DIR=%BACKEND_DIR%\logs\microservices"

if not exist "%LOGS_DIR%" mkdir "%LOGS_DIR%"

echo [Doez CBS] Cleaning up any existing service processes on ports 8000-8009...
powershell -NoProfile -Command "8000..8009 | ForEach-Object { $p = (Get-NetTCPConnection -LocalPort $_ -State Listen -ErrorAction SilentlyContinue).OwningProcess; if ($p) { $p | Sort-Object -Unique | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue } } }" >nul 2>&1

echo [Doez CBS] Starting all microservices from %ROOT_DIR% ...

REM Core CBS Domain Microservices
start "doez-identity (8001)" /MIN cmd /c "cd /d "%BACKEND_DIR%" && set SERVICE_ROLE=identity&& python -m uvicorn services.identity_service:app --host 0.0.0.0 --port 8001  --reload > "%LOGS_DIR%\identity.out.log" 2> "%LOGS_DIR%\identity.err.log""
start "doez-accounts (8002)" /MIN cmd /c "cd /d "%BACKEND_DIR%" && set SERVICE_ROLE=accounts&& python -m uvicorn services.accounts_service:app --host 0.0.0.0 --port 8002 --reload > "%LOGS_DIR%\accounts.out.log" 2> "%LOGS_DIR%\accounts.err.log""
start "doez-ledger (8003)" /MIN cmd /c "cd /d "%BACKEND_DIR%" && set SERVICE_ROLE=ledger&& python -m uvicorn services.ledger_service:app --host 0.0.0.0 --port 8003 --reload > "%LOGS_DIR%\ledger.out.log" 2> "%LOGS_DIR%\ledger.err.log""
start "doez-loans (8004)" /MIN cmd /c "cd /d "%BACKEND_DIR%" && set SERVICE_ROLE=loans&& python -m uvicorn services.loans_service:app --host 0.0.0.0 --port 8004 --reload > "%LOGS_DIR%\loans.out.log" 2> "%LOGS_DIR%\loans.err.log""
start "doez-assets (8006)" /MIN cmd /c "cd /d "%BACKEND_DIR%" && set SERVICE_ROLE=assets&& python -m uvicorn services.assets_service:app --host 0.0.0.0 --port 8006 --reload > "%LOGS_DIR%\assets.out.log" 2> "%LOGS_DIR%\assets.err.log""
start "doez-payments (8007)" /MIN cmd /c "cd /d "%BACKEND_DIR%" && set SERVICE_ROLE=payments&& python -m uvicorn services.payments_service:app --host 0.0.0.0 --port 8007 --reload > "%LOGS_DIR%\payments.out.log" 2> "%LOGS_DIR%\payments.err.log""
start "doez-reporting (8009)" /MIN cmd /c "cd /d "%BACKEND_DIR%" && set SERVICE_ROLE=reporting&& python -m uvicorn services.reporting_service:app --host 0.0.0.0 --port 8009 --reload > "%LOGS_DIR%\reporting.out.log" 2> "%LOGS_DIR%\reporting.err.log""

REM External Companion Services
if exist "%ROOT_DIR%\doez_license_engine\main.py" (
    start "doez-license (8005)" /MIN cmd /c "cd /d "%ROOT_DIR%\doez_license_engine" && python -m uvicorn main:app --host 0.0.0.0 --port 8005 --reload> "%LOGS_DIR%\license.out.log" 2> "%LOGS_DIR%\license.err.log""
)
if exist "%ROOT_DIR%\momo_service\main.py" (
    start "doez-momo (8008)" /MIN cmd /c "cd /d "%ROOT_DIR%" && python -m uvicorn momo_service.main:app --host 0.0.0.0 --port 8008 > "%LOGS_DIR%\momo.out.log" 2> "%LOGS_DIR%\momo.err.log""
)

REM Wait briefly so upstream services begin binding before API Gateway routes traffic
powershell -NoProfile -Command "Start-Sleep -Seconds 2" >nul 2>&1

REM API Gateway (Port 8000)
start "doez-gateway (8000)" /MIN cmd /c "cd /d "%BACKEND_DIR%" && set SERVICE_ROLE=gateway&& python -m uvicorn gateway:app --host 0.0.0.0 --port 8000 --reload > "%LOGS_DIR%\gateway.out.log" 2> "%LOGS_DIR%\gateway.err.log""

if /I "%~1"=="--with-frontend" (
    if exist "%ROOT_DIR%\frontend\doez\package.json" (
        start "doez-frontend (5173)" /MIN cmd /c "cd /d "%ROOT_DIR%\frontend\doez" && npm run dev"
        echo [Doez CBS] Frontend dev server starting on http://127.0.0.1:5173
    )
)

echo [Doez CBS] Waiting for all 7 core microservices and API Gateway to become healthy...
powershell -NoProfile -Command "for ($i=0; $i -lt 30; $i++) { try { $r = Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/v1/health' -TimeoutSec 2; if ($r.status -eq 'healthy') { Write-Host ('[Doez CBS] READY - ' + $r.services_healthy + ' services healthy.'); exit 0 } } catch {}; Start-Sleep -Seconds 1 }; Write-Host '[Doez CBS] Warning: Some services are still starting; check logs if needed.'"

echo.
echo [Doez CBS] All services launched:
echo   - API Gateway : http://127.0.0.1:8000/api/v1/health
echo   - Identity    : http://127.0.0.1:8001/health
echo   - Accounts    : http://127.0.0.1:8002/health
echo   - Ledger      : http://127.0.0.1:8003/health
echo   - Loans       : http://127.0.0.1:8004/health
echo   - License     : http://127.0.0.1:8005/health
echo   - Assets      : http://127.0.0.1:8006/health
echo   - Payments    : http://127.0.0.1:8007/health
echo   - MoMo        : http://127.0.0.1:8008/health
echo   - Reporting   : http://127.0.0.1:8009/health
echo.
echo Logs: %LOGS_DIR%
echo To stop all services, run: stop_all_services.bat
endlocal
