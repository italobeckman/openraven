import { t } from "./i18n.js";
// Decodificação dos bancos do Raven68 HE (formatos em NOTES.md).

export const LAYERS = 4;
export const LAYER_STRIDE = 0x200;
export const KEYMAP_SIZE = 384;   // 128 posições × 3 B
export const TRAVEL_SIZE = 1024;  // 128 posições × 8 B
export const COLOURS_SIZE = 384;  // 128 posições × 3 B
export const CONFIG_SIZE = 64;
export const POSITIONS = 128;

export const HID = {
  0x28: "Enter", 0x29: "Esc", 0x2a: "Backspace", 0x2b: "Tab", 0x2c: "Space", 0x2d: "-", 0x2e: "=",
  0x2f: "[", 0x30: "]", 0x31: "\\", 0x32: "#", 0x33: ";", 0x34: "'", 0x35: "`", 0x36: ",", 0x37: ".",
  0x38: "/", 0x39: "Caps", 0x46: "PrtSc", 0x47: "ScrLk", 0x48: "Pause", 0x49: "Ins", 0x4a: "Home",
  0x4b: "PgUp", 0x4c: "Del", 0x4d: "End", 0x4e: "PgDn", 0x4f: "→", 0x50: "←", 0x51: "↓", 0x52: "↑",
  0x53: "NumLk", 0x64: "\\|", 0x65: "Menu", 0x87: "Ro",
  0xe0: "LCtrl", 0xe1: "LShift", 0xe2: "LAlt", 0xe3: "LWin",
  0xe4: "RCtrl", 0xe5: "RShift", 0xe6: "RAlt", 0xe7: "RWin",
};
for (let i = 0; i < 26; i++) HID[0x04 + i] = String.fromCharCode(65 + i);
for (let i = 0; i < 10; i++) HID[0x1e + i] = String((i + 1) % 10);
for (let i = 0; i < 12; i++) HID[0x3a + i] = `F${i + 1}`;
for (let i = 0; i < 12; i++) HID[0x68 + i] = `F${i + 13}`;

export const CONSUMER = {
  0xb5: "⏭", 0xb6: "⏮", 0xb7: "⏹", 0xcd: "⏯", 0xe2: "Mute", 0xe9: "Vol+", 0xea: "Vol−",
  0x183: "Media", 0x18a: "Mail", 0x192: "Calc", 0x194: "Files", 0x221: "Search", 0x223: "Home",
  0x224: "Back", 0x225: "Fwd", 0x226: "Stop", 0x227: "Refresh", 0x22a: "Fav",
};

// Funções internas (tipo 0xF0) — tabela do OpenHelity (docs/protocol.md), mesma plataforma.
export const FUNCTIONS = {
  4: t("Modo Win"), 5: t("Modo Mac"), 6: "Win/Mac", 8: t("Reset ⚠"), 27: t("LED ind."), 28: t("LED ind.+"),
  46: t("Efeito+"), 47: t("Efeito−"), 48: t("Efeito"), 50: t("Brilho+"), 51: t("Brilho−"), 53: t("Luz off"),
  54: t("Veloc.+"), 55: t("Veloc.−"), 56: t("Veloc."), 60: t("Cor−"), 61: t("Cor+"), 62: t("Cor"),
  87: t("Site"), 160: "NKRO", 251: t("Perfil 3"), 252: t("Perfil 2"), 253: t("Perfil 1"), 254: t("Recalibrar"),
  2: t("Trava Win"),
};
export const FUNCTION_NOTES = {
  8: t("Restaura o padrão de fábrica ao segurar por 3 s."),
  254: t("Recalibração (código visto no layout Fn de fábrica)."),
  2: t("Rótulo provável (não documentado no OpenHelity)."),
};

const MOD_BITS =["LCtrl", "LShift", "LAlt", "LWin", "RCtrl", "RShift", "RAlt", "RWin"];

export const hidName = (code) => HID[code] ?? `0x${code.toString(16)}`;

