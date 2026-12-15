#!/usr/bin/env python3
"""Decodifica um backup (perfil 0) usando os formatos do OpenHelity."""
import sys, os
HID = {**{0x04+i: chr(65+i) for i in range(26)}, **{0x1e+i: str((i+1)%10) for i in range(10)},
  0x28:"Enter",0x29:"Esc",0x2a:"Bksp",0x2b:"Tab",0x2c:"Space",0x2d:"-",0x2e:"=",0x2f:"[",0x30:"]",0x31:"\\",
  0x33:";",0x34:"'",0x35:"`",0x36:",",0x37:".",0x38:"/",0x39:"Caps",**{0x3a+i:f"F{i+1}" for i in range(12)},
  0x46:"PrtSc",0x47:"ScrLk",0x48:"Pause",0x49:"Ins",0x4a:"Home",0x4b:"PgUp",0x4c:"Del",0x4d:"End",0x4e:"PgDn",
  0x4f:"→",0x50:"←",0x51:"↓",0x52:"↑",0x65:"Menu",0x87:"Ro"}
MOD = {0x01:"LCtrl",0x02:"LShift",0x04:"LAlt",0x08:"LWin",0x10:"RCtrl",0x20:"RShift",0x40:"RAlt",0x80:"RWin"}
def name(t, c1, c2):
    if t == 0x10 and c1 == 0 and c2 == 0: return "—"
    if t == 0x10 and c1 and not c2: return MOD.get(c1, f"mod{c1:02x}")
    if t == 0x10: return HID.get(c2, f"hid{c2:02x}")
    if (t, c1, c2) == (0xf0, 0xff, 0x01): return "Fn"
    return f"{t:02x}.{c1:02x}.{c2:02x}"
d = sys.argv[1]
km = open(os.path.join(d, "keymap_p0_l0.bin"), "rb").read()
tr = open(os.path.join(d, "travel_p0.bin"), "rb").read()
keys = []
for i in range(128):
    t, c1, c2 = km[3*i:3*i+3]
    if (t, c1, c2) == (0xff, 0xff, 0xff): break
    r = tr[8*i:8*i+8]
    dist = lambda a: ((r[a] | (r[a+1] & 1) << 8) + 1) * 0.02
    keys.append(f"{i:2} {name(t,c1,c2):6} sw={r[0]&15} mode={r[1]&15} act={dist(2):.2f} rt={dist(4):.2f}/{dist(6):.2f}")
print(len(keys), "teclas"); print("\n".join(keys))
