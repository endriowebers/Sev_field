@echo off
chcp 65001 > nul
title SevField Desktop — Estação de Pós-Processamento Foliar
color 0A

echo ===============================================================================
echo            SEVFIELD DESKTOP — ESTACAO DE POS-PROCESSAMENTO FOLIAR
echo ===============================================================================
echo.
echo Iniciando servidor local e interface grafica...
echo.

cd /d "%~dp0"

:: Inicia Streamlit em background na porta dedicada 8520
start /b "" python -m streamlit run sevfield-processor/desktop_app.py --server.headless=true --server.port=8520 --theme.base="dark" --theme.primaryColor="#10B981" --theme.backgroundColor="#0B0F19" --theme.secondaryBackgroundColor="#161E2E"

:: Aguarda 2 segundos para o servidor subir
timeout /t 2 /nobreak > nul

:: Abre no Edge em modo Aplicativo de Desktop nativo (sem barra de URL)
if exist "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" (
    start "" "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --app=http://localhost:8520 --window-size=1360,900
) else (
    start http://localhost:8520
)

echo.
echo Aplicativo Desktop iniciado com sucesso!
echo Para encerrar, basta fechar esta janela.
echo ===============================================================================
echo.
pause
