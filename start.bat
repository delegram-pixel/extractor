@echo off
title YouTube Comment Username Extractor
cd /d "%~dp0"

echo ===================================================
echo   Starting YouTube Comment Username Extractor
echo ===================================================

if not exist ".venv\Scripts\python.exe" (
    echo [ERROR] Virtual environment not found.
    echo Please install dependencies first.
    pause
    exit /b 1
)

echo [*] Launching Web Application at http://127.0.0.1:8000 ...
start "" http://127.0.0.1:8000
".venv\Scripts\python.exe" server.py
pause
