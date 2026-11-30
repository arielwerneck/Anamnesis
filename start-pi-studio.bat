@echo off
setlocal
cd /d "%~dp0"

if exist "desktop-app\Pi Studio.exe" (
  start "" "desktop-app\Pi Studio.exe"
  exit /b 0
)

echo Compilando aplicativo desktop Pi Studio.exe...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "desktop\build-desktop.ps1"
if errorlevel 1 (
  echo Falha ao compilar o aplicativo desktop.
  pause
  exit /b 1
)

start "" "desktop-app\Pi Studio.exe"
endlocal
