@echo off
set "ROOT=%~dp0"
set "APPDIR="
for /d %%D in ("%ROOT%APP*") do set "APPDIR=%%~fD"
if not defined APPDIR (
  echo APP folder not found.
  pause
  exit /b
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Get-ChildItem -LiteralPath '%ROOT%.' -Recurse | Unblock-File" >nul 2>&1
start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File "%APPDIR%\agenda_print.ps1"
