// Teclas avançadas (DKS, Toggle, Mod-Tap, Rappy Snappy, SOCD) e macros do Raven68 HE.
// Formatos confirmados por captura do driver oficial (NOTES.md, capturas 05–07).
//
// Entrada no keymap: 90 DKS · 91 Toggle · 92 Mod-Tap · 93 Rappy Snappy · 94 SOCD · 70 macro.
// Bancos (sempre a partir do endereço 0, perfil único):
//   DKS   A2/A3  1008 B = 42 slots × 24 B  (A2 @1008 já é o banco de pares!)
//   pares A4/A5   256 B = 42 slots × 6 B   (MT, RS e SOCD compartilham)
//   toggle A6/A7  128 B = 42 slots × 3 B
//   macros 0C/0D  tabela de 10 ponteiros u16 LE + registros de 4 B a partir de 64

import { t } from "./i18n.js";

export const SIZES = { dks: 1008, pairs: 256, toggle: 128, macros: 2048 };
export const SLOTS = { dks: 42, pairs: 42, toggle: 42, macros: 10 };
export const TYPE = { DKS: 0x90, TGL: 0x91, MT: 0x92, RS: 0x93, SOCD: 0x94, MACRO: 0x70 };
export const KIND_LABEL = { 0x90: "DKS", 0x91: "Toggle", 0x92: "Mod-Tap", 0x93: t("Rappy Snappy"), 0x94: t("Snap Tap"), 0x70: "Macro" };
const BANK_OF = { 0x90: "dks", 0x91: "toggle", 0x92: "pairs", 0x93: "pairs", 0x94: "pairs" };
const SLOT_SIZE = { dks: 24, pairs: 6, toggle: 3 };

const entryAt = (bank, pos) => [bank[pos * 3], bank[pos * 3 + 1], bank[pos * 3 + 2]];

/** Lista as teclas avançadas presentes nas camadas: [{ layer, pos, type, slot, arg }]. */
export function listAdvanced(layers) {
  const out = [];
  layers.forEach((bank, layer) => {
    for (let pos = 0; pos < 128; pos++) {
      const [tv, c1, c2] = entryAt(bank, pos);
      if (KIND_LABEL[tv]) out.push({ layer, pos, type: tv, slot: c1, arg: c2 });
    }
  });
  return out;
}

/** Menor slot livre de um banco, olhando as entradas de TODAS as camadas. */
export function freeSlot(layers, bankName, skip = []) {
  const used = new Set(skip);
  for (const a of listAdvanced(layers)) if (BANK_OF[a.type] === bankName) used.add(a.slot);
  for (let s = 0; s < SLOTS[bankName]; s++) if (!used.has(s)) return s;
  return -1;
}

export function readSlot(banks, bankName, slot) {
  const n = SLOT_SIZE[bankName];
  return banks[bankName].subarray(slot * n, slot * n + n);
}

export function writeSlot(banks, bankName, slot, bytes) {
  const out = Uint8Array.from(banks[bankName]);
  out.set(bytes, slot * SLOT_SIZE[bankName]);
  return out;
}

// ---------- DKS ----------
// Slot de 24 B: 4 pontos (0,1 mm) [pressiona 1, pressiona 2, solta 2, solta 1]
// + 4 × (entrada de keymap 3 B + estado u16 LE). Estado: grupo de 3 bits por evento k
// (bits 3k..3k+2): 1 = dispara, 2 = segura depois, 4 = segura até o próximo.
export const DKS_STEP_MM = 0.1;
export const DKS_EVENTS = [t("pressionar até P1"), t("pressionar até P2"), t("soltar até P2"), t("soltar até P1")];

export function decodeDks(slot) {
  const points = [0, 1, 2, 3].map((i) => slot[i] * DKS_STEP_MM);
  const actions = [0, 1, 2, 3].map((i) => {
    const o = 4 + i * 5;
    const entry = [slot[o], slot[o + 1], slot[o + 2]];
    const state = slot[o + 3] | (slot[o + 4] << 8);
    const taps = [0, 1, 2, 3].map((k) => !!((state >> (3 * k)) & 1));
    const hold = [0, 1, 2, 3].map((k) => !!((state >> (3 * k)) & 2));
    return { entry, state, taps, hold };
  });
  return { points, actions };
}

/**
 * Monta o slot. Cada ação: { entry:[3 B], fire:[4×bool] } — "fire" marca os eventos em que
 * a ação dispara; com hold = true ela fica segurada do primeiro evento marcado até o último.
 */
