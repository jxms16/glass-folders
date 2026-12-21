@echo off
cd /d "%~dp0"
if not exist node_modules call npm install --no-audit --no-fund
set /a tries=0
:run
set /a tries+=1
call npm start
if not "%errorlevel%"=="0" if %tries% LSS 8 goto run
