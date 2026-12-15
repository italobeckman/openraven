import { test } from "node:test";
import assert from "node:assert/strict";
import { platform, connectHelp, UDEV_COMMANDS } from "../web/js/help.js";

test("detecta o sistema pelo navegador", () => {
  assert.equal(platform({ userAgentData: { platform: "Linux" } }), "linux");
  assert.equal(platform({ platform: "Win32" }), "windows");
  assert.equal(platform({ platform: "MacIntel" }), "mac");
  assert.equal(platform({ userAgent: "Mozilla/5.0 (X11; CrOS x86_64)", platform: "Linux x86_64" }), "other");
});

test("no Linux, a ajuda traz a regra udev do fabricante 19f5", () => {
  const h = connectHelp("open", "linux");
  assert.equal(h.command, UDEV_COMMANDS);
  assert.match(h.command, /ATTRS\{idVendor\}=="19f5", TAG\+="uaccess"/);
});

test("no Windows não há comando, e sem resposta o conselho é fechar o driver oficial", () => {
  assert.equal(connectHelp("open", "windows").command, undefined);
  assert.match(connectHelp("read", "linux").steps[0], /driver oficial/);
});
