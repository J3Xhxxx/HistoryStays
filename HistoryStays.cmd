@echo off
setlocal
cd /d "%~dp0"
echo HistoryStays - Harness Web, using your local DSH home.
if not exist "dist\client.js" call npm run build
if errorlevel 1 goto failed
node scripts\dsh.mjs web --open
if errorlevel 1 goto failed
exit /b 0
:failed
echo Check the message above. To try the isolated example, use HistoryStays Demo.cmd.
pause
exit /b 1
