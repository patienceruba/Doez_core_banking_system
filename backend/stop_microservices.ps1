# Stop all Doez CBS Microservices + API Gateway started by start_microservices.ps1
$BackendDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$PidFile = Join-Path $BackendDir ".microservices_pids.json"

if (Test-Path $PidFile) {
    $items = Get-Content $PidFile | ConvertFrom-Json
    foreach ($item in $items) {
        try {
            Stop-Process -Id $item.Pid -Force -ErrorAction SilentlyContinue
            Write-Host "Stopped $($item.Name) (PID $($item.Pid), port $($item.Port))"
        } catch {}
    }
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
} else {
    Write-Host "No .microservices_pids.json found."
}
