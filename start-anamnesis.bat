@echo off
setlocal
cd /d "%~dp0"

if exist "desktop-app\Anamnesis.exe" (
  start "" "desktop-app\Anamnesis.exe"
  exit /b 0
)

echo Compilando aplicativo desktop Anamnesis.exe...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "desktop\build-desktop.ps1"
if errorlevel 1 (
  echo Falha ao compilar o aplicativo desktop.
  pause
  exit /b 1
)

start "" "desktop-app\Anamnesis.exe"
endlocal
