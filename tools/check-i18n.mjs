#!/usr/bin/env node
// Confere as traduções: todo texto-fonte (pt-BR) usado em t("…") nos JS e em data-i18n no HTML
// precisa existir em cada web/locales/<idioma>.json; chaves sobrando também são apontadas.
//   node tools/check-i18n.mjs            → falha (exit 1) se faltar algo
//   node tools/check-i18n.mjs --missing  → imprime as chaves faltantes como JSON (para traduzir)
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "web");
const sources = new Set();
const unescape = (s) => JSON.parse(`"${s}"`);
for (const f of readdirSync(join(root, "js")).filter((f) => f.endsWith(".js"))) {
  const src = readFileSync(join(root, "js", f), "utf8");
  for (const m of src.matchAll(/\bt\("((?:[^"\\]|\\.)*)"/g)) sources.add(unescape(m[1]));
}
const html = readFileSync(join(root, "index.html"), "utf8");
for (const m of html.matchAll(/<(span|option)[^>]*\bdata-i18n\b[^>]*>([^<]*)</g)) sources.add(m[2].trim().replace(/\s+/g, " "));
for (const m of html.matchAll(/data-i18n-(?:title|aria-label)="([^"]*)"/g)) sources.add(m[1]);

const locales = readdirSync(join(root, "locales")).filter((f) => f.endsWith(".json"));
let failed = false;
for (const f of locales) {
  const dict = JSON.parse(readFileSync(join(root, "locales", f), "utf8"));
  const missing = [...sources].filter((s) => !(s in dict));
  const unused = Object.keys(dict).filter((k) => !sources.has(k));
  const badParams = Object.entries(dict).filter(([k, v]) => (k.match(/\{\d+\}/g) ?? []).sort().join() !== (v.match(/\{\d+\}/g) ?? []).sort().join());
  if (process.argv.includes("--missing")) { console.log(JSON.stringify(Object.fromEntries(missing.map((m) => [m, ""])), null, 1)); continue; }
  console.log(`${f}: ${sources.size} textos, ${missing.length} faltando, ${unused.length} sobrando, ${badParams.length} com parâmetros divergentes`);
  for (const m of missing) console.log(`  faltando: ${m}`);
  for (const u of unused) console.log(`  sobrando: ${u}`);
  for (const [k] of badParams) console.log(`  parâmetros: ${k}`);
  if (missing.length || badParams.length) failed = true;
}
if (!locales.length) { console.log("nenhum locale encontrado"); failed = true; }
process.exit(failed ? 1 : 0);
