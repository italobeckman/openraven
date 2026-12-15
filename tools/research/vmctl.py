#!/usr/bin/env python3
"""Controle da VM do driver oficial pela API do VirtualBox (pacote virtualbox-sdk).

  vmctl.py shot ARQUIVO.png            captura a tela
  vmctl.py click X Y [direito]         clica (coordenadas da tela da VM)
  vmctl.py dclick X Y                  duplo clique
  vmctl.py move X Y
  vmctl.py scroll X Y N                rola N "dentes" (negativo = para baixo)
  vmctl.py key NOME [NOME...]          teclas especiais: enter esc tab space up down left right
  vmctl.py type TEXTO                  digita minúsculas, dígitos, ". / - _" (layout ABNT2)
  vmctl.py win LETRA                   atalho Win+LETRA (ex.: win r abre o Executar)
  vmctl.py ctrl LETRA                  atalho Ctrl+LETRA (ex.: ctrl l vai para a barra de endereço)
  vmctl.py res                         resolução atual

Requer mouse "usbtablet" na VM (posição absoluta, sem Guest Additions).
Não digita texto livre (o Windows da VM usa layout ABNT2) nem senhas.
"""
import sys, time
import vboxapi

VM = "raven-driver-win11"
SCANCODES = {  # set 1, make/break
    "enter": [0x1C, 0x9C], "esc": [0x01, 0x81], "tab": [0x0F, 0x8F], "space": [0x39, 0xB9],
    "up": [0xE0, 0x48, 0xE0, 0xC8], "down": [0xE0, 0x50, 0xE0, 0xD0],
    "left": [0xE0, 0x4B, 0xE0, 0xCB], "right": [0xE0, 0x4D, 0xE0, 0xCD],
    "home": [0xE0, 0x47, 0xE0, 0xC7], "end": [0xE0, 0x4F, 0xE0, 0xCF], "pgdn": [0xE0, 0x51, 0xE0, 0xD1], "pgup": [0xE0, 0x49, 0xE0, 0xC9],
}

# Set 1, teclado ABNT2: letras e dígitos como no US; "/" fica na tecla extra 0x73.
_ROWS = {"1234567890": 0x02, "qwertyuiop": 0x10, "asdfghjkl": 0x1E, "zxcvbnm": 0x2C}
CHARS = {c: (code + i, False) for row, code in _ROWS.items() for i, c in enumerate(row)}
CHARS.update({".": (0x34, False), "/": (0x73, False), "-": (0x0C, False), "_": (0x0C, True), " ": (0x39, False)})


class VMCtl:
    def __init__(self):
        self.mgr = vboxapi.VirtualBoxManager(None, None)
        self.machine = self.mgr.getVirtualBox().findMachine(VM)
        self.session = self.mgr.getSessionObject()
        self.machine.lockMachine(self.session, self.mgr.constants.LockType_Shared)
        self.console = self.session.console

    def close(self):
        self.session.unlockMachine()

    def res(self):
        w, h, *_ = self.console.display.getScreenResolution(0)
        return w, h

    def shot(self, path):
        w, h = self.res()
        png = self.console.display.takeScreenShotToArray(0, w, h, self.mgr.constants.BitmapFormat_PNG)
        open(path, "wb").write(bytes(png))
        return w, h

    def _abs(self, x, y, buttons=0, dz=0):
        # API usa coordenadas 1-based em pixels da tela do convidado.
        self.console.mouse.putMouseEventAbsolute(int(x) + 1, int(y) + 1, dz, 0, buttons)

    def move(self, x, y):
        self._abs(x, y)
        time.sleep(0.05)

    def click(self, x, y, button=1, double=False):
        self.move(x, y)
        for _ in range(2 if double else 1):
            self._abs(x, y, button); time.sleep(0.06)
            self._abs(x, y, 0); time.sleep(0.08)

    def scroll(self, x, y, n):
        self.move(x, y)
        for _ in range(abs(n)):
            self._abs(x, y, 0, dz=-1 if n < 0 else 1); time.sleep(0.05)

    def type(self, text):
        kb = self.console.keyboard
        for ch in text:
            code, shift = CHARS[ch]
            seq = ([0x2A] if shift else []) + [code, code | 0x80] + ([0xAA] if shift else [])
            kb.putScancodes(seq); time.sleep(0.04)

    def chord(self, mod, letter):
        make = {"win": [0xE0, 0x5B], "ctrl": [0x1D]}[mod]
        brk = {"win": [0xE0, 0xDB], "ctrl": [0x9D]}[mod]
        code = CHARS[letter][0]
        self.console.keyboard.putScancodes(make + [code, code | 0x80] + brk); time.sleep(0.2)

    def key(self, *names):
        for n in names:
            self.console.keyboard.putScancodes(SCANCODES[n]); time.sleep(0.08)


def main(argv):
    if len(argv) < 2:
        sys.exit(__doc__)
    v = VMCtl()
    try:
        cmd, args = argv[1], argv[2:]
        if cmd == "shot":
            print("tela", *v.shot(args[0]))
        elif cmd == "click":
            v.click(float(args[0]), float(args[1]), 2 if args[2:] == ["direito"] else 1)
        elif cmd == "dclick":
            v.click(float(args[0]), float(args[1]), double=True)
        elif cmd == "move":
            v.move(float(args[0]), float(args[1]))
        elif cmd == "scroll":
            v.scroll(float(args[0]), float(args[1]), int(args[2]))
        elif cmd == "key":
            v.key(*args)
        elif cmd == "type":
            v.type(" ".join(args))
        elif cmd in ("win", "ctrl"):
            v.chord(cmd, args[0])
        elif cmd == "res":
            print(*v.res())
        else:
            sys.exit(__doc__)
    finally:
        v.close()


if __name__ == "__main__":
    main(sys.argv)
