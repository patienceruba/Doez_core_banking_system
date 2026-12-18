@echo off
setlocal

echo [Doez CBS] Stopping all services on ports 8000-8009...
for %%P in (8000 8001 8002 8003 8004 8005 8006 8007 8008 8009) do (
    for /f "tokens=5" %%A in ('netstat -ano ^| findstr /R ":%%P .*LISTENING"') do (
        echo Stopping PID %%A on port %%P...
        taskkill /F /PID %%A >nul 2>&1
    )
)
echo [Doez CBS] Done.
endlocal
