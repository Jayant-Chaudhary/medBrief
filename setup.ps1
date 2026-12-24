<#
.SYNOPSIS
    Health-On (MedBrief) Minimal Setup Script for Windows PowerShell.
.DESCRIPTION
    Performs only the basic steps needed to run the core backend API and web dashboard:
    checks Node.js/npm/Git, creates .env files from templates, installs npm packages
    for server/ and client/, and generates a 4096-bit RSA keypair if missing.
    Optional services (PaddleOCR Docker, Whisper, Ollama, Flutter) are in SETUP.md.
#>

$ErrorActionPreference = "Stop"
$rootDir = $PSScriptRoot
Set-Location $rootDir

Write-Host ""
Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "       Health-On (MedBrief) Minimal Setup (Windows PS)          " -ForegroundColor Cyan
Write-Host "================================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Check prerequisites
Write-Host "[1/4] Checking prerequisites..." -ForegroundColor Yellow

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    Write-Host "[ERROR] Node.js is not installed. Install Node.js 20+ (recommended v24): https://nodejs.org/" -ForegroundColor Red
    exit 1
}
$nodeVer = (& node -v).TrimStart('v')
$nodeMajor = [int]($nodeVer.Split('.')[0])
if ($nodeMajor -lt 20) {
    Write-Host "[ERROR] Node.js v$nodeVer detected. Version >= 20 is required." -ForegroundColor Red
    exit 1
}
Write-Host "  [OK] Node.js v$nodeVer" -ForegroundColor Green

$npmCmd = Get-Command npm -ErrorAction SilentlyContinue
if (-not $npmCmd) {
    Write-Host "[ERROR] npm is not installed." -ForegroundColor Red
    exit 1
}
Write-Host "  [OK] npm v$(& npm -v)" -ForegroundColor Green

if (Get-Command git -ErrorAction SilentlyContinue) {
    Write-Host "  [OK] Git detected" -ForegroundColor Green
} else {
    Write-Host "  [i] Git not found (optional after cloning)" -ForegroundColor DarkGray
}

# 2. Copy env templates
Write-Host "`n[2/4] Creating environment files from templates..." -ForegroundColor Yellow

$serverEnv = Join-Path $rootDir "server\.env"
$serverExample = Join-Path $rootDir "server\.env.example"
if (-not (Test-Path $serverEnv) -and (Test-Path $serverExample)) {
    Copy-Item $serverExample $serverEnv
    Write-Host "  [OK] Created server\.env" -ForegroundColor Green
} else {
    Write-Host "  [i] server\.env already exists (kept)" -ForegroundColor DarkGray
}

$clientEnv = Join-Path $rootDir "client\.env"
$clientExample = Join-Path $rootDir "client\.env.example"
if (-not (Test-Path $clientEnv) -and (Test-Path $clientExample)) {
    Copy-Item $clientExample $clientEnv
    Write-Host "  [OK] Created client\.env" -ForegroundColor Green
} else {
    Write-Host "  [i] client\.env already exists (kept)" -ForegroundColor DarkGray
}

# 3. Install core npm dependencies
Write-Host "`n[3/4] Installing Node.js dependencies (server & client)..." -ForegroundColor Yellow

Push-Location (Join-Path $rootDir "server")
try {
    & npm install --no-audit --prefer-offline
    Write-Host "  [OK] server/ dependencies installed" -ForegroundColor Green
} finally {
    Pop-Location
}

Push-Location (Join-Path $rootDir "client")
try {
    & npm install --no-audit --prefer-offline
    Write-Host "  [OK] client/ dependencies installed" -ForegroundColor Green
} finally {
    Pop-Location
}

# 4. Generate 4096-bit RSA keypair if missing
Write-Host "`n[4/4] Checking storage encryption keys (RSA 4096-bit)..." -ForegroundColor Yellow
$serverEnvContent = Get-Content $serverEnv -Raw
if ($serverEnvContent -match '(?m)^STORAGE_ENCRYPTION_RSA_PUBLIC_KEY="?[^"\s]') {
    Write-Host "  [OK] Storage encryption keys already present in server\.env" -ForegroundColor Green
} else {
    $keyGenScript = Join-Path $rootDir "server\scripts\generateEncryptionKeys.js"
    $keyOutput = (& node $keyGenScript --bits 4096 2>&1) | Out-String
    $pubKeyMatch = [regex]::Match($keyOutput, 'STORAGE_ENCRYPTION_RSA_PUBLIC_KEY="([^"]+)"')
    $privKeyMatch = [regex]::Match($keyOutput, 'STORAGE_ENCRYPTION_RSA_PRIVATE_KEY="([^"]+)"')

    if ($pubKeyMatch.Success -and $privKeyMatch.Success) {
        $cleaned = $serverEnvContent -replace '(?m)^STORAGE_ENCRYPTION_(KEY_ID|RSA_PUBLIC_KEY|RSA_PRIVATE_KEY)=.*\r?\n?', ''
        Set-Content -Path $serverEnv -Value $cleaned -NoNewline
        Add-Content -Path $serverEnv -Value "`nSTORAGE_ENCRYPTION_KEY_ID=`"v1`""
        Add-Content -Path $serverEnv -Value "STORAGE_ENCRYPTION_RSA_PUBLIC_KEY=`"$($pubKeyMatch.Groups[1].Value)`""
        Add-Content -Path $serverEnv -Value "STORAGE_ENCRYPTION_RSA_PRIVATE_KEY=`"$($privKeyMatch.Groups[1].Value)`""
        Write-Host "  [OK] Generated 4096-bit RSA keys and saved to server\.env" -ForegroundColor Green
    } else {
        Write-Host "  [WARN] Could not auto-generate keys. Run: cd server; npm run generate-keys" -ForegroundColor Yellow
    }
}

Write-Host ""
Write-Host "================================================================" -ForegroundColor Green
Write-Host "                  Minimal Setup Complete!                       " -ForegroundColor Green
Write-Host "================================================================" -ForegroundColor Green
Write-Host ""
Write-Host "Next steps:"
Write-Host "  1. Create your own Supabase project and apply supabase\migrations\."
Write-Host "  2. Add your Supabase URL and keys to server\.env and client\.env."
Write-Host "  3. Start the core app:  .\start-all.ps1 -CoreOnly"
Write-Host "  4. For PaddleOCR (Docker), Whisper STT, Ollama, Community, and Mobile,"
Write-Host "     see the independent guides in SETUP.md."
Write-Host ""