export function encodeDks({ points, actions }) {
  const out = new Uint8Array(24);
  points.forEach((mm, i) => { out[i] = Math.max(1, Math.min(40, Math.round(mm / DKS_STEP_MM))); });
  actions.forEach((a, i) => {
    const o = 4 + i * 5;
    const entry = a.entry ?? [0x10, 0x00, 0x00];
    out.set(entry, o);
    let state = 0;
    const marked = a.fire.map((f, k) => (f ? k : -1)).filter((k) => k >= 0);
    if (marked.length && a.hold && marked.length > 1) {
      const s = marked[0], r = marked[marked.length - 1];
      for (let k = s; k < r; k++) state |= (k < r - 1 ? 7 : 3) << (3 * k);
    } else for (const k of marked) state |= 1 << (3 * k);
    out[o + 3] = state & 0xff;
    out[o + 4] = (state >> 8) & 0xff;
  });
  return out;
}

// ---------- macros ----------
// Registro de 4 B: [atraso_lo, atraso_hi, flags, valor]; flags: bits 0–5 tipo (1 modificador,
// 2 tecla), bit 6 pressiona, bit 7 último registro. Modificador: valor = máscara de 1 bit.
export function decodeMacros(bank) {
  const out = [];
  for (let i = 0; i < SLOTS.macros; i++) {
    const ptr = bank[i * 2] | (bank[i * 2 + 1] << 8);
    const steps = [];
    if (ptr >= 64 && ptr < bank.length) {
      for (let o = ptr; o + 4 <= bank.length && steps.length < 256; o += 4) {
        const delay = bank[o] | (bank[o + 1] << 8), flags = bank[o + 2], value = bank[o + 3];
        if (!flags && !value && !delay) break;
        steps.push({ delay, kind: flags & 0x3f, down: !!(flags & 0x40), value });
        if (flags & 0x80) break;
      }
    }
    out.push({ steps });
  }
  return out;
}

/** Monta o banco como o driver: tabela, macros em sequência a partir de 64, vazias apontam para o fim. */
export function encodeMacros(macros, size = SIZES.macros) {
  const out = new Uint8Array(size);
  let o = 64;
  const ptrs = [];
  for (const m of macros) {
    if (!m.steps.length) { ptrs.push(null); continue; }
    ptrs.push(o);
    m.steps.forEach((s, i) => {
      if (o + 4 > size) throw new Error(t("macros grandes demais para a memória do teclado"));
      const flags = (s.kind & 0x3f) | (s.down ? 0x40 : 0) | (i === m.steps.length - 1 ? 0x80 : 0);
      out.set([s.delay & 0xff, (s.delay >> 8) & 0xff, flags, s.value], o);
      o += 4;
    });
  }
  ptrs.forEach((p, i) => { const v = p ?? o; out[i * 2] = v & 0xff; out[i * 2 + 1] = v >> 8; });
  return { bank: out, used: o };
}

// KeyboardEvent.code → [tipo, valor] (tipo 2 tecla HID, 1 modificador com máscara)
const MOD_CODES = { ControlLeft: 0, ShiftLeft: 1, AltLeft: 2, MetaLeft: 3, ControlRight: 4, ShiftRight: 5, AltRight: 6, MetaRight: 7 };
const CODE_HID = {
  Enter: 0x28, Escape: 0x29, Backspace: 0x2a, Tab: 0x2b, Space: 0x2c, Minus: 0x2d, Equal: 0x2e,
  BracketLeft: 0x2f, BracketRight: 0x30, Backslash: 0x31, Semicolon: 0x33, Quote: 0x34, Backquote: 0x35,
  Comma: 0x36, Period: 0x37, Slash: 0x38, CapsLock: 0x39, PrintScreen: 0x46, ScrollLock: 0x47, Pause: 0x48,
  Insert: 0x49, Home: 0x4a, PageUp: 0x4b, Delete: 0x4c, End: 0x4d, PageDown: 0x4e,
  ArrowRight: 0x4f, ArrowLeft: 0x50, ArrowDown: 0x51, ArrowUp: 0x52, IntlBackslash: 0x64, IntlRo: 0x87, ContextMenu: 0x65,
};
for (let i = 0; i < 26; i++) CODE_HID[`Key${String.fromCharCode(65 + i)}`] = 0x04 + i;
for (let i = 1; i <= 9; i++) CODE_HID[`Digit${i}`] = 0x1e + i - 1;
CODE_HID.Digit0 = 0x27;
for (let i = 1; i <= 12; i++) CODE_HID[`F${i}`] = 0x3a + i - 1;

export function stepFromCode(code) {
  if (code in MOD_CODES) return { kind: 1, value: 1 << MOD_CODES[code] };
  if (code in CODE_HID) return { kind: 2, value: CODE_HID[code] };
  return null;
}
