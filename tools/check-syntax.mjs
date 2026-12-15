// Analisa cada script da página como módulo ES, como o navegador faz. `node --check` lê como
// script comum e deixa passar erros (nome declarado duas vezes, await no topo...).
//   node --experimental-vm-modules tools/check-syntax.mjs
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "web", "js");
let failed = 0;
const files = readdirSync(root).filter((f) => f.endsWith(".js"));
for (const file of files) {
  try {
    new vm.SourceTextModule(readFileSync(join(root, file), "utf8"), { identifier: file });
  } catch (error) {
    failed += 1;
    console.error(`${file}: ${error.message}`);
  }
}
for (const f of readdirSync(join(root, "..", "locales"))) JSON.parse(readFileSync(join(root, "..", "locales", f), "utf8"));
for (const f of readdirSync(join(root, "..", "layout"))) JSON.parse(readFileSync(join(root, "..", "layout", f), "utf8"));
if (failed) process.exit(1);
console.log(`Sintaxe ok: ${files.length} módulos, locales e layouts.`);
