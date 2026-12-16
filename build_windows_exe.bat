@echo off
title Build VK Malligai Kadai Windows EXE
cd /d "%~dp0"

echo [1/3] Building Frontend (100%% Offline Bundle)...
cd frontend
call npm run build
cd ..

echo [2/3] Installing PyInstaller (if needed)...
python -m pip install pyinstaller

echo [3/3] Packaging standalone VK_Malligai_Kadai.exe...
cd backend
python -m PyInstaller --noconfirm --onedir --windowed ^
  --name "VK_Malligai_Kadai" ^
  --add-data "..\frontend\dist;frontend\dist" ^
  desktop_launcher.py

echo.
echo ============================================================
echo   BUILD COMPLETE!
echo   Your offline Windows app is in:
echo   backend\dist\VK_Malligai_Kadai\VK_Malligai_Kadai.exe
echo ============================================================
pause
