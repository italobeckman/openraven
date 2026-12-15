#!/usr/bin/env python3
"""Backup só-leitura dos bancos de memória do Raven68 HE (protocolo G-COME 0x55/0xAA)."""
import os, select, sys, time, json, datetime

CHUNK = 56
BANKS = [  # nome, cmd leitura, tamanho, offset(perfil, camada)
    ("config",  5,   64,  lambda p, l: 64 * p),
    ("keymap",  8,   384, lambda p, l: 2048 * p + 512 * l),
    ("colours", 10,  384, lambda p, l: 512 * p),
    ("macros",  12,  2048, lambda p, l: 2048 * p),
    ("travel",  160, 1024, lambda p, l: 1024 * p),
    ("dks",     162, 1024, lambda p, l: 1024 * p),
    ("modtap",  164, 256, lambda p, l: 256 * p),
    ("toggle",  166, 128, lambda p, l: 128 * p),
]

class Kb:
    def __init__(self, path): self.fd = os.open(path, os.O_RDWR); self.foreign = []; self.warnings = []
    def ask(self, args, tries=3):
        req = bytes([0x55] + list(args)).ljust(64, b"\0")
        for _ in range(tries):
            os.write(self.fd, b"\0" + req)
            end = time.time() + 2
            while time.time() < end:
                if not select.select([self.fd], [], [], max(0, end - time.time()))[0]: break
                rep = os.read(self.fd, 64)
                if rep[0] == 0xAA: return rep
                self.foreign.append(rep.hex(" "))
        raise TimeoutError(f"sem resposta para {req[:8].hex(' ')}")
    def read(self, cmd, offset, size):
        out = bytearray()
        while len(out) < size:
            n = min(CHUNK, size - len(out)); a = offset + len(out)
            lo, hi = a & 0xFF, a >> 8
            rep = self.ask([cmd, 0, (n + lo + hi) & 0xFF, n, lo, hi, 0])
            if rep[1] != cmd or rep[5] != lo or rep[6] != hi:
                raise ValueError(f"eco inesperado cmd={cmd} addr={a}: {rep[:8].hex(' ')}")
            if rep[4] != n: self.warnings.append(f"cmd={cmd} addr={a} len pedido={n} eco={rep[4]}")
            out += rep[8:8 + n]
        return bytes(out)

def main():
    if len(sys.argv) < 2: sys.exit("uso: dump.py /dev/hidrawN  (a interface de configuração do teclado)")
    kb = Kb(sys.argv[1])
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    outdir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "backups", stamp); os.makedirs(outdir)
    report = {"firmware": kb.read(3, 0, 32).split(b"\0")[0].decode("latin1"),
              "identifiers": kb.read(4, 0, 32).hex(" "), "banks": {}}
    print("firmware:", report["firmware"])
    for name, cmd, size, off in BANKS:
        for p in range(3):
            for l in (range(4) if name == "keymap" else [0]):
                key = f"{name}_p{p}" + (f"_l{l}" if name == "keymap" else "")
                t0 = time.time()
                try:
                    data = kb.read(cmd, off(p, l), size)
                except Exception as e:
                    report["banks"][key] = {"error": str(e)}; print(f"{key:16} ERRO {e}"); continue
                open(os.path.join(outdir, key + ".bin"), "wb").write(data)
                nz = sum(b != 0 for b in data); ff = sum(b == 0xFF for b in data)
                report["banks"][key] = {"cmd": cmd, "offset": off(p, l), "size": size, "nonzero": nz, "ff": ff}
                print(f"{key:16} ok {size:5}B  nonzero={nz:5} ff={ff:5}  {time.time()-t0:.1f}s")
    report["foreign_reports"] = kb.foreign[:20]; report["warnings"] = kb.warnings
    for w in kb.warnings[:10]: print("aviso:", w)
    json.dump(report, open(os.path.join(outdir, "summary.json"), "w"), indent=1)
    print("salvo em", outdir)

if __name__ == "__main__": main()
