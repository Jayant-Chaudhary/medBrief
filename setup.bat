@echo off
rem ==============================================================================
rem Health-On (MedBrief) Minimal Setup Script for Windows (CMD)
rem
rem Does ONLY the basic steps needed for the core API + web dashboard:
rem   1. Checks Node.js (>= 20), npm, and Git.
rem   2. Copies server\.env and client\.env from templates (never overwrites).
rem   3. Installs npm dependencies for server\ and client\.
rem   4. Generates a 4096-bit RSA keypair for storage encryption if missing.
rem
rem Optional add-ons (PaddleOCR Docker, Whisper, Ollama, Flutter) are in SETUP.md.
rem ==============================================================================

setlocal enabledelayedexpansion

echo ================================================================
echo       Health-On (MedBrief) Minimal Setup (Windows CMD)
echo ================================================================
echo.

rem 1. Check prerequisites
echo [1/4] Checking prerequisites...

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not found in PATH. Install Node.js 20+ from https://nodejs.org/
    exit /b 1
)
for /f "tokens=*" %%i in ('node -v') do set NODE_VER=%%i
echo   [OK] Node.js !NODE_VER!

where npm >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] npm is not found in PATH.
    exit /b 1
)
for /f "tokens=*" %%i in ('npm -v') do set NPM_VER=%%i
echo   [OK] npm v!NPM_VER!

where git >nul 2>nul
if %errorlevel% equ 0 (
    echo   [OK] Git detected
) else (
    echo   [i] Git not found (optional after cloning)
)

rem 2. Copy env templates
echo.
echo [2/4] Creating environment files from templates...

if not exist "server\.env" (
    if exist "server\.env.example" (
        copy "server\.env.example" "server\.env" >nul
        echo   [OK] Created server\.env
    )
) else (
    echo   [i] server\.env already exists (kept)
)

if not exist "client\.env" (
    if exist "client\.env.example" (
        copy "client\.env.example" "client\.env" >nul
        echo   [OK] Created client\.env
    )
) else (
    echo   [i] client\.env already exists (kept)
)

rem 3. Install core npm packages
echo.
echo [3/4] Installing Node.js dependencies (server and client)...

cd server
call npm install --no-audit --prefer-offline
if %errorlevel% neq 0 (
    echo [ERROR] Failed to install server dependencies.
    cd ..
    exit /b 1
)
cd ..
echo   [OK] server\ dependencies installed

cd client
call npm install --no-audit --prefer-offline
if %errorlevel% neq 0 (
    echo [ERROR] Failed to install client dependencies.
    cd ..
    exit /b 1
)
cd ..
echo   [OK] client\ dependencies installed

rem 4. Generate 4096-bit RSA keypair if missing
echo.
echo [4/4] Checking storage encryption keys (RSA 4096-bit)...
findstr /R "^STORAGE_ENCRYPTION_RSA_PUBLIC_KEY=." server\.env >nul 2>&1
if %errorlevel% neq 0 (
    node server\scripts\generateEncryptionKeys.js --bits 4096 > "%TEMP%\healthon_keys.tmp" 2>&1
    echo. >> server\.env
    echo STORAGE_ENCRYPTION_KEY_ID="v1" >> server\.env
    for /f "tokens=*" %%a in ('findstr /B /C:"STORAGE_ENCRYPTION_RSA_PUBLIC_KEY=" "%TEMP%\healthon_keys.tmp"') do (
        echo %%a >> server\.env
    )
    for /f "tokens=*" %%b in ('findstr /B /C:"STORAGE_ENCRYPTION_RSA_PRIVATE_KEY=" "%TEMP%\healthon_keys.tmp"') do (
        echo %%b >> server\.env
    )
    if exist "%TEMP%\healthon_keys.tmp" del "%TEMP%\healthon_keys.tmp"
    echo   [OK] Generated 4096-bit RSA keys and saved to server\.env
) else (
    echo   [OK] Storage encryption keys already present in server\.env
)

echo.
echo ================================================================
echo                   Minimal Setup Complete!
echo ================================================================
echo.
echo Next steps:
echo   1. Create your own Supabase project and apply supabase\migrations\.
echo   2. Add your Supabase URL and keys to server\.env and client\.env.
echo   3. Start the core app:  start-all.bat
echo   4. For PaddleOCR (Docker), Whisper STT, Ollama, Community, and Mobile,
echo      see the independent guides in SETUP.md.
echo.
pause
