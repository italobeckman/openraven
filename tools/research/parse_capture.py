#!/usr/bin/env python3
"""Lê capturas USB (pcap/pcapng, formato usbmon do Linux — o que o VirtualBox
grava com `usbattach --capturefile`) e extrai o protocolo 0x55/0xAA do Raven68 HE.

  parse_capture.py transcript CAPTURA            # sequência de comandos
  parse_capture.py banks CAPTURA                 # bancos gravados (reconstruídos)
  parse_capture.py diff ANTES DEPOIS             # o que mudou entre as gravações
"""
import struct, sys, json, collections

NAMES = {
    0x01: "sessão-início", 0x02: "sessão-fim", 0x03: "firmware", 0x04: "ids",
    0x05: "config?", 0x06: "config!", 0x07: "keymap-fábrica?", 0x08: "keymap?", 0x09: "keymap!",
    0x0A: "cores?", 0x0B: "cores!", 0x0C: "macros?", 0x0D: "macros!",
    0xA0: "curso?", 0xA1: "curso!", 0xA2: "dks?", 0xA3: "dks!", 0xA4: "modtap?", 0xA5: "modtap!",
    0xA6: "toggle?", 0xA7: "toggle!", 0xA8: "A8", 0xA9: "A9", 0xDD: "rgb-frame!", 0xDE: "rgb-frame?",
    0xEE: "RESET",
}
WRITES = {0x06, 0x09, 0x0B, 0x0D, 0xA1, 0xA3, 0xA5, 0xA7, 0xDD}


def blocks_pcapng(data):
    off, linktypes = 0, {}
    endian = "<"
    while off + 12 <= len(data):
        btype, blen = struct.unpack_from(endian + "II", data, off)
        if btype == 0x0A0D0D0A:  # section header: detecta endianness
            magic = struct.unpack_from("<I", data, off + 8)[0]
            endian = "<" if magic == 0x1A2B3C4D else ">"
            btype, blen = struct.unpack_from(endian + "II", data, off)
            linktypes = {}
        elif btype == 1:  # interface description
            linktypes[len(linktypes)] = struct.unpack_from(endian + "H", data, off + 8)[0]
        elif btype == 6:  # enhanced packet
            iface, th, tl, caplen = struct.unpack_from(endian + "IIII", data, off + 8)
            yield ((th << 32) | tl) / 1e6, linktypes.get(iface, 220), data[off + 28: off + 28 + caplen]
        if blen < 12:
            break
        off += blen


def blocks_pcap(data):
    magic = struct.unpack_from("<I", data, 0)[0]
    endian = "<" if magic in (0xA1B2C3D4, 0xA1B23C4D) else ">"
    linktype = struct.unpack_from(endian + "I", data, 20)[0]
    off = 24
    while off + 16 <= len(data):
        sec, usec, caplen, _ = struct.unpack_from(endian + "IIII", data, off)
        yield sec + usec / 1e6, linktype, data[off + 16: off + 16 + caplen]
        off += 16 + caplen


def usb_packets(path):
    """Gera (t, 'out'|'in', endpoint, payload) para transferências com dados."""
    data = open(path, "rb").read()
    gen = blocks_pcapng(data) if data[:4] == b"\x0a\x0d\x0d\x0a" else blocks_pcap(data)
    for t, linktype, pkt in gen:
        if linktype not in (189, 220) or len(pkt) < 48:
            continue
        hdr = 64 if linktype == 220 else 48
        ev, xfer, epnum = chr(pkt[8]), pkt[9], pkt[10]
        dlen = struct.unpack_from("<I", pkt, 36)[0]
        payload = pkt[hdr: hdr + dlen]
        if not payload:
            continue
        is_in = bool(epnum & 0x80)
        # OUT: dados vão no 'S' (submit); IN: dados vêm no 'C' (complete)
        if (not is_in and ev == "S") or (is_in and ev == "C"):
            yield t, "in" if is_in else "out", epnum, bytes(payload)


def protocol(path):
    for t, d, ep, p in usb_packets(path):
        if p[:1] == b"\x00" and len(p) == 65:  # report id 0 prefixado
            p = p[1:]
        if d == "out" and p[:1] == b"\x55":
            yield t, "TX", p
        elif d == "in" and p[:1] == b"\xaa":
            yield t, "RX", p


def describe(p):
    cmd, length, addr = p[1], p[4], p[5] | (p[6] << 8)
    name = NAMES.get(cmd, f"cmd {cmd:#04x}")
    return f"{name:16} cmd={cmd:02x} addr={addr:5} len={length:2}"


def transcript(path):
    t0 = None
    for t, kind, p in protocol(path):
        t0 = t if t0 is None else t0
        extra = ""
        if kind == "TX" and p[1] in WRITES:
            extra = "  data=" + p[8:8 + p[4]].hex(" ")
        elif kind == "RX" and p[4]:
            extra = "  data=" + p[8:8 + min(p[4], 24)].hex(" ") + (" …" if p[4] > 24 else "")
        print(f"{t - t0:8.3f}s {kind} {describe(p)}{extra}")


def banks(path):
    """Reconstrói o conteúdo de cada banco gravado: {cmd: {addr: byte}}."""
    out = collections.defaultdict(dict)
    for _, kind, p in protocol(path):
        if kind == "TX" and p[1] in WRITES:
            addr = p[5] | (p[6] << 8)
            for i, b in enumerate(p[8:8 + p[4]]):
                out[p[1]][addr + i] = b
    return out


def diff(a, b):
    A, B = banks(a), banks(b)
    for cmd in sorted(set(A) | set(B)):
        changes = [(addr, A[cmd].get(addr), B[cmd].get(addr))
                   for addr in sorted(set(A[cmd]) | set(B[cmd])) if A[cmd].get(addr) != B[cmd].get(addr)]
        print(f"== {NAMES.get(cmd, hex(cmd))} (cmd {cmd:#04x}): {len(changes)} byte(s) diferentes")
        for addr, x, y in changes[:80]:
            fmt = lambda v: "--" if v is None else f"{v:02x}"
            extra = f"  (registro {addr // 8}, byte {addr % 8})" if cmd == 0xA1 else \
                    f"  (posição {addr // 3}, byte {addr % 3})" if cmd in (0x09, 0x0B) else ""
            print(f"   @{addr:5}: {fmt(x)} → {fmt(y)}{extra}")


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    mode = sys.argv[1]
    if mode == "transcript":
        transcript(sys.argv[2])
    elif mode == "banks":
        print(json.dumps({f"{c:#04x}": len(v) for c, v in banks(sys.argv[2]).items()}, indent=1))
    elif mode == "diff":
        diff(sys.argv[2], sys.argv[3])
    else:
        sys.exit(__doc__)
