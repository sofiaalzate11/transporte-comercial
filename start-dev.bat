@echo off
setlocal
echo ========================================================
echo   Iniciando Transporte Colombia (Backend + Mobile)
echo ========================================================

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-dev.ps1"
endlocal
