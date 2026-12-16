@echo off
title VK Malligai Kadai - Local Store Server
echo Starting VK Malligai Kadai (Backend + Frontend)...
start "VK Backend" cmd /k "cd /d %~dp0backend && uvicorn app.main:app --host 0.0.0.0 --port 8000"
timeout /t 2 /nobreak >nul
start "VK Frontend" cmd /k "cd /d %~dp0frontend && npm run dev -- --host"
timeout /t 3 /nobreak >nul
start http://localhost:5173
echo VK Malligai Kadai is running!
