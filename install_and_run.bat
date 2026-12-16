@echo off
title VK Malligai Kadai - Setup & Launch
cd /d "%~dp0"

echo ============================================
echo   VK Malligai Kadai - Department Store App
echo ============================================
echo.

if not exist "backend\venv\Scripts\python.exe" (
    echo [1/2] First-time setup: Installing dependencies...
    python -m venv backend\venv
    backend\venv\Scripts\pip.exe install -r backend\requirements.txt
)

echo [2/2] Starting VK Malligai Kadai Server...
start "VK Malligai Server" /min cmd /c "cd /d %~dp0backend && venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8000"
timeout /t 2 /nobreak >nul

:: Launch in clean standalone Desktop App window (Edge or Chrome)
where msedge >nul 2>&1
if %errorlevel%==0 (
    start "" msedge --app=http://localhost:8000
) else (
    start http://localhost:8000
)
echo Application launched!
