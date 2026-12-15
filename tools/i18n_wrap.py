#!/usr/bin/env python3
"""Marca textos visíveis em português com t() nos arquivos JS (uso único de manutenção).

  i18n_wrap.py --list  arquivos...   mostra o que seria marcado
  i18n_wrap.py --apply arquivos...   reescreve os arquivos

Regra: string "..." ou template `...` com letras e (espaço, acento ou pontuação de frase),
fora de contextos técnicos (seletores, eventos, classes, chaves de localStorage, etc.).
Templates com ${expr} viram t("... {0} ...", [expr]).
"""
import re, sys

SKIP_BEFORE = re.compile(
    r"(\$\$?\(|querySelector(All)?\(|closest\(|addEventListener\(|classList\.\w+\(|setAttribute\(|"
    r"getAttribute\(|dataset\.|localStorage\.\w+\(|createElement(NS)?\(|import |from |\bt\(|setProperty\(|"
    r"matchMedia\(|startsWith\(|\.split\(|\.join\(|\.replace\(|new Blob\(|type: |\bcode ===|=== \"|!== \"|"
    r"\bkind === |state\.section === |name === |hidden = )\s*$")
PT = re.compile(r"[A-Za-zÀ-ú]")
SENTENCE = re.compile(r"[ áàâãéêíóôõúçÁÉÍÓÚÇ…:;,.!?()]")


def scan(src):
    """Gera (início, fim, tipo, conteúdo) de strings/templates JS (simplificado, sem regex literais)."""
    i, n = 0, len(src)
    while i < n:
        c = src[i]
        if src.startswith("//", i):
            j = src.find("\n", i); i = n if j < 0 else j; continue
        if src.startswith("/*", i):
            j = src.find("*/", i); i = n if j < 0 else j + 2; continue
        if c in "\"'":
            j = i + 1
            while j < n and src[j] != c:
                j += 2 if src[j] == "\\" else 1
            yield i, j + 1, c, src[i + 1:j]; i = j + 1; continue
        if c == "`":
            j, depth = i + 1, 0
            while j < n:
                if src[j] == "\\": j += 2; continue
                if src.startswith("${", j): depth += 1; j += 2; continue
                if src[j] == "}" and depth: depth -= 1; j += 1; continue
                if src[j] == "`" and not depth: break
                j += 1
            yield i, j + 1, "`", src[i + 1:j]; i = j + 1; continue
        i += 1


def split_template(body):
    """`a ${x} b ${y}` → ("a {0} b {1}", ["x", "y"])"""
    out, params, i = "", [], 0
    while i < len(body):
        if body.startswith("${", i):
            depth, j = 1, i + 2
            while depth:
                if body[j] == "{": depth += 1
                elif body[j] == "}": depth -= 1
                j += 1
            params.append(body[i + 2:j - 1]); out += "{%d}" % (len(params) - 1); i = j
        else:
            out += body[i]; i += 1
    return out, params


def candidates(src):
    for a, b, q, body in scan(src):
        if q == "'":
            continue
        text = split_template(body)[0] if q == "`" else body
        letters = PT.findall(re.sub(r"\{\d+\}", "", text))
        if len(letters) < 2 or not SENTENCE.search(text):
            continue
        if text.startswith(("#", ".", "[", "http", "raven68he", "%", "layout/", "locales/")) or "=" in text[:2] or re.search(r"\d+px|19f5|^\{0\} (FS|RT|mm)$|^\d+ (mm|Hz)$", text):
            continue
        if SKIP_BEFORE.search(src[max(0, a - 60):a]):
            continue
        if re.fullmatch(r"[\w.-]+", text):  # identificadores
            continue
        yield a, b, q, body, text


def main():
    mode, files = sys.argv[1], sys.argv[2:]
    for f in files:
        src = open(f, encoding="utf-8").read()
        items = list(candidates(src))
        if mode == "--list":
            for a, b, q, body, text in items:
                line = src.count("\n", 0, a) + 1
                print(f"{f}:{line}: {text}")
            continue
        out, last = [], 0
        for a, b, q, body, text in items:
            out.append(src[last:a])
            if q == "`":
                tpl, params = split_template(body)
                lit = '"' + tpl.replace("\\", "\\\\").replace('"', '\\"') + '"'
                out.append(f"t({lit}, [{', '.join(params)}])" if params else f"t({lit})")
            else:
                out.append(f"t({src[a:b]})")
            last = b
        out.append(src[last:])
        open(f, "w", encoding="utf-8").write("".join(out))
        print(f"{f}: {len(items)} textos marcados")


if __name__ == "__main__":
    main()
