#!/system/bin/sh
# Coleta de diagnóstico da central multimídia (roda DENTRO do Android, via adb shell).
# SOMENTE LEITURA: não instala, não remove, não altera configuração e não precisa de root.
# Saída: relatório em texto na saída padrão. Números de série e endereços MAC saem mascarados.

LIMITE=${LIMITE:-160}            # máximo de linhas por bloco de dumpsys
CHAVES='zlink|tlink|autokit|speedplay|carletter|carplay|carlink|carbit|easyconn|zjinnova|suding|carlife|hicar|androidauto|projection|phonelink|mirror|apple|iap2|mfi'

tem() { command -v "$1" >/dev/null 2>&1; }
titulo() { echo; echo "================================================================"; echo "## $1"; echo "================================================================"; }
sub() { echo; echo "--- $1"; }
# roda um comando; se falhar ou não existir, avisa em vez de parar o relatório
roda() {
  sub "$1"; shift
  if ! tem "$1"; then echo "(comando '$1' não existe nesta central)"; return; fi
  "$@" 2>&1 | head -n "$LIMITE"
  return 0
}
prop() { printf '%-34s %s\n' "$1" "$(getprop "$1" 2>/dev/null)"; }
filtra() { grep -iE "$1" 2>/dev/null | head -n "$LIMITE"; }

