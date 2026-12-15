// Profundidade ao vivo: um relatório 0xA0 precisa chegar até a tecla no desenho (--depth),
// não só ao gráfico. Sem navegador: DOM mínimo falso.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

globalThis.document = { body: { classList: { contains: () => false } }, querySelector: () => null };
// um quadro por vez, só quando o teste pede (a animação continua enquanto a tecla está funda)
let frames = [];
globalThis.requestAnimationFrame = (cb) => { frames.push(cb); return frames.length; };
const runFrame = () => { const f = frames; frames = []; for (const cb of f) cb(); };
const { LiveView } = await import("../web/js/live.js");

const fx = (name) => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

function fakeKey(pos) {
  const props = {}, classes = new Set();
  return {
    dataset: { pos: String(pos) }, props, classes, offsetWidth: 0,
    style: { setProperty: (k, v) => { props[k] = v; } },
    classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
  };
}

test("relatório 0xA0 preenche a tecla certa no desenho", () => {
  const base = fx("keymap-base.bin");
  const pos = 45;
  const key = fakeKey(pos);
  const state = { data: { layers: [base], travel: fx("travel.bin") }, keys: [{ pos }], selected: null };
  const live = new LiveView(state, { canvas: null, log() {} });
  live.enabled = true;
  live.bind({ querySelectorAll: () => [key] });
  assert.equal(key.props["--depth"], "0.000");

  const r = new Uint8Array(64);
  r.set([0xa0, base[pos * 3], base[pos * 3 + 1], base[pos * 3 + 2]]);
  r[6] = 0; r[7] = 100; // 2,00 mm
  r[9] = 1; r[15] = 200; // curso total 4,0 mm
  live.onReport(r);
  runFrame();

  assert.equal(key.props["--depth"], "0.500");
  assert.ok(key.classes.has("hot"), "2,00 mm passa da atuação de 1,50 mm");
  assert.ok(key.classes.has("live-on"));
});
