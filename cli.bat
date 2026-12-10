@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
    echo [ERROR] Virtual environment not found in .venv
    exit /b 1
)
".venv\Scripts\python.exe" cli.py %*
