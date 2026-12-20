@echo off
title CDR IPDR Analyzer
cd /d "%~dp0"
if exist "..\.venv\Scripts\python.exe" (
  "..\.venv\Scripts\python.exe" run-local\serve.py
  goto end
)
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 run-local\serve.py
  goto end
)
where python >nul 2>nul
if %errorlevel%==0 (
  python run-local\serve.py
  goto end
)
echo Python 3 was not found. Install it from https://www.python.org and run this file again.
:end
pause
