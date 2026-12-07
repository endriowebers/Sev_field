@echo off
chcp 65001 >nul
echo ============================================================================
echo   SEVFIELD v1.2.0 - COMPILAÇÃO E INSTALAÇÃO NATIVA ANDROID (RELEASE APK)
echo   Inclui: Motor de Severidade Foliar HSV + Escala ArUco (cm²/mm²)
echo ============================================================================
echo.

cd /d "%~dp0android"

echo [1/3] Compilando APK Release Nativo (Hermes Bytecode + VisionCamera)...
call gradlew.bat assembleRelease --no-daemon

if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERRO] Falha na compilação do Gradle. Verifique a mensagem acima.
    pause
    exit /b %ERRORLEVEL%
)

echo.
echo [2/3] Copiando APK para a pasta raiz (SevField-v1.2.0.apk)...
copy /Y "app\build\outputs\apk\release\app-release.apk" "..\..\SevField-v1.2.0.apk"
copy /Y "app\build\outputs\apk\release\app-release.apk" "..\SevField-v1.2.0.apk"

echo.
echo [3/3] Verificando dispositivo Android conectado via USB (ADB)...
echo (IMPORTANTE: Mantenha a tela do tablet/celular DESBLOQUEADA agora!)
adb install -r "app\build\outputs\apk\release\app-release.apk"

echo.
echo ============================================================================
echo   CONCLUÍDO! O APK também está salvo em: SevField-v1.2.0.apk
echo ============================================================================
pause

