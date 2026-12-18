# DOEZ Core Banking System - Windows 1-Click Backup Script
# Creates complete snapshot of PostgreSQL database and all image/media assets

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  DOEZ CBS - Automated Database & Image Backup Trigger" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

$PythonExe = "python"
if (-not (Get-Command "python" -ErrorAction SilentlyContinue)) {
    if (Test-Path "$env:LOCALAPPDATA\Programs\Python\Python313\python.exe") {
        $PythonExe = "$env:LOCALAPPDATA\Programs\Python\Python313\python.exe"
    } elseif (Test-Path "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe") {
        $PythonExe = "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe"
    }
}

Set-Location $ScriptDir
& $PythonExe backup_manager.py --all

Write-Host "`n[+] Backup completed. Output files stored in: $ScriptDir\backups\" -ForegroundColor Green
