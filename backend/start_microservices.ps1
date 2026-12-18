# Start all Doez CBS Microservices + API Gateway on Windows
$ErrorActionPreference = "Stop"
$BackendDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$LogsDir = Join-Path $BackendDir "logs\microservices"
New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null

$services = @(
    @{ Name = "identity";  Module = "services.identity_service:app";  Port = 8001; Role = "identity" },
    @{ Name = "accounts";  Module = "services.accounts_service:app";  Port = 8002; Role = "accounts" },
    @{ Name = "ledger";    Module = "services.ledger_service:app";    Port = 8003; Role = "ledger" },
    @{ Name = "loans";     Module = "services.loans_service:app";     Port = 8004; Role = "loans" },
    @{ Name = "assets";    Module = "services.assets_service:app";    Port = 8006; Role = "assets" },
    @{ Name = "payments";  Module = "services.payments_service:app";  Port = 8007; Role = "payments" },
    @{ Name = "reporting"; Module = "services.reporting_service:app"; Port = 8009; Role = "reporting" },
    @{ Name = "gateway";   Module = "gateway:app";                    Port = 8000; Role = "gateway" }
)

$pids = @()
foreach ($svc in $services) {
    $outLog = Join-Path $LogsDir "$($svc.Name).out.log"
    $errLog = Join-Path $LogsDir "$($svc.Name).err.log"
    $cmd = "set SERVICE_ROLE=$($svc.Role)&& python -m uvicorn $($svc.Module) --host 0.0.0.0 --port $($svc.Port)"
    $proc = Start-Process -FilePath "cmd.exe" -ArgumentList "/c", $cmd -WorkingDirectory $BackendDir -RedirectStandardOutput $outLog -RedirectStandardError $errLog -WindowStyle Hidden -PassThru
    $pids += @{ Name = $svc.Name; Port = $svc.Port; Pid = $proc.Id }
    Write-Host "Started $($svc.Name) on port $($svc.Port) (PID $($proc.Id))"
}

$pids | ConvertTo-Json | Set-Content (Join-Path $BackendDir ".microservices_pids.json")
Write-Host "All 7 microservices and API Gateway (port 8000) launched."