relatorio() {
echo "RELATÓRIO DE DIAGNÓSTICO — CENTRAL MULTIMÍDIA"
echo "Gerado em: $(date 2>/dev/null)"
echo "Coleta somente leitura (sem root, sem alterações)."

titulo "1. Android e identificação"
for p in ro.build.version.release ro.build.version.sdk ro.build.version.security_patch \
         ro.build.display.id ro.build.fingerprint ro.build.type ro.build.tags ro.build.date \
         ro.product.manufacturer ro.product.brand ro.product.model ro.product.device ro.product.name \
         ro.product.board ro.hardware ro.board.platform ro.boot.hardware \
         persist.sys.locale persist.sys.timezone; do prop "$p"; done
sub "Propriedades do fabricante (nomes com fyt, ts, qf, mcu, car, uis, sprd, topway, allwinner)"
getprop 2>/dev/null | filtra 'fyt|\.ts\.|\[ts|qf8|mcu|\.car\.|carplay|uis|sprd|unisoc|topway|allwinner|sunxi|rockchip|mtk|mediatek|qcom' 

titulo "2. Processador, memória e armazenamento"
for p in ro.product.cpu.abi ro.product.cpu.abilist ro.product.cpu.abilist32 ro.product.cpu.abilist64 ro.soc.manufacturer ro.soc.model; do prop "$p"; done
roda "Núcleo do sistema" uname -a
sub "CPU (/proc/cpuinfo, resumo)"
grep -iE 'hardware|model name|processor|cpu part|cpu implementer|features' /proc/cpuinfo 2>/dev/null | sort | uniq -c | head -n 40
sub "Memória (/proc/meminfo)"
head -n 6 /proc/meminfo 2>/dev/null
roda "Armazenamento" df -h
sub "GPU / OpenGL"
dumpsys SurfaceFlinger 2>/dev/null | filtra 'GLES|vendor|renderer' | head -n 6

titulo "3. Tela"
roda "Resolução" wm size
roda "Densidade (DPI)" wm density
sub "Detalhes do display"
dumpsys display 2>/dev/null | filtra 'mBaseDisplayInfo|DisplayDeviceInfo|refreshRate|rotation' | head -n 12
sub "Rotação e brilho"
echo "user_rotation=$(settings get system user_rotation 2>/dev/null) accelerometer_rotation=$(settings get system accelerometer_rotation 2>/dev/null) brilho=$(settings get system screen_brightness 2>/dev/null)"
sub "Modo noturno do sistema"
cmd uimode night 2>&1 | head -n 3

titulo "4. USB"
sub "Recursos USB declarados"
pm list features 2>/dev/null | filtra 'usb'
sub "Dispositivos USB conectados agora (/sys/bus/usb/devices)"
for d in /sys/bus/usb/devices/*; do
  [ -f "$d/idVendor" ] || continue
  echo "$(basename "$d")  $(cat "$d/idVendor" 2>/dev/null):$(cat "$d/idProduct" 2>/dev/null)  $(cat "$d/manufacturer" 2>/dev/null) $(cat "$d/product" 2>/dev/null)  classe=$(cat "$d/bDeviceClass" 2>/dev/null) velocidade=$(cat "$d/speed" 2>/dev/null)Mb/s"
done 2>/dev/null
roda "lsusb" lsusb
sub "Serviço USB (modo host/acessório)"
dumpsys usb 2>/dev/null | head -n 80
sub "Propriedades USB"
getprop 2>/dev/null | filtra 'usb'

titulo "5. Bluetooth"
sub "Recursos Bluetooth declarados"
pm list features 2>/dev/null | filtra 'bluetooth'
sub "Estado, perfis e aparelhos pareados"
dumpsys bluetooth_manager 2>/dev/null | filtra 'enabled|state|name:|Profile|A2dp|Hfp|Headset|Pbap|Map|Avrcp|Hid|Bonded|bond|Connected' | head -n 80
sub "Pacotes de Bluetooth (o stack pode ser do fabricante, não o do Android)"
pm list packages 2>/dev/null | filtra 'bluetooth|\.bt|goc|bsa|ivt'

titulo "6. Wi-Fi e Wi-Fi Direct"
sub "Recursos Wi-Fi declarados (wifi.direct = Wi-Fi Direct; 5 GHz é exigido pelo CarPlay sem fio)"
pm list features 2>/dev/null | filtra 'wifi'
sub "Estado e bandas"
dumpsys wifi 2>/dev/null | filtra 'Wi-Fi is|mWifiInfo|5ghz|5 ?GHz|band|SoftAp|hotspot|mCountryCode|Supported|ap_sta|concurren' | head -n 50
sub "Canais suportados"
cmd wifi list-channels 2>&1 | head -n 20
iw list 2>/dev/null | filtra 'Band |MHz \[' | head -n 60
sub "Wi-Fi Direct (P2P)"
dumpsys wifip2p 2>/dev/null | head -n 30
sub "Interfaces de rede"
ip -o link 2>/dev/null | head -n 20

titulo "7. CarPlay, Android Auto e espelhamento já instalados"
sub "Pacotes cujo nome lembra CarPlay/espelhamento"
ACHADOS=$(pm list packages 2>/dev/null | sed 's/^package://' | grep -iE "$CHAVES")
if [ -z "$ACHADOS" ]; then echo "(nenhum pacote com nome típico; veja a lista completa na seção 9)"; else echo "$ACHADOS"; fi
for pk in $ACHADOS; do
  sub "Pacote $pk"
  pm path "$pk" 2>/dev/null
  dumpsys package "$pk" 2>/dev/null | filtra 'versionName|versionCode|firstInstallTime|lastUpdateTime|installerPackageName|flags=|pkgFlags|sharedUser|enabled=|stopped=' | head -n 14
  echo "  permissões pedidas:"
  dumpsys package "$pk" 2>/dev/null | grep -E '^\s+android\.permission\.' | sed 's/:.*//' | sort -u | head -n 40
  echo "  tela de abertura:"
  cmd package resolve-activity --brief "$pk" 2>/dev/null | tail -n 1
done
sub "Recursos do aparelho ligados a CarPlay/projeção"
pm list features 2>/dev/null | filtra "$CHAVES|automotive|car"
sub "Serviços do sistema ligados a CarPlay/projeção/carro"
service list 2>/dev/null | filtra "$CHAVES|\bcar|mcu|canbus|vehicle"
sub "Processos em execução ligados a CarPlay/projeção"
ps -A 2>/dev/null | filtra "$CHAVES|mdnsd|mcu|canbus"
sub "Bibliotecas e arquivos de sistema ligados a CarPlay (indício de suporte nativo e do chip MFi)"
ls /system/lib /system/lib64 /vendor/lib /vendor/lib64 /system/bin /vendor/bin /system/etc /vendor/etc /system/app /system/priv-app /vendor/app /product/app /product/priv-app /oem/app 2>/dev/null | filtra "$CHAVES" | sort -u
sub "Chip de autenticação Apple (MFi) — barramentos I2C visíveis"
ls /sys/bus/i2c/devices 2>/dev/null | head -n 40
ls -l /dev/i2c-* 2>/dev/null | head -n 10
sub "Pastas de ativação/licença visíveis no armazenamento (só nomes)"
ls -d /sdcard/* /sdcard/Android/data/* 2>/dev/null | filtra "$CHAVES|licen|activ"
echo
echo "Observação: o estado da licença/ativação fica na área privada do app e não pode ser lido sem root."
echo "Confira na própria central: abra o app de CarPlay e veja se aparece 'ativado' ou um pedido de código."

titulo "8. Áudio"
sub "Recursos de áudio declarados"
pm list features 2>/dev/null | filtra 'audio|microphone'
sub "Saídas e entradas de áudio conhecidas"
dumpsys media.audio_policy 2>/dev/null | filtra 'Available output|Available input|Primary Output|- Output|HW Module|Module|name:|type:|AUDIO_DEVICE' | head -n 60
sub "Volumes e fluxo de navegação"
dumpsys audio 2>/dev/null | filtra 'STREAM_|mute|Devices:|ducking|Audio Focus|mode:' | head -n 60
sub "Arquivos de política de áudio"
ls /vendor/etc /system/etc 2>/dev/null | filtra 'audio'
sub "Placas de som"
cat /proc/asound/cards 2>/dev/null

titulo "9. Aplicativos e inicialização"
sub "Launcher (tela inicial) atual"
cmd package resolve-activity --brief -c android.intent.category.HOME -a android.intent.action.MAIN 2>/dev/null | tail -n 1
sub "Todos os launchers instalados"
cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.HOME 2>/dev/null | grep '/' 
sub "Apps que iniciam com a central (BOOT_COMPLETED)"
cmd package query-receivers --brief -a android.intent.action.BOOT_COMPLETED 2>/dev/null | grep '/' | head -n 60
sub "Apps instalados pelo usuário"
pm list packages -3 2>/dev/null | sed 's/^package://' | sort
sub "Apps do sistema/fabricante"
pm list packages -s 2>/dev/null | sed 's/^package://' | sort
sub "Navegador/WebView (define se telas web modernas funcionam)"
dumpsys webviewupdate 2>/dev/null | filtra 'Current WebView|versionName' | head -n 4
dumpsys package com.android.chrome 2>/dev/null | filtra 'versionName' | head -n 1

titulo "10. Carro: MCU, CAN e câmera de ré (só identificação)"
sub "Propriedades e pacotes de MCU/CAN"
getprop 2>/dev/null | filtra 'mcu|canbus|can\.|reverse|backcar|camera'
pm list packages 2>/dev/null | filtra 'mcu|canbus|backcar|reverse|avm|dvr'
sub "GPS e sensores"
pm list features 2>/dev/null | filtra 'location|sensor|telephony'

echo
echo "FIM DO RELATÓRIO"
}

# Mascara MAC (mantém os 2 últimos octetos) e números de série antes de mostrar.
if tem sed; then
  relatorio 2>&1 | sed -E 's/([0-9A-Fa-f]{2}:){4}([0-9A-Fa-f]{2}:[0-9A-Fa-f]{2})/XX:XX:XX:XX:\2/g; s/([Ss]erial(no)?[]=: ]+\[?)[A-Za-z0-9]{6,}/\1(oculto)/g'
else
  relatorio 2>&1
fi
