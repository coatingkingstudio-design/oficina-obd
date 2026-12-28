@echo off
rem Diagnostico da central pelo computador (Windows). Uso:
rem   diagnostico.bat                 central ligada por cabo USB
rem   diagnostico.bat 192.168.0.50    central na mesma rede Wi-Fi (ADB sem fio)
rem Somente leitura: copia um script temporario, roda, salva o relatorio e apaga o temporario.
setlocal
cd /d "%~dp0"
where adb >nul 2>nul
if errorlevel 1 (
  echo Falta o adb. Baixe o "Android SDK Platform-Tools", extraia e rode este arquivo de dentro da pasta, ou ponha o adb no PATH.
  pause & exit /b 1
)
if not "%~1"=="" adb connect %~1:5555
set N=0
for /f "skip=1 tokens=2" %%s in ('adb devices') do if "%%s"=="device" set /a N+=1
if not "%N%"=="1" (
  adb devices
  echo Preciso de exatamente 1 aparelho autorizado ^(achei %N%^). Aceite o aviso de depuracao na tela da central e deixe so ela conectada.
  pause & exit /b 1
)
for /f %%t in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmm"') do set CARIMBO=%%t
set SAIDA=relatorio-central-%CARIMBO%.txt
set TMPF=/data/local/tmp/coleta-central.sh
adb push coleta.sh %TMPF% >nul
adb shell sh %TMPF% > "%SAIDA%"
adb shell rm -f %TMPF%
echo Pronto: %cd%\%SAIDA%
pause
