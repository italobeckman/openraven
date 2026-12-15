#!/bin/sh
# Liga/desliga o Raven68 HE na VM do driver oficial, gravando o tráfego USB.
#   tools/vm-usb.sh attach <rótulo>   → captures/<data>-<rótulo>.pcap
#   tools/vm-usb.sh detach
#   tools/vm-usb.sh timed <rótulo> <segundos>   → anexa, espera e devolve sozinho
# Enquanto estiver na VM, o teclado NÃO funciona no Linux.
set -e
VM=raven-driver-win11
DIR="$(cd "$(dirname "$0")/../.." && pwd)/captures"
uuid() {
  # Casa VendorId/ProductId exatos do Raven68 HE (19f5:fe20) dentro do mesmo bloco.
  VBoxManage list usbhost | awk '
    /^UUID:/      { u = $2; v = ""; p = "" }
    /^VendorId:/  { v = tolower($2) }
    /^ProductId:/ { p = tolower($2); if (v == "0x19f5" && p == "0xfe20") print u }' | head -1
}
U=$(uuid)
[ -n "$U" ] || { echo "Teclado 19f5:fe20 não visível ao VirtualBox (grupo vboxusers? teclado conectado?)"; exit 1; }
case "$1" in
  attach)
    mkdir -p "$DIR"
    F="$DIR/$(date +%Y%m%d-%H%M%S)-${2:-captura}.pcap"
    VBoxManage controlvm "$VM" usbattach "$U" --capturefile "$F"
    # Trava: confere que o que foi para a VM é mesmo o teclado.
    ok=""; for _ in 1 2 3 4 5 6 7 8 9 10; do   # a anexação é assíncrona: espera até 5 s
      VBoxManage showvminfo "$VM" --machinereadable | grep -qi '^USBAttachProductId.*=0xfe20' && { ok=1; break; }
      sleep 0.5
    done
    if [ -z "$ok" ]; then
      VBoxManage controlvm "$VM" usbdetach "$U" 2>/dev/null || true
      echo "ERRO: o dispositivo anexado não é o 19f5:fe20; desfeito"; exit 1
    fi
    echo "anexado à VM; gravando em $F" ;;
  detach)
    VBoxManage controlvm "$VM" usbdetach "$U"
    echo "teclado devolvido ao Linux" ;;
  timed)
    "$0" attach "${2:-captura}"
    S=${3:-120}
    echo "teclado na VM por ${S}s (devolução automática)"
    sleep "$S"
    "$0" detach ;;
  *) echo "uso: $0 attach <rótulo> | detach | timed <rótulo> <segundos>"; exit 2 ;;
esac
