@echo off
chcp 65001 >nul
title AURA - Liberar Acesso do Celular no Firewall

net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Solicitando permissao de Administrador para liberar as portas 3443 e 3001 no Firewall...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

echo.
echo ========================================================
echo   AURA - Configurando Firewall do Windows para Celular
echo ========================================================
echo.

netsh advfirewall firewall delete rule name="AURA HTTPS Celular (3443)" >nul 2>&1
netsh advfirewall firewall delete rule name="AURA HTTP Celular (3001)" >nul 2>&1

netsh advfirewall firewall add rule name="AURA HTTPS Celular (3443)" dir=in action=allow protocol=TCP localport=3443 profile=any
netsh advfirewall firewall add rule name="AURA HTTP Celular (3001)" dir=in action=allow protocol=TCP localport=3001 profile=any

echo.
echo [OK] Portas 3443 (HTTPS) e 3001 (HTTP) liberadas com sucesso para rede local!
echo Agora reabra o AURA.bat (se necessario) e escaneie o QR Code no celular.
echo.
pause
