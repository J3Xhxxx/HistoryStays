@echo off
setlocal
cd /d "%~dp0"
echo HistoryStays - isolated demo. No model calls.
if not exist "dist\tests\dshDemo.js" call npm run build
if errorlevel 1 goto failed
node scripts\dsh.mjs demo --open
if errorlevel 1 goto failed
exit /b 0
:failed
echo Run npm ci and npm run dsh:setup in the project folder, then retry.
pause
exit /b 1
