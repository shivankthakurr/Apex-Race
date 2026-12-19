@echo off
cd /d "%~dp0"
if not exist "node_modules\vite" (
  call npm ci
  if errorlevel 1 goto fail
)
call npm run dev -- --open
if not errorlevel 1 exit /b
:fail
pause
