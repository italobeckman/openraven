// Travas de segurança da camada de comunicação (sem teclado: dispositivo falso).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Raven, FILTERS, matches } from "../web/js/hid.js";
import { t } from "../web/js/i18n.js";

const fakeDevice = () => ({ addEventListener() {}, opened: true, sendReport: async () => {}, vendorId: 0x19f5, productId: 0xfe20, collections: [{ usagePage: 1, usage: 0 }] });

test("checksum do pacote = soma dos bytes 4..63", () => {
  const p = Raven.packet(0xa0, 56, 0x38);
  assert.deepEqual(Array.from(p.subarray(0, 8)), [0x55, 0xa0, 0, (56 + 0x38) & 0xff, 56, 0x38, 0, 0]);
});

test("escrita desligada por padrão", async () => {
  await assert.rejects(new Raven(fakeDevice()).write(0x0b, 0, new Uint8Array(3)), /escrita desligada/);
});

test("comandos fora da lista são recusados", async () => {
  const r = new Raven(fakeDevice());
  r.enableWrites(true);
  await assert.rejects(r.write(0xee, 0, new Uint8Array(1)), /não é uma escrita permitida/);
  await assert.rejects(r.read(0x04, 0, 32), /não é uma leitura permitida/);
});

test("DKS nunca passa de 1008 B (pares e calibração ficam protegidos)", async () => {
  const r = new Raven(fakeDevice());
  r.enableWrites(true);
  await assert.rejects(r.write(0xa3, 0, new Uint8Array(1024)), /DKS limitado/);
  await assert.rejects(r.read(0xa2, 2048, 56), /DKS limitado/);
});

test("reset de fábrica exige escrita ligada e a palavra RESET", async () => {
  const r = new Raven(fakeDevice());
  await assert.rejects(r.factoryReset("RESET"), /não autorizado/);
  r.enableWrites(true);
  await assert.rejects(r.factoryReset("sim"), /não autorizado/);
});

test("filtros WebHID cobrem os três modelos do driver oficial", () => {
  assert.deepEqual(FILTERS.map((f) => f.productId), [0xfe20, 0xfed0, 0xfeb1]);
  assert.ok(matches(fakeDevice()));
  assert.ok(!matches({ ...fakeDevice(), productId: 0xfd50 }));
});

test("t() substitui parâmetros e devolve o texto-fonte sem dicionário", () => {
  assert.equal(t("Tecla {0}, camada {1}", ["Q", "Base"]), "Tecla Q, camada Base");
});