/** Entrada de keymap `[tipo, c1, c2]` → { label, kind, raw }. */
export function describeEntry(tv, c1, c2) {
  const raw = [tv, c1, c2];
  if (tv === 0xff && c1 === 0xff && c2 === 0xff) return { label: "", kind: "empty", raw };
  if (tv === 0x10) {
    if (c1 === 0 && c2 === 0) return { label: "✕", kind: "disabled", raw };
    const mods = MOD_BITS.filter((_, i) => c1 & (1 << i));
    if (!c2) return { label: mods.join("+") || "?", kind: "modifier", raw };
    const key = hidName(c2);
    return { label: mods.length ? `${mods.join("+")}+${key}` : key, kind: "key", raw };
  }
  if (tv === 0x30) {
    const code = c1 | (c2 << 8);
    return { label: CONSUMER[code] ?? t("media {0}", [code.toString(16)]), kind: "media", raw };
  }
  if (tv === 0xf0) {
    if (c1 === 0xff) {
      // f0 ff N = vai para a camada N enquanto pressionada; a Fn comum é N = 1.
      return c2 === 0x01 ? { label: "Fn", kind: "fn", raw }
        : { label: `→ ${["Base", "Fn", "L2", "L3"][c2] ?? `L${c2}`}`, kind: "fn", raw, note: t("Muda para a camada {0} enquanto pressionada.", [c2]) };
    }
    return { label: FUNCTIONS[c1] ?? `ƒ${c1}`, kind: "function", raw, note: FUNCTION_NOTES[c1] };
  }
  if (tv === 0x90) return { label: "DKS", kind: "advanced", raw };
  if (tv === 0x91) return { label: "Toggle", kind: "advanced", raw };
  if (tv === 0x92) return { label: t("Mod-Tap ({0} ms)", [c2 * 10]), kind: "advanced", raw };
  if (tv === 0x93) return { label: t("Rappy Snappy"), kind: "advanced", raw };
  if (tv === 0x94) return { label: t("Snap Tap"), kind: "advanced", raw };
  if (tv === 0x70) return { label: t("Macro M{0}{1}", [c1 + 1, c2 > 1 ? ` ×${c2}` : ""]), kind: "advanced", raw };
  return { label: raw.map((b) => b.toString(16).padStart(2, "0")).join(" "), kind: "unknown", raw };
}

/** Código HID "de fábrica" de uma entrada, para casar com o `code` do layout. */
function factoryCode(tv, c1, c2) {
  if (tv === 0xf0 && c1 === 0xff && c2 === 0x01) return 0xff; // Fn
  if (tv !== 0x10) return null;
  if (c2) return c2;
  const bit = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => c1 === 1 << i);
  return bit === undefined ? null : 0xe0 + bit;
}

/**
 * Liga cada tecla do layout à sua posição na matriz, usando o keymap de fábrica
 * (cmd 0x07, camada 0) — é o que o driver oficial faz.
 */
export function mapPositions(layout, factoryLayer0) {
  const byCode = new Map();
  for (let pos = 0; pos < POSITIONS; pos++) {
    const [tv, c1, c2] = factoryLayer0.subarray(pos * 3, pos * 3 + 3);
    if (tv === undefined || (tv === 0xff && c1 === 0xff && c2 === 0xff)) break;
    const code = factoryCode(tv, c1, c2);
    if (code !== null && !byCode.has(code)) byCode.set(code, pos);
  }
  const unmatched = [];
  const keys = layout.keys.map((key) => {
    const pos = byCode.get(key.code);
    if (pos === undefined) unmatched.push(key.name);
    return { ...key, pos: pos ?? null };
  });
  return { keys, unmatched };
}

export function keymapEntry(layerBytes, pos) {
  const [tv, c1, c2] = layerBytes.subarray(pos * 3, pos * 3 + 3);
  return describeEntry(tv, c1, c2);
}

// Códigos de switch do firmware (byte 0, bits 0–3 do curso). NÃO são a posição na lista do driver.
// Todos confirmados por captura do driver oficial (captura 08). Não é a posição na lista do driver.
export const SWITCHES = {
  0: "Magnetic Orange",
  1: "Gateron Magnetic White",
  2: "Magnetic Jade",
  3: t("Light Breeze (padrão de fábrica)"),
  4: "Light Breeze V2",
  5: "GEON RAW HE",
  6: "TTC Magneto",
};
// Byte 1, bits 0–3 do curso — confirmado por captura: 0 = sem RT, 1 = Rapid Trigger, 2 = Full stroke.
export const MODES = [t("Sem Rapid Trigger"), t("Rapid Trigger"), t("Full stroke quick trigger")];
const PRECISION = [t("0,01 mm"), t("0,005 mm"), t("0,001 mm"), "?"];

const distance = (r, at) => ((r[at] | ((r[at + 1] & 1) << 8)) + 1) * 0.02;

/** Registro de 8 B do curso (cmd 0xA0). Unidade 0,02 mm — ver NOTES.md. */
export function decodeTravel(bank, pos) {
  const r = bank.subarray(pos * 8, pos * 8 + 8);
  return {
    raw: Array.from(r),
    switchType: r[0] & 0x0f,
    switchLabel: SWITCHES[r[0] & 0x0f] ?? t("código {0} (desconhecido)", [r[0] & 0x0f]),
    mode: r[1] & 0x0f,
    modeLabel: MODES[r[1] & 0x0f] ?? t("modo {0}", [r[1] & 0x0f]),
    priority: r[1] >> 4,
    actuation: distance(r, 2),
    rtPress: distance(r, 4),
    rtRelease: distance(r, 6),
    pressPrecision: PRECISION[(r[3] >> 3) & 3],
    releasePrecision: PRECISION[(r[3] >> 1) & 3],
    pressDeadzone: r[5] >> 1,
    releaseDeadzone: r[7] >> 1,
  };
}

