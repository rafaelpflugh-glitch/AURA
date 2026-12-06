@echo off
chcp 65001 >nul
title AURA - Assistente Executivo & Copiloto
cd /d "C:\Users\rafae\.gemini\antigravity\scratch\aura-assistant"

echo.
echo ========================================================
echo   AURA - Assistente Executivo e Copiloto de Reunioes
echo ========================================================
echo.

if not exist "certs\cert.pem" (
  echo [1/3] Gerando certificado HTTPS local para acesso no celular...
  call npm run gen-cert
  echo.
)

if not exist "dist\server\index.js" (
  echo [2/3] Compilando AURA pela primeira vez...
  call npm run build
  if errorlevel 1 (
    echo.
    echo [ERRO] Falha ao compilar a AURA.
    pause
    exit /b 1
  )
) else if not exist "dist\client\index.html" (
  echo [2/3] Compilando interface da AURA...
  call npm run build
  if errorlevel 1 (
    echo.
    echo [ERRO] Falha ao compilar a interface.
    pause
    exit /b 1
  )
)

echo [3/3] Iniciando servidor seguro...
echo Mantenha esta janela aberta enquanto usar a AURA no PC ou celular.
echo Para encerrar, feche esta janela ou pressione Ctrl+C.
echo.

start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3001"
node dist\server\index.js

if errorlevel 1 (
  echo.
  echo [AVISO] A AURA foi encerrada com erro.
  pause
)
