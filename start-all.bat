@echo off
rem ==============================================================================
rem Health-On (MedBrief) Local Launcher for Windows (CMD)
rem
rem Single-Node architecture: Community Identity (4101), Safety (4102), and
rem the background sweeper run automatically inside the main Node.js API process.
rem Local dev defaults to COMMUNITY_LLM_BYPASS=true.
rem ==============================================================================

setlocal enabledelayedexpansion
set ROOT_DIR=%~dp0
cd /d "%ROOT_DIR%"

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not found in PATH. Run setup.bat first.
    pause
    exit /b 1
)

if not exist "server\.env" (
    echo [WARNING] server\.env not found. Running setup.bat first...
    call setup.bat
)

echo Starting Health-On (MedBrief) services...
echo.

echo   [1/2] Starting single-Node API on http://localhost:4000 (COMMUNITY_LLM_BYPASS=true)...
start "HealthOn-Backend (Port 4000)" cmd /k "cd /d %ROOT_DIR%server && set NODE_ENV=development && set COMMUNITY_LLM_BYPASS=true && npm run dev"

echo   [2/2] Starting React Doctor Dashboard on http://localhost:5173 ...
start "HealthOn-Client (Port 5173)" cmd /k "cd /d %ROOT_DIR%client && npm run dev"

if exist "whisper-service\venv\Scripts\python.exe" (
    echo   [opt] Starting Whisper STT on http://127.0.0.1:8001 ...
    start "HealthOn-Whisper (Port 8001)" cmd /k "cd /d %ROOT_DIR%whisper-service && venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8001"
)

echo.
echo Services launched!
echo   - Clinician Dashboard: http://localhost:5173
echo   - Backend API:         http://localhost:4000/health
echo   - Optional PaddleOCR:  docker compose -f PaddleOCRFastAPI\docker-compose.yml up -d
echo.
pause