/** Cor por tecla (cmd 0x0A), indexada pela posição na matriz (confirmado: WASD + setas). */
// Limites do editor. Passo de 0,02 mm confirmado no driver do Raven (valor ÷ 50,
// mínimo 1). Teto de atuação 2,86 mm medido pelo OpenHelity no firmware irmão.
export const TRAVEL_STEP_MM = 0.02;
export const LIMITS = {
  actuation: { min: 0.1, max: 2.86 },
  rt: { min: 0.02, max: 2.0 },
};

const toSteps = (mm) => Math.round(mm / TRAVEL_STEP_MM);

function putDistance(r, at, mm, { min, max }) {
  const clamped = Math.min(max, Math.max(min, mm));
  const stored = toSteps(clamped) - 1; // armazenado como passos − 1 (9 bits)
  r[at] = stored & 0xff;
  r[at + 1] = (r[at + 1] & 0xfe) | ((stored >> 8) & 1); // preserva os bits 1–7 (zona morta)
}

/**
 * Aplica `edit` ({ mode?, actuation?, rtPress?, rtRelease? } em mm) ao registro
 * da posição `pos` numa CÓPIA do banco. Bits não editados ficam como estavam.
 */
export function applyTravelEdit(bank, positions, edit) {
  const out = Uint8Array.from(bank);
  for (const pos of positions) {
    const r = out.subarray(pos * 8, pos * 8 + 8);
    if (edit.mode !== undefined) r[1] = (r[1] & 0xf0) | (edit.mode & 0x0f);
    if (edit.switchType !== undefined) r[0] = (r[0] & 0xf0) | (edit.switchType & 0x0f);
    if (edit.priority !== undefined) r[1] = (r[1] & 0x0f) | ((edit.priority & 0x0f) << 4); // prioridade do SOCD
    if (edit.actuation !== undefined) putDistance(r, 2, edit.actuation, LIMITS.actuation);
    if (edit.rtPress !== undefined) putDistance(r, 4, edit.rtPress, LIMITS.rt);
    if (edit.rtRelease !== undefined) putDistance(r, 6, edit.rtRelease, LIMITS.rt);
  }
  return out;
}

/** Posições cujo registro de 8 B difere entre dois bancos de curso. */
export function travelDiff(a, b) {
  const diff = [];
  for (let pos = 0; pos < POSITIONS; pos++) {
    for (let i = 0; i < 8; i++) if (a[pos * 8 + i] !== b[pos * 8 + i]) { diff.push(pos); break; }
  }
  return diff;
}

export function colourAt(bank, pos) {
  const [r, g, b] = bank.subarray(pos * 3, pos * 3 + 3);
  return `#${[r, g, b].map((v) => (v ?? 0).toString(16).padStart(2, "0")).join("")}`;
}

// ---------- config geral (cmd 05/06; o driver usa 32 B) — mapeamento CONFIRMADO no Raven por captura ----------
export const POLLING = { 1: "8000 Hz", 2: "4000 Hz", 3: "2000 Hz", 4: "1000 Hz" }; // byte 4 (fábrica 04)
export const DEBOUNCE = ["High", "Medium", "Low"];                               // byte 7, bits 5–7
export const CONFIG_WRITE_SIZE = 32;
const EFFECTS = {
  0: t("Cores por tecla"), 1: t("Espectro"), 2: t("Escada"), 3: t("Estático"), 4: t("Respiração"), 5: t("Cem flores"),
  6: t("Ondas"), 7: t("Ondas sobe-desce"), 8: t("Fonte"), 9: t("Galáxia"), 10: t("Rotação"), 11: t("Maré"),
  12: t("Ondas do mar"), 13: t("Ondulações"), 14: t("Ondulações fixas"), 15: t("Ponto único"), 16: t("Grade"),
  17: "Piano", 18: t("Luz corrente"), 19: t("Gotas"), 20: t("Estrelas"), 21: t("Fogos"), 22: t("Faixa de onda"),
  128: t("Ritmo musical"), 255: t("Desligado"),
};
const CONFIRMED_EFFECTS = new Set([...Array(23).keys(), 128, 255]); // todos confirmados por captura (2026-12-15)

export function configSettings(c) {
  return {
    polling: c[4],
    debounce: (c[7] >> 5) & 7,
    bottoming: !!(c[7] & 0x02),
    telemetry: !!(c[7] & 0x08),
    effect: c[8],
    brightness: c[9],
    speed: 5 - Math.min(4, c[10]),
  };
}

