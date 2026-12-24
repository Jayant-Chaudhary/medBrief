<#
.SYNOPSIS
    Health-On (MedBrief) Local Launcher for Windows PowerShell.
.DESCRIPTION
    Single-Node architecture: the Community Identity (4101), Safety (4102), and
    background sweeper run automatically inside the main Node.js API process
    when configured in server\.env. Defaults to COMMUNITY_LLM_BYPASS=true in dev.
.EXAMPLE
    .\start-all.ps1
    .\start-all.ps1 -CoreOnly
    .\start-all.ps1 -WithOcr
    .\start-all.ps1 -Ollama
    .\start-all.ps1 -Status
    .\start-all.ps1 -Stop
#>

[CmdletBinding()]
param (
    [switch]$CoreOnly,
    [switch]$WithOcr,
    [switch]$Ollama,
    [switch]$Gemini,
    [switch]$Status,
    [switch]$Stop
)

$rootDir = $PSScriptRoot
Set-Location $rootDir

$ports = @{
    "Public Node API"               = 4000
    "React Client"                  = 5173
    "PaddleOCR"                     = 8000
    "Whisper STT"                   = 8001
    "Community Identity (in-proc)"  = 4101
    "Community Safety (in-proc)"    = 4102
}

function Test-PortListening ($port) {
    return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

function Stop-Services {
    Write-Host "`nStopping Health-On services on known ports..." -ForegroundColor Yellow
    foreach ($port in @(4000, 5173, 8001)) {
        $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
        if ($conns) {
            foreach ($p in ($conns | Select-Object -ExpandProperty OwningProcess -Unique)) {
                Write-Host "  Stopping port $port (PID $p)..." -ForegroundColor Cyan
                Stop-Process -Id $p -Force -ErrorAction SilentlyContinue
            }
        }
    }
    Write-Host "Done.`n" -ForegroundColor Green
}

function Show-Status {
    Write-Host "`n=== Health-On Service Status ===" -ForegroundColor Cyan
    Write-Host ("{0,-32} {1,-8} {2,-10}" -f "SERVICE", "PORT", "STATE")
    Write-Host ("{0,-32} {1,-8} {2,-10}" -f "-------", "----", "-----")
    foreach ($entry in $ports.GetEnumerator() | Sort-Object Value) {
        $isListening = Test-PortListening $entry.Value
        $state = if ($isListening) { "RUNNING" } else { "STOPPED" }
        $color = if ($isListening) { "Green" } else { "DarkGray" }
        Write-Host ("{0,-32} {1,-8} {2,-10}" -f $entry.Key, $entry.Value, $state) -ForegroundColor $color
    }
    Write-Host ""
}

if ($Stop) { Stop-Services; exit 0 }
if ($Status) { Show-Status; exit 0 }

if (-not (Test-Path (Join-Path $rootDir "server\.env"))) {
    Write-Host "[!] server\.env not found. Running setup.ps1 first..." -ForegroundColor Yellow
    & (Join-Path $rootDir "setup.ps1")
}

# Community moderation mode for the single-Node API process
$communityEnv = '$env:NODE_ENV="development"; $env:COMMUNITY_LLM_BYPASS="true"'
if ($Ollama) {
    $communityEnv = '$env:NODE_ENV="development"; $env:COMMUNITY_LLM_BYPASS="false"; $env:COMMUNITY_LLM_PROVIDER="ollama"'
} elseif ($Gemini) {
    $communityEnv = '$env:NODE_ENV="development"; $env:COMMUNITY_LLM_BYPASS="false"; $env:COMMUNITY_LLM_PROVIDER="gemini"'
}

# 1. Start single-Node Backend API (includes in-process Community services)
if (Test-PortListening 4000) {
    Write-Host "  [OK] Backend API already running on port 4000" -ForegroundColor Green
} else {
    Write-Host "  --> Starting Backend API on http://localhost:4000 ..." -ForegroundColor Cyan
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$rootDir\server'; $communityEnv; npm run dev"
}

# 2. Start React Doctor Dashboard
if (Test-PortListening 5173) {
    Write-Host "  [OK] React Client already running on port 5173" -ForegroundColor Green
} else {
    Write-Host "  --> Starting React Doctor Dashboard on http://localhost:5173 ..." -ForegroundColor Cyan
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$rootDir\client'; npm run dev"
}

# 3. Optional PaddleOCR (Docker preferred)
if ($WithOcr -and -not (Test-PortListening 8000)) {
    if (Get-Command docker -ErrorAction SilentlyContinue) {
        Write-Host "  --> Starting PaddleOCR via Docker Compose..." -ForegroundColor Cyan
        & docker compose -f (Join-Path $rootDir "PaddleOCRFastAPI\docker-compose.yml") up -d
    } else {
        Write-Host "  [i] Docker not found. See SETUP.md for PaddleOCR instructions." -ForegroundColor DarkGray
    }
}

# 4. Optional local Whisper STT
if (-not $CoreOnly -and -not (Test-PortListening 8001)) {
    $whisperExe = Join-Path $rootDir "whisper-service\venv\Scripts\python.exe"
    if (Test-Path $whisperExe) {
        Write-Host "  --> Starting Whisper STT on http://127.0.0.1:8001 ..." -ForegroundColor Cyan
        Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$rootDir\whisper-service'; .\venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8001"
    }
}

Start-Sleep -Seconds 2
Show-Status
