#!/bin/sh
# Captura robusta do driver oficial na VM: grava o barramento USB no Linux (usbmon)
# e usa um filtro USB temporário para a VM recapturar o teclado se ele reenumerar
# (ex.: troca de polling). No fim remove o filtro e devolve o teclado ao Linux.
#
#   tools/vm-capture.sh <rótulo> <segundos>    → captures/<data>-<rótulo>.pcapng
#
# Requer: dumpcap (wireshark-cli), usuário no grupo wireshark, módulo usbmon.
set -e
VM=raven-driver-win11
LABEL=${1:-captura}
SECS=${2:-300}
DIR="$(cd "$(dirname "$0")/../.." && pwd)/captures"
mkdir -p "$DIR/screens/$LABEL"

bus=$(lsusb -d 19f5:fe20 | awk '{print $2+0}' | head -1)
[ -n "$bus" ] || { echo "teclado 19f5:fe20 não encontrado"; exit 1; }
[ -r "/dev/usbmon$bus" ] || { echo "/dev/usbmon$bus sem permissão (usbmon carregado? grupo wireshark?)"; exit 1; }
command -v dumpcap >/dev/null || { echo "dumpcap não instalado (wireshark-cli)"; exit 1; }

F="$DIR/$(date +%Y%m%d-%H%M%S)-$LABEL.pcapng"
dumpcap -q -i "usbmon$bus" -w "$F" -a "duration:$((SECS + 5))" &
CAP=$!
sleep 1

cleanup() {
  VBoxManage usbfilter remove 0 --target "$VM" 2>/dev/null || true
  U=$(VBoxManage showvminfo "$VM" --machinereadable | awk -F'"' '/^USBAttachActive/{print $2}' | head -1)
  [ -n "$U" ] && VBoxManage controlvm "$VM" usbdetach "$U" 2>/dev/null || true
  kill "$CAP" 2>/dev/null || true
  wait "$CAP" 2>/dev/null || true
  echo "teclado devolvido ao Linux; captura em $F"
}
trap cleanup EXIT INT TERM

# Filtro exato 19f5:fe20, só durante a captura (pega de volta após reenumerar).
VBoxManage usbfilter add 0 --target "$VM" --name raven68he-captura --vendorid 19f5 --productid fe20 --active yes
# O filtro só vale para conexões novas: anexa agora o teclado já conectado.
U=$(VBoxManage list usbhost | awk '/^UUID:/{u=$2;v="";p=""} /^VendorId:/{v=tolower($2)} /^ProductId:/{p=tolower($2); if(v=="0x19f5"&&p=="0xfe20") print u}' | head -1)
[ -n "$U" ] && VBoxManage controlvm "$VM" usbattach "$U"
echo "teclado na VM por ${SECS}s; gravando usbmon$bus em $F"
i=0
while [ $i -lt "$SECS" ]; do
  sleep 10; i=$((i + 10))
  VBoxManage controlvm "$VM" screenshotpng "$DIR/screens/$LABEL/t$(printf %03d $i).png" 2>/dev/null || true
done