export const LIGHT_EFFECTS = Object.entries(EFFECTS).map(([code, name]) => [Number(code), name]);

/** Aplica { polling?, debounce?, bottoming?, effect?, brightness?, speed? } numa CÓPIA; os outros bits ficam. */
export function applyConfig(c, edit) {
  const out = Uint8Array.from(c);
  if (edit.effect !== undefined) out[8] = edit.effect & 0xff;
  if (edit.brightness !== undefined) out[9] = Math.max(0, Math.min(100, Math.round(edit.brightness)));
  if (edit.speed !== undefined) out[10] = 5 - Math.max(1, Math.min(5, Math.round(edit.speed))); // 5 = mais rápido = 00
  if (edit.polling !== undefined) out[4] = edit.polling;
  if (edit.debounce !== undefined) out[7] = (out[7] & 0x1f) | ((edit.debounce & 7) << 5);
  if (edit.bottoming !== undefined) out[7] = (out[7] & ~0x02) | (edit.bottoming ? 0x02 : 0);
  return out;
}

export function describeConfigChange(a, b) {
  const x = configSettings(a), y = configSettings(b), parts = [];
  if (x.polling !== y.polling) parts.push(t("polling {0} → {1}", [POLLING[x.polling] ?? x.polling, POLLING[y.polling] ?? y.polling]));
  if (x.debounce !== y.debounce) parts.push(t("debounce {0} → {1}", [DEBOUNCE[x.debounce] ?? x.debounce, DEBOUNCE[y.debounce] ?? y.debounce]));
  if (x.bottoming !== y.bottoming) parts.push(t("sempre disparar no fundo {0} → {1}", [x.bottoming ? t("sim") : t("não"), y.bottoming ? t("sim") : t("não")]));
  const fx = (v) => EFFECTS[v] ?? `#${v}`;
  if (x.effect !== y.effect) parts.push(t("luz {0} → {1}", [fx(x.effect), fx(y.effect)]));
  if (x.brightness !== y.brightness) parts.push(t("brilho {0}% → {1}%", [x.brightness, y.brightness]));
  if (x.speed !== y.speed) parts.push(t("velocidade {0} → {1}", [x.speed, y.speed]));
  return parts.join("; ");
}

/** Linhas de exibição. "(?)" = interpretação do HE30 ainda não verificada no Raven. */
export function decodeConfig(c) {
  const s = configSettings(c);
  const hexColour = `#${[c[14], c[15], c[16]].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  return [
    [t("Telemetria ao vivo (byte 7, bit 3)"), s.telemetry ? t("ligada") : t("desligada")],
    [t("Efeito (byte 8)"), `${EFFECTS[s.effect] ?? `#${s.effect}`}${CONFIRMED_EFFECTS.has(s.effect) ? "" : " (?)"}`],

    [t("Multicor (byte 12) (?)"), c[12] ? t("sim") : t("não")],
    [t("Cor principal (bytes 14–16) (?)"), hexColour],
  ];
}

// ---------- codificação de entradas do keymap (formato do codificador do driver, fn 0x429f80) ----------
export const entry = {
  key: (hid) => (hid >= 0xe0 && hid <= 0xe7 ? [0x10, 1 << (hid - 0xe0), 0x00] : [0x10, 0x00, hid]),
  media: (code) => [0x30, code & 0xff, (code >> 8) & 0xff],
  fn: () => [0xf0, 0xff, 0x01],
  func: (code) => [0xf0, code, 0x00],
  disabled: () => [0x10, 0x00, 0x00],
};

export function setEntry(layerBytes, pos, bytes) {
  const out = Uint8Array.from(layerBytes);
  out.set(bytes, pos * 3);
  return out;
}

export function keymapDiff(a, b) {
  const diff = [];
  for (let pos = 0; pos < POSITIONS; pos++) {
    const i = pos * 3;
    if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) diff.push(pos);
  }
  return diff;
}

/** Quantas teclas Fn existem numa camada (para não deixar a camada Fn inacessível). */
export function countFn(layerBytes) {
  let n = 0;
  for (let pos = 0; pos < POSITIONS; pos++) {
    const i = pos * 3;
    if (layerBytes[i] === 0xf0 && layerBytes[i + 1] === 0xff) n++;
  }
  return n;
}

/** Cor por tecla (cmd 0x0A/0x0B): 3 B RGB por posição da matriz. Devolve uma CÓPIA. */
export function applyColours(bank, positions, hex) {
  const out = Uint8Array.from(bank);
  const rgb = hex === null ? [0, 0, 0] : [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  for (const pos of positions) out.set(rgb, pos * 3);
  return out;
}

export function colourDiff(a, b) {
  const diff = [];
  for (let pos = 0; pos < POSITIONS; pos++) {
    const i = pos * 3;
    if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) diff.push(pos);
  }
  return diff;
}
