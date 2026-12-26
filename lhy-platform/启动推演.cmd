@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "LHY_ROOT=%~dp0."
cd /d "%LHY_ROOT%" || goto failed
if not exist "server\main.ts" goto failed
where node.exe >nul 2>nul || goto failed
if not defined LHY_PORT set "LHY_PORT=4180"
node.exe "server\main.ts" --open --fresh
if errorlevel 1 goto failed
exit /b 0
:failed
echo Unable to start LHY. Check the project folder and Node.js 22.18+.
pause
exit /b 1
