@echo off
title NikoSubs
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  start "" "%~dp0index.html"
  exit /b
)
rem janela de app com barra integrada (Electron, na pasta janela)
if exist "%~dp0janela\node_modules\electron\dist\electron.exe" (
  start "" "%~dp0janela\node_modules\electron\dist\electron.exe" "%~dp0janela"
  exit /b
)
rem liga o servidor local, se ainda nao estiver rodando
powershell -NoProfile -Command "if (-not (Get-NetTCPConnection -LocalPort 5317 -State Listen -ErrorAction SilentlyContinue)) { Start-Process node -ArgumentList 'servidor.js' -WorkingDirectory '%~dp0' -WindowStyle Hidden; Start-Sleep -Milliseconds 800 }"

rem abre numa janela propria (sem abas nem barra de endereco)
set "APP=http://localhost:5317"
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if exist "%CHROME%" (
  start "" "%CHROME%" --app=%APP% --window-size=1500,920
) else (
  start "" %APP%
)
