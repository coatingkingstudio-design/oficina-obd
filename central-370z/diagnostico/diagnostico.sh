#!/usr/bin/env bash
# Diagnóstico da central pelo computador (Mac/Linux). Uso:
#   ./diagnostico.sh                 -> central ligada por cabo USB
#   ./diagnostico.sh 192.168.0.50    -> central na mesma rede Wi-Fi (ADB sem fio)
# Somente leitura: copia um script temporário, roda, salva o relatório e apaga o temporário.
set -euo pipefail
cd "$(dirname "$0")"
command -v adb >/dev/null || { echo "Falta o adb. Instale o 'Android SDK Platform-Tools' e tente de novo."; exit 1; }
if [ "${1:-}" != "" ]; then adb connect "$1:5555"; fi
N=$(adb devices | awk 'NR>1 && $2=="device"' | wc -l | tr -d ' ')
if [ "$N" != "1" ]; then
  adb devices
  echo "Preciso de exatamente 1 aparelho autorizado (achei $N). Aceite o aviso de depuração na tela da central e deixe só ela conectada."
  exit 1
fi
SAIDA="relatorio-central-$(date +%Y%m%d-%H%M).txt"
TMP=/data/local/tmp/coleta-central.sh
adb push coleta.sh "$TMP" >/dev/null
adb shell sh "$TMP" > "$SAIDA" || true
adb shell rm -f "$TMP"
echo "Pronto: $(pwd)/$SAIDA ($(wc -l < "$SAIDA") linhas)"
