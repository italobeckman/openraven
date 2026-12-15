#!/bin/sh
# Serve o instalador oficial para a VM. Dentro do Windows, abra http://10.0.2.2:8069/
# (no NAT do VirtualBox, 10.0.2.2 = localhost do Linux).
cd "${1:?uso: serve-driver.sh <pasta do instalador do driver>}" && exec python3 -m http.server 8069 --bind 127.0.0.1
