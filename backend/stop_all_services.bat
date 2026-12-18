@echo off
setlocal
echo [Doez CBS] Stopping all Doez CBS services on ports 8000-8009...

powershell -NoProfile -Command "8000..8009 | ForEach-Object { $p = (Get-NetTCPConnection -LocalPort $_ -State Listen -ErrorAction SilentlyContinue).OwningProcess; if ($p) { $p | Sort-Object -Unique | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue; Write-Host ('Stopped PID ' + $_) } } }"

echo [Doez CBS] All backend services stopped.
endlocal
