#!/usr/bin/env python3
"""Converte layouts/<modelo>.xml do driver oficial em JSON para o app web."""
import html, json, re, sys
src, dst = sys.argv[1], sys.argv[2]
xml = open(src, encoding="utf-8").read()
kb = dict(re.findall(r'(\w+)="([^"]*)"', re.search(r"<Keyboard ([^>]*)>", xml).group(1)))
# Correções de rótulo do XML do fabricante (ex.: 0x30 vem como "[").
FIX = {0x30: "]"}
keys = []
for attrs in re.findall(r"<key ([^>]*)/>", xml):
    a = dict(re.findall(r'(\w+)="([^"]*)"', attrs))
    row, col = map(int, a["row_col"].split("#"))
    keys.append({
        "code": int(a["code"], 16), "name": FIX.get(int(a["code"], 16), html.unescape(a["name"])), "keyIndex": int(a["key_index"]),
        "lightIndex": int(a["light_index"]), "row": row, "col": col,
        "x": int(a["rect_left"]), "y": int(a["rect_top"]),
        "w": int(a["rect_width"]), "h": int(a["rect_height"]),
    })
out = {"source": src.split("/")[-1], "width": int(kb["width"]), "height": int(kb["height"]), "keys": keys}
json.dump(out, open(dst, "w"), indent=1)
print(f"{len(keys)} teclas -> {dst}")
