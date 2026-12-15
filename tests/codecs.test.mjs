// Codecs do protocolo, conferidos contra dados reais lidos de um Raven68 HE (firmware Dec 26 2024).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  mapPositions, keymapEntry, decodeTravel, applyTravelEdit, travelDiff, entry, setEntry, keymapDiff, countFn,
  configSettings, applyConfig, SWITCHES, applyColours, colourDiff,
} from "../web/js/model.js";
import { decodeDks, encodeDks, decodeMacros, encodeMacros, freeSlot, listAdvanced, TYPE } from "../web/js/advanced.js";
import { decodeTelemetry } from "../web/js/live.js";

const fx = (name) => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const layout = JSON.parse(readFileSync(new URL("../web/layout/raven68.json", import.meta.url)));

test("o keymap de fábrica liga as 68 teclas do layout às posições da matriz", () => {
  const { keys, unmatched } = mapPositions(layout, fx("factory-keymap.bin").subarray(0, 384));
  assert.deepEqual(unmatched, []);
  assert.equal(keys.filter((k) => k.pos !== null).length, 68);
  assert.equal(keys.find((k) => k.name === "Q").pos, 0);
});

test("curso de fábrica: Magnetic White, Rapid Trigger, 1,50 mm e 0,10 mm", () => {
  const t = decodeTravel(fx("travel.bin"), 0);
  assert.equal(t.switchType, 1);
  assert.equal(SWITCHES[1], "Gateron Magnetic White");
  assert.equal(t.mode, 1);
  assert.equal(t.actuation.toFixed(2), "1.50");
  assert.equal(t.rtPress.toFixed(2), "0.10");
});

test("regravar os mesmos valores do curso não muda nenhum byte", () => {
  const tr = fx("travel.bin");
  const same = applyTravelEdit(tr, [0, 45], { actuation: 1.5, rtPress: 0.1, rtRelease: 0.1, mode: 1, switchType: 1 });
  assert.deepEqual(travelDiff(tr, same), []);
});

test("editar o curso só mexe nos campos pedidos e respeita os limites", () => {
  const tr = fx("travel.bin");
  const out = applyTravelEdit(tr, [45], { actuation: 9, priority: 2 });
  const t = decodeTravel(out, 45);
  assert.equal(t.actuation.toFixed(2), "2.86");
  assert.equal(t.priority, 2);
  assert.equal(t.rtPress.toFixed(2), "0.10");
  assert.deepEqual(travelDiff(tr, out), [45]);
});

test("o codificador do keymap reproduz o banco de fábrica", () => {
  const km = fx("keymap-base.bin");
  let rebuilt = km;
  for (let pos = 0; pos < 72; pos++) {
    const [t, c1, c2] = km.subarray(pos * 3, pos * 3 + 3);
    let b;
    if (t === 0x10 && c2) b = entry.key(c2);
    else if (t === 0x10 && c1) b = entry.key(0xe0 + Math.log2(c1));
    else if (t === 0xf0 && c1 === 0xff) b = entry.fn();
    else b = entry.disabled();
    rebuilt = setEntry(rebuilt, pos, b);
  }
  assert.deepEqual(keymapDiff(km, rebuilt), []);
  assert.equal(countFn(km), 1);
  assert.equal(keymapEntry(setEntry(km, 45, [0x94, 0, 10]), 45).kind, "advanced");
});

test("config: polling, debounce e luz sem tocar nos outros bytes", () => {
  const c = fx("config.bin");
  const out = applyConfig(c, { polling: 2, debounce: 1, bottoming: true, effect: 0x0d, brightness: 50, speed: 1 });
  assert.deepEqual(Array.from(out.subarray(4, 11)), [2, c[5], c[6], (c[7] & 0x1d) | 0x22, 0x0d, 50, 4]);
  for (const i of [0, 1, 2, 3, 11, 12, 13, 14, 15, 16, 24, 25]) assert.equal(out[i], c[i]);
  assert.equal(configSettings(out).speed, 1);
});

test("cor por tecla", () => {
  const col = fx("colours.bin");
  const out = applyColours(col, [45], "#ff0000");
  assert.deepEqual(Array.from(out.subarray(135, 138)), [255, 0, 0]);
  assert.deepEqual(colourDiff(col, out), [45]);
});

test("DKS: decodifica e recodifica o slot gravado pelo driver oficial", () => {
  const slot = fx("dks-slot.bin");
  const d = decodeDks(slot);
  assert.deepEqual(d.points.map((p) => p.toFixed(1)), ["1.0", "3.0", "3.0", "1.0"]);
  const re = encodeDks({ points: d.points, actions: [
    { entry: d.actions[0].entry, fire: [true, false, false, true], hold: true },
    { entry: d.actions[1].entry, fire: [false, false, true, false] },
    { entry: d.actions[2].entry, fire: [false, false, false, false] },
    { entry: d.actions[3].entry, fire: [false, false, false, false] },
  ] });
  assert.deepEqual(re, slot);
});

test("macros: decodifica e recodifica o banco gravado pelo driver oficial", () => {
  const bank = fx("macros.bin");
  const m = decodeMacros(bank);
  assert.equal(m[0].steps.length, 4);
  assert.deepEqual(m[0].steps[0], { delay: 122, kind: 2, down: true, value: 4 });
  const { bank: re, used } = encodeMacros(m, 256);
  assert.equal(used, 80);
  assert.deepEqual(re.subarray(0, 80), bank.subarray(0, 80));
});

test("slots livres consideram todas as camadas", () => {
  const km = setEntry(fx("keymap-base.bin"), 9, [TYPE.SOCD, 0, 10]);
  assert.equal(listAdvanced([km]).length, 1);
  assert.equal(freeSlot([km], "pairs"), 1);
  assert.equal(freeSlot([km], "toggle"), 0);
});

test("telemetria 0xA0: tecla, profundidade em 0,02 mm e direção", () => {
  const b = new Uint8Array(64);
  b.set([0xa0, 0x10, 0x00, 0x2a, 0x02, 0x62, 0x00, 182, 0x03, 0x01]);
  b[15] = 200;
  const t = decodeTelemetry(b);
  assert.equal(t.entry, "16,0,42");
  assert.equal(t.depth.toFixed(2), "3.64");
  assert.equal(t.max.toFixed(1), "4.0");
  assert.equal(t.dir, 1);
});
