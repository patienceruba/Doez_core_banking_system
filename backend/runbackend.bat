@echo off
setlocal

REM ================== CONFIG ==================
set "BACKEND_DIR=%~dp0"
set "HOST_IP=0.0.0.0"
set "PORT=8000"
REM ============================================

REM --- Move to backend dir ---
cd /d "%BACKEND_DIR%"

REM --- Sanity: pipenv available? ---
where pipenv >nul 2>&1
if errorlevel 1 (
    echo [ERROR] pipenv not found on PATH
    pause
    exit /b 1
)

REM --- Sanity: main.py exists? ---
if not exist "main.py" (
    echo [ERROR] main.py not found in %CD%
    pause
    exit /b 1
)

echo.
echo Starting uvicorn on %HOST_IP%:%PORT%  (Ctrl+C to stop)
echo Working dir: %CD%
echo.

pipenv run uvicorn main:app --reload --reload-dir app --reload-include "*.py" --host %HOST_IP% --port %PORT% --no-access-log --log-level info

REM --- Keep window open if it crashes ---
if errorlevel 1 (
    echo.
    echo [uvicorn exited with error code %errorlevel%]
    pause
)

endlocal