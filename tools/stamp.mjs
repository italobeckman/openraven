#!/usr/bin/env node
// Carimba a versão do deploy no web/index.html: CSS e app.js com "?v=<versão>" e um import map
// que leva cada módulo para a mesma versão. Assim o cache do GitHub Pages (10 min) nunca
// mistura um index.html novo com scripts antigos. Rodado só no CI, antes de publicar.
//   node tools/stamp.mjs <versão>
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const version = process.argv[2];
if (!/^[\w.-]{4,40}$/.test(version ?? "")) { console.error("uso: stamp.mjs <versão>"); process.exit(1); }
const web = join(dirname(fileURLToPath(import.meta.url)), "..", "web");
const file = join(web, "index.html");
const v = `?v=${version}`;
const imports = Object.fromEntries(readdirSync(join(web, "js")).filter((f) => f.endsWith(".js")).map((f) => [`./js/${f}`, `./js/${f}${v}`]));
let html = readFileSync(file, "utf8");
const before = html;
html = html
  .replace('href="css/style.css"', `href="css/style.css${v}"`)
  .replace('<script type="module" src="js/app.js">', `<script type="module" src="js/app.js${v}">`)
  .replace('<script type="importmap">{ "imports": {} }</script>', `<script type="importmap">${JSON.stringify({ imports })}</script>`);
const stamped = (html.match(new RegExp(v.replace(/[?.]/g, "\\$&"), "g")) ?? []).length;
if (html === before || stamped < Object.keys(imports).length + 2) { console.error("index.html não tem os pontos esperados para carimbar"); process.exit(1); }
writeFileSync(file, html);
console.log(`carimbado ${version}: ${Object.keys(imports).length} módulos, CSS e app.js`);
