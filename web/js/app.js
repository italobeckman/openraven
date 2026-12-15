import { t, fmtMm, applyI18n, setLang, LANGS, lang } from "./i18n.js";
import { Raven, CMD, WRITE, hexdump, matches as matchesRaven } from "./hid.js";
import { LiveView } from "./live.js";
import { createAdvUI } from "./adv-ui.js";
import { modelFor, modelStatus } from "./models.js";
import { connectHelp } from "./help.js";
import { SIZES, KIND_LABEL } from "./advanced.js";
import {
  LAYERS, LAYER_STRIDE, KEYMAP_SIZE, TRAVEL_SIZE, COLOURS_SIZE, CONFIG_SIZE, LIMITS, TRAVEL_STEP_MM,
  mapPositions, keymapEntry, decodeTravel, colourAt, decodeConfig, applyTravelEdit, travelDiff,
  POLLING, DEBOUNCE, CONFIG_WRITE_SIZE, configSettings, applyConfig, describeConfigChange, LIGHT_EFFECTS,
  CONSUMER, FUNCTIONS, SWITCHES, entry, setEntry, keymapDiff, countFn, applyColours, colourDiff,
} from "./model.js";

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const state = {
  layout: null,
  raven: null,
  data: null,           // bancos lidos do teclado
  keys: [],             // layout + posição na matriz
  section: "keys",      // keys | perf | light | config
  layer: 0,
  metric: "actuation",  // o que as teclas mostram em Desempenho
  selection: new Set(), // posições selecionadas
  anchor: null,         // âncora do Shift+clique
  selected: null,       // tecla em foco (último clique); null = modo ao vivo segue a última pressionada
  pendingTravel: null,
  pendingKeymap: {},
  pendingConfig: null,
  pendingColours: null,
  pendingAdv: {},      // dks | pairs | toggle | macros → banco editado
  edit: {},
  editBase: null,
  kmCategory: "letters",
  busy: false,
  onDisconnect: null,
};
const MULTI = new Set(["perf", "light", "adv"]); // seções com seleção múltipla
const LAYERED = new Set(["keys", "adv", "macros"]); // seções que usam a camada
const LAYER_NAMES = ["Base", "Fn", t("Camada 2"), t("Camada 3")];
let live = null;
let advUI = null;

// ---------- registro e estado ----------
function log(msg, kind = "") {
  const line = document.createElement("span");
  line.className = kind;
  line.textContent = `${new Date().toLocaleTimeString()}  ${msg}\n`;
  $("#log").prepend(line);
}

function setStatus(text, mode) {
  $("#status").textContent = text;
  $("#status-dot").dataset.mode = mode;
}

const mm = (v) => v.toFixed(2); // valor de <input>: sempre com ponto

const travelBank = () => state.pendingTravel ?? state.data.travel;
const keymapBank = (layer) => state.pendingKeymap[layer] ?? state.data.layers[layer];
const colourBank = () => state.pendingColours ?? state.data.colours;
const configBank = () => state.pendingConfig ?? state.data.config;
const configChanged = () => !!state.pendingConfig && state.pendingConfig.some((b, i) => b !== state.data.config[i]);
const hasPending = () => !!state.pendingTravel || Object.keys(state.pendingKeymap).length > 0
  || configChanged() || !!state.pendingColours || Object.keys(state.pendingAdv).length > 0;
const keyByPos = (pos) => state.keys.find((k) => k.pos === pos);
const realKeys = () => state.keys.filter((k) => k.pos !== null);

// ---------- leitura ----------
async function readAll() {
  setStatus(t("Lendo o teclado…"), "busy");
  await state.raven.session(() => readBanks(state.raven));
}

async function readBanks(r) {
  const firmware = await r.firmware();
  const factory = await r.read(CMD.FACTORY_KEYMAP, 0, KEYMAP_SIZE);
  const factoryFn = await r.read(CMD.FACTORY_KEYMAP, LAYER_STRIDE, KEYMAP_SIZE);
  const layers = [];
  for (let l = 0; l < LAYERS; l++) layers.push(await r.read(CMD.KEYMAP, l * LAYER_STRIDE, KEYMAP_SIZE));
  const travel = await r.read(CMD.TRAVEL, 0, TRAVEL_SIZE);
  const colours = await r.read(CMD.COLOURS, 0, COLOURS_SIZE);
  const config = await r.read(CMD.CONFIG, 0, CONFIG_SIZE);
  const adv = {
    dks: await r.read(CMD.DKS, 0, SIZES.dks),
    pairs: await r.read(CMD.PAIRS, 0, SIZES.pairs),
    toggle: await r.read(CMD.TOGGLE, 0, SIZES.toggle),
    macros: await r.read(CMD.MACROS, 0, SIZES.macros),
  };
  state.data = { firmware, factory, factoryFn, layers, travel, colours, config, adv, readAt: new Date() };
  state.pendingTravel = null;
  state.pendingKeymap = {};
  state.pendingConfig = null;
  state.pendingColours = null;
  state.pendingAdv = {};
  const { keys, unmatched } = mapPositions(state.layout, factory);
  state.keys = keys;
  if (unmatched.length) log(t("teclas sem posição na matriz: {0}", [unmatched.join(", ")]), "warn");
  else log(t("{0} teclas ligadas às posições da matriz", [keys.length]), "ok");
  const warn = state.model ? modelStatus(state.model) : "";
  setStatus(t("{0} conectado. Firmware {1}", [state.model?.name ?? "Raven", firmware]) + (warn ? ` (${warn})` : ""), warn ? "busy" : "on");
  live.syncFromConfig();
  renderAll();
}

async function connect(device) {
  let stage = "prepare";
  showConnectHelp(null);
  try {
    const model = modelFor(device.productId);
    if (model && model.layout !== state.model?.layout) {
      state.layout = await (await fetch(`layout/${model.layout}.json`)).json();
    }
    state.model = model;
    const raven = new Raven(device);
    raven.onLog = (m) => log(m);
    raven.onTelemetry = (b) => live.onReport(b);
    stage = "open";
    await raven.open();
    stage = "read";
    state.raven = raven;
    window.raven = raven; // para testes pelo console (a escrita continua desligada)
    log(t("conectado: {0}", [device.productName]), "ok");
    $("#reload").disabled = false;
    $("#export").disabled = false;
    $("#connect").hidden = true;
    await readAll();
  } catch (err) {
    setStatus(t("Erro ao conectar: {0}", [err.message]), "err");
    log(t("erro: {0}", [err.message]), "err");
    if (stage !== "prepare") showConnectHelp(stage);
    if (state.raven) { state.raven.close().catch(() => {}); state.raven = null; }
    $("#connect").hidden = false;
    $("#reload").disabled = true;
  }
}

/** Mostra (ou esconde, com null) as instruções para quando a conexão falha. */
function showConnectHelp(stage) {
  const box = $("#connect-help");
  if (!stage) { box.hidden = true; box.replaceChildren(); return; }
  const help = connectHelp(stage);
  const h = document.createElement("strong");
  h.textContent = help.title;
  const ol = document.createElement("ol");
  help.steps.forEach((step, i) => {
    const li = document.createElement("li");
    li.textContent = step;
    if (help.command && i === 0) {
      const pre = document.createElement("pre");
      pre.textContent = help.command;
      const copy = document.createElement("button");
      copy.textContent = t("Copiar comandos");
      copy.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(help.command); copy.textContent = t("Copiado"); } catch { copy.textContent = t("Selecione e copie à mão"); }
      });
      li.append(pre, copy);
    }
    ol.append(li);
  });
  box.replaceChildren(h, ol);
  box.hidden = false;
}

// ---------- teclado ----------
const SCALE_PAD = 8;

function fitBoard() {
  const frame = $("#board-frame");
  const w = state.layout.width + SCALE_PAD * 2, h = state.layout.height + SCALE_PAD * 2;
  const scale = Math.min(1, frame.clientWidth / (w + 2));
  frame.style.setProperty("--scale", scale.toFixed(4));
  frame.style.setProperty("--bh", h + 2);
}

function keyLabel(key) {
  const base = { label: key.name, sub: "", classes: [], kind: null, css: {} };
  if (!state.data || key.pos === null) return { ...base, classes: ["idle"] };
  const pos = key.pos;
  if (LAYERED.has(state.section)) {
    const current = keymapEntry(keymapBank(state.layer), pos);
    const factory = keymapEntry(state.layer === 1 ? state.data.factoryFn : state.data.factory, pos);
    const stored = keymapEntry(state.data.layers[state.layer], pos);
    const classes = [];
    if (current.raw.join() !== factory.raw.join()) classes.push("changed");
    if (stored.raw.join() !== current.raw.join()) classes.push("pending");
    const tag = advUI?.tagFor(pos);
    if (state.section !== "keys" && tag) classes.push("has-adv");
    return { ...base, label: state.section === "keys" || !tag ? (current.label || "·") : key.name, sub: state.section !== "keys" && tag ? tag : "", kind: state.section === "keys" ? current.kind : null, classes };
  }
  if (state.section === "perf") {
    const tv = decodeTravel(travelBank(), pos);
    const v = state.metric === "rt" ? tv.rtPress : tv.actuation;
    const classes = ["heat"];
    if (state.pendingTravel && travelDiff(state.data.travel, state.pendingTravel).includes(pos)) classes.push("pending");
    const sub = state.metric === "rt"
      ? (tv.mode === 0 ? t("sem RT") : t("soltar {0}", [fmtMm(tv.rtRelease)]))
      : (tv.mode === 0 ? key.name : tv.mode === 2 ? `${key.name} FS` : `${key.name} RT`);
    return { ...base, label: fmtMm(v), sub, classes, metricValue: v };
  }
  if (state.section === "light") {
    const colour = colourAt(colourBank(), pos);
    const classes = ["swatch"];
    if (state.pendingColours && colourDiff(state.data.colours, state.pendingColours).includes(pos)) classes.push("pending");
    return { ...base, classes, css: { "--swatch": colour }, swatch: colour !== "#000000" };
  }
  return base;
}

function renderBoard() {
  const board = $("#board");
  const w = state.layout.width + SCALE_PAD * 2, h = state.layout.height + SCALE_PAD * 2;
  board.style.setProperty("--w", w);
  board.style.setProperty("--h", h);
  board.replaceChildren();
  const keys = state.keys.length ? state.keys : state.layout.keys.map((k) => ({ ...k, pos: null }));
  const infos = keys.map(keyLabel);
  const values = infos.map((i) => i.metricValue).filter((v) => v !== undefined);
  const min = Math.min(...values), max = Math.max(...values);

  keys.forEach((key, idx) => {
    const info = infos[idx];
    const el = document.createElement("button");
    el.className = ["key", ...info.classes].join(" ");
    Object.assign(el.style, { left: `${key.x + SCALE_PAD}px`, top: `${key.y + SCALE_PAD}px`, width: `${key.w}px`, height: `${key.h}px` });
    for (const [k, v] of Object.entries(info.css)) el.style.setProperty(k, v);
    if (info.metricValue !== undefined) el.style.setProperty("--heat", (max > min ? (info.metricValue - min) / (max - min) : 0.5).toFixed(3));
    if (info.kind) el.dataset.kind = info.kind;
    el.title = key.name;
    if (key.pos !== null) {
      el.dataset.pos = key.pos;
      el.setAttribute("aria-pressed", String(state.selection.has(key.pos)));
    }
    if (state.selected && state.selected.pos === key.pos) el.classList.add("focus");
    if (state.justWritten?.has(key.pos)) el.classList.add("written");
    const fill = document.createElement("span"); fill.className = "depth-fill";
    const mark = document.createElement("span"); mark.className = "act-mark";
    const main = document.createElement("span"); main.className = "label"; main.textContent = info.label;
    const sub = document.createElement("span"); sub.className = "sub"; sub.textContent = info.sub;
    el.append(fill, mark, main, sub);
    if (info.swatch) { const bar = document.createElement("span"); bar.className = "swatch-bar"; el.append(bar); }
    board.append(el);
  });
  board.classList.toggle("show-act", state.section === "perf" && !!live?.enabled);
  state.justWritten = null;
  live?.bind(board);
  fitBoard();
}

// ---------- seleção ----------
function readingOrder() {
  return realKeys().slice().sort((a, b) => (a.y - b.y) || (a.x - b.x));
}

function selectOnly(pos) {
  state.selection = new Set(pos === null ? [] : [pos]);
  state.anchor = pos;
}

function selectRange(toPos) {
  const order = readingOrder().map((k) => k.pos);
  const a = order.indexOf(state.anchor ?? toPos), b = order.indexOf(toPos);
  const [lo, hi] = a < b ? [a, b] : [b, a];
  for (const pos of order.slice(lo, hi + 1)) state.selection.add(pos);
}

function clearSelection() {
  state.selection.clear();
  state.anchor = null;
  state.selected = null;
  state.edit = {};
  selectionChanged();
}

function selectionChanged() {
  syncEditorFromSelection();
  renderBoard();
  renderPane();
  renderSelectionBar();
  renderTech();
}

const GROUPS = {
  wasd: (k) => [0x1a, 0x04, 0x16, 0x07].includes(k.code),
  letters: (k) => k.code >= 0x04 && k.code <= 0x1d,
  numbers: (k) => k.code >= 0x1e && k.code <= 0x27,
  mods: (k) => (k.code >= 0xe0 && k.code <= 0xe7) || k.code === 0xff,
  arrows: (k) => k.code >= 0x4f && k.code <= 0x52,
  row: (k) => state.selected && k.row === state.selected.row,
};

function setupSelection() {
  const board = $("#board");
  let dragging = false;
  const keyAt = (x, y) => document.elementFromPoint(x, y)?.closest(".key[data-pos]");

  board.addEventListener("pointerdown", (e) => {
    const el = e.target.closest(".key[data-pos]");
    if (!el || !state.data || e.button !== 0) return;
    e.preventDefault();
    const key = keyByPos(Number(el.dataset.pos));
    state.selected = key;
    if (!MULTI.has(state.section)) {
      selectOnly(key.pos);
    } else if (e.shiftKey && state.anchor !== null) {
      selectRange(key.pos);
    } else if (e.ctrlKey || e.metaKey) {
      state.selection.has(key.pos) ? state.selection.delete(key.pos) : state.selection.add(key.pos);
      state.anchor = key.pos;
    } else {
      selectOnly(key.pos);
      dragging = true;
      board.setPointerCapture(e.pointerId);
    }
    selectionChanged();
  });
  board.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const el = keyAt(e.clientX, e.clientY);
    if (!el) return;
    const pos = Number(el.dataset.pos);
    if (!state.selection.has(pos)) {
      state.selection.add(pos);
      el.setAttribute("aria-pressed", "true");
      renderSelectionBar();
    }
  });
  const stop = () => { if (dragging) { dragging = false; selectionChanged(); } };
  board.addEventListener("pointerup", stop);
  board.addEventListener("pointercancel", stop);
  // Teclado: Enter/Espaço numa tecla em foco seleciona (o "click" sem ponteiro).
  board.addEventListener("click", (e) => {
    if (e.detail !== 0) return;
    const el = e.target.closest(".key[data-pos]");
    if (!el || !state.data) return;
    const key = keyByPos(Number(el.dataset.pos));
    state.selected = key;
    if (MULTI.has(state.section) && (e.ctrlKey || e.metaKey)) {
      state.selection.has(key.pos) ? state.selection.delete(key.pos) : state.selection.add(key.pos);
    } else selectOnly(key.pos);
    selectionChanged();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("#review").open && state.selection.size) clearSelection();
  });

  for (const b of $$("[data-sel]")) {
    b.addEventListener("click", () => {
      if (b.dataset.sel === "none") return clearSelection();
      const all = realKeys().map((k) => k.pos);
      state.selection = b.dataset.sel === "all"
        ? new Set(all)
        : new Set(all.filter((p) => !state.selection.has(p)));
      selectionChanged();
    });
  }
  for (const b of $$("[data-group]")) {
    b.addEventListener("click", () => {
      const test = GROUPS[b.dataset.group];
      const picked = realKeys().filter(test).map((k) => k.pos);
      if (!picked.length) return;
      state.selection = new Set(picked);
      state.anchor = picked[0];
      selectionChanged();
    });
  }
}

function renderSelectionBar() {
  const bar = $("#selection-bar");
  bar.hidden = !MULTI.has(state.section) || !state.data;
  const n = state.selection.size;
  $("#sel-count").textContent = n ? t("{0} de {1} teclas selecionadas", [n, realKeys().length]) : t("Nenhuma tecla selecionada");
  $("[data-group=row]").disabled = !state.selected;
  const hints = {
    keys: t("Clique numa tecla para mudar o que ela faz. Laranja: diferente da fábrica. Tracejado: ainda não gravado."),
    perf: t("Clique seleciona, Ctrl+clique adiciona ou tira, Shift+clique pega um intervalo, arrastar pinta. Esc limpa."),
    light: t("Selecione teclas para pintar a cor delas. Arraste para pintar várias de uma vez."),
    adv: t("Selecione a tecla (ou as duas teclas, no Snap Tap e no Rappy Snappy) e escolha o tipo no painel."),
    macros: t("Grave uma macro no painel e depois selecione a tecla que vai dispará-la."),
    config: t("Configurações que valem para o teclado todo."),
  };
  $("#hint").textContent = state.data ? hints[state.section] : t("Conecte o teclado para começar.");
}

// ---------- seções ----------
function setSection(name) {
  state.section = name;
  for (const b of $$("#sections button")) {
    if (b.dataset.section === name) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  }
  for (const p of $$(".pane")) p.hidden = p.dataset.pane !== name;
  $("#layers").hidden = !LAYERED.has(name);
  if (name !== "macros") advUI?.stopRecording();
  $("#metric").hidden = name !== "perf";
  if (!MULTI.has(name) && state.selection.size > 1) selectOnly(state.selected?.pos ?? null);
  state.edit = {};
  selectionChanged();
}

function renderPane() {
  if (!state.data) return;
  if (state.section === "keys") renderKeymapPane();
  if (state.section === "perf") renderPerfPane();
  if (state.section === "light") renderLightPane();
  if (state.section === "adv") advUI.render();
  if (state.section === "macros") advUI.renderMacros();
  if (state.section === "config") renderConfigPane();
  renderPendingBar();
}

// ---------- Teclas (keymap) ----------
const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const KM_CATEGORIES = {
  letters: { label: t("Letras"), items: () => span(0x04, 0x1d).map((c) => ["key", c]) },
  numbers: { label: t("Números e símbolos"), items: () => [...span(0x1e, 0x27), ...span(0x2d, 0x38), 0x64, 0x87].map((c) => ["key", c]) },
  fkeys: { label: t("F1 a F24"), items: () => [...span(0x3a, 0x45), ...span(0x68, 0x73)].map((c) => ["key", c]) },
  nav: { label: t("Navegação e edição"), items: () => [0x28, 0x29, 0x2a, 0x2b, 0x2c, 0x39, ...span(0x46, 0x52), 0x53, 0x65].map((c) => ["key", c]) },
  mods: { label: t("Modificadores"), items: () => span(0xe0, 0xe7).map((c) => ["key", c]) },
  media: { label: t("Mídia"), items: () => Object.keys(CONSUMER).map((c) => ["media", Number(c)]) },
  board: { label: t("Funções do teclado"), items: () => [["fn", 0], ...Object.keys(FUNCTIONS).map(Number).filter((c) => c !== 8).map((c) => ["func", c])] },
};
const optionBytes = ([kind, code]) => kind === "key" ? entry.key(code) : kind === "media" ? entry.media(code) : kind === "fn" ? entry.fn() : entry.func(code);

function setupKeymapPane() {
  const sel = $("#km-cat");
  for (const [id, cat] of Object.entries(KM_CATEGORIES)) sel.add(new Option(cat.label, id));
  sel.addEventListener("change", () => { state.kmCategory = sel.value; renderKeymapPane(); });
  $("#km-disable").addEventListener("click", () => stageKeymap(entry.disabled()));
  $("#km-factory").addEventListener("click", () => {
    const src = state.layer === 1 ? state.data.factoryFn : state.layer === 0 ? state.data.factory : null;
    if (src && state.selected) stageKeymap(Array.from(src.subarray(state.selected.pos * 3, state.selected.pos * 3 + 3)));
  });
  $("#km-revert").addEventListener("click", () => {
    if (state.selected) stageKeymap(Array.from(state.data.layers[state.layer].subarray(state.selected.pos * 3, state.selected.pos * 3 + 3)));
  });
}

function stageKeymap(bytes) {
  const key = state.selected;
  if (!key) return;
  const next = setEntry(keymapBank(state.layer), key.pos, bytes);
  if (state.layer === 0 && countFn(next) === 0) {
    log(t("bloqueado: a camada Base precisa de pelo menos uma tecla Fn, senão a camada Fn fica inacessível"), "warn");
    $("#km-note").hidden = false;
    $("#km-note").textContent = t("A camada Base precisa de pelo menos uma tecla Fn. Sem ela, a camada Fn fica inacessível.");
    return;
  }
  if (keymapDiff(state.data.layers[state.layer], next).length) state.pendingKeymap[state.layer] = next;
  else delete state.pendingKeymap[state.layer];
  renderBoard(); renderKeymapPane(); renderPendingBar();
}

function renderKeymapPane() {
  const key = state.selected;
  const has = !!key;
  $("#km-empty").hidden = has;
  $("#km-editor").hidden = !has;
  if (!has) return;
  const current = keymapEntry(keymapBank(state.layer), key.pos);
  const stored = keymapEntry(state.data.layers[state.layer], key.pos);
  const factorySrc = state.layer === 1 ? state.data.factoryFn : state.layer === 0 ? state.data.factory : null;
  const factory = factorySrc ? keymapEntry(factorySrc, key.pos) : null;
  $("#km-title").textContent = t("Tecla {0}, camada {1}", [key.name, LAYER_NAMES[state.layer]]);
  $("#km-current").textContent = current.label || t("sem função");
  $("#km-stored").textContent = stored.label || t("sem função");
  $("#km-factory-label").textContent = factory ? (factory.label || t("sem função")) : t("não se aplica a esta camada");
  $("#km-factory").hidden = !factory;
  const note = current.note ?? (factory?.note && current.raw.join() === factory.raw.join() ? factory.note : null);
  $("#km-note").hidden = !note;
  if (note) $("#km-note").textContent = note;
  $("#km-cat").value = state.kmCategory;
  const grid = $("#km-options");
  grid.replaceChildren();
  for (const opt of KM_CATEGORIES[state.kmCategory].items()) {
    const bytes = optionBytes(opt);
    const info = keymapEntry(Uint8Array.from(bytes), 0);
    const b = document.createElement("button");
    b.className = "opt";
    b.textContent = info.label;
    b.dataset.kind = info.kind;
    if (bytes.join() === current.raw.join()) b.classList.add("active");
    if (info.note) b.title = info.note;
    b.addEventListener("click", () => stageKeymap(bytes));
    grid.append(b);
  }
}

// ---------- Desempenho (curso / RT) ----------
const FIELDS = {
  actuation: { input: "#ed-act", range: "#ed-act-range", limits: LIMITS.actuation },
  rtPress: { input: "#ed-rtp", range: "#ed-rtp-range", limits: LIMITS.rt },
  rtRelease: { input: "#ed-rtr", range: "#ed-rtr-range", limits: LIMITS.rt },
};

function setupPerfPane() {
  for (const [name, f] of Object.entries(FIELDS)) {
    for (const sel of [f.input, f.range]) {
      const el = $(sel);
      el.min = f.limits.min; el.max = f.limits.max; el.step = TRAVEL_STEP_MM;
      el.addEventListener("input", () => setField(name, Number(el.value), sel));
    }
  }
  for (const btn of $$("#ed-mode button")) {
    btn.addEventListener("click", () => { state.edit.mode = Number(btn.dataset.mode); renderPerfPane(); });
  }
  $("#ed-same").addEventListener("change", () => {
    if ($("#ed-same").checked && state.edit.rtPress !== undefined) setField("rtPress", state.edit.rtPress);
  });
  for (const [code, name] of Object.entries(SWITCHES)) $("#ed-switch").add(new Option(name, code));
  $("#ed-switch").addEventListener("change", (e) => { state.edit.switchType = Number(e.target.value); renderPerfPane(); });
  $("#ed-apply").addEventListener("click", applyEdit);
  $("#ed-reset").addEventListener("click", () => { state.edit = {}; renderPerfPane(); });
}

function setField(name, value, source) {
  const { limits } = FIELDS[name];
  const v = Math.min(limits.max, Math.max(limits.min, Math.round(value / TRAVEL_STEP_MM) * TRAVEL_STEP_MM));
  state.edit[name] = v;
  if ($("#ed-same").checked && (name === "rtPress" || name === "rtRelease")) { state.edit.rtPress = v; state.edit.rtRelease = v; }
  renderPerfPane(source);
}

function syncEditorFromSelection() {
  const first = state.selected && state.selection.has(state.selected.pos) ? state.selected.pos : [...state.selection][0];
  state.editBase = first === undefined || !state.data ? null : decodeTravel(travelBank(), first);
}

function renderPerfPane(activeSource) {
  const n = state.selection.size;
  $("#perf-empty").hidden = n > 0;
  $("#editor").hidden = n === 0;
  if (!n) return;
  const base = state.editBase;
  const value = (name) => state.edit[name] ?? base?.[name];
  const names = [...state.selection].map((p) => keyByPos(p)?.name).filter(Boolean);
  $("#ed-title").textContent = n === 1 ? t("Tecla {0}", [names[0]]) : t("{0} teclas", [n]);
  for (const [name, f] of Object.entries(FIELDS)) {
    const v = value(name);
    for (const sel of [f.input, f.range]) if (sel !== activeSource && v !== undefined) $(sel).value = mm(v);
    $(`[data-field="${name}"]`).classList.toggle("touched", state.edit[name] !== undefined);
  }
  $("#ed-switch").value = String(value("switchType") ?? 1);
  $("[data-field=switchType]").classList.toggle("touched", state.edit.switchType !== undefined);
  const mode = value("mode");
  for (const btn of $$("#ed-mode button")) btn.classList.toggle("active", Number(btn.dataset.mode) === mode);
  $("[data-field=mode]").classList.toggle("touched", state.edit.mode !== undefined);
  $("#ed-rt").classList.toggle("dim", mode === 0);
  const touched = Object.keys(state.edit).length;
  $("#ed-apply").disabled = !touched;
  $("#ed-apply").textContent = !touched ? t("Aplicar às selecionadas") : n === 1 ? t("Aplicar a 1 tecla") : t("Aplicar a {0} teclas", [n]);
  $("#ed-reset").disabled = !touched;
  drawTravel({ mode, actuation: value("actuation"), rtPress: value("rtPress"), rtRelease: value("rtRelease") });
}

/** Vista lateral do curso: 0 mm à esquerda (tecla solta) até 4 mm (fundo). */
function drawTravel({ mode, actuation, rtPress, rtRelease }) {
  const svg = $("#travel-diagram");
  const MAX = 4, x0 = 14, x1 = 306, X = (v) => x0 + (Math.min(Math.max(v, 0), MAX) / MAX) * (x1 - x0);
  const ns = "http://www.w3.org/2000/svg";
  const el = (tag, attrs, text) => {
    const n = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text !== undefined) n.textContent = text;
    return n;
  };
  svg.replaceChildren();
  svg.append(el("rect", { class: "rail", x: x0, y: 44, width: x1 - x0, height: 14, rx: 3 }));
  for (let v = 0; v <= MAX; v++) {
    svg.append(el("line", { x1: X(v), x2: X(v), y1: 58, y2: 63, stroke: "currentColor", opacity: 0.4 }));
    svg.append(el("text", { x: X(v), y: 76, "text-anchor": "middle" }, `${v} mm`));
  }
  if (actuation !== undefined) {
    svg.append(el("rect", { class: "cap", x: x0, y: 36, width: Math.max(2, X(actuation) - x0), height: 30, rx: 4, opacity: 0.55 }));
    svg.append(el("line", { class: "act", x1: X(actuation), x2: X(actuation), y1: 26, y2: 70 }));
    svg.append(el("text", { class: "act-t", x: X(actuation), y: 18, "text-anchor": "middle" }, t("aciona em {0} mm", [fmtMm(actuation)])));
  }
  if (mode === 0) {
    svg.append(el("text", { x: x0, y: 104 }, t("Rapid Trigger desligado: a tecla solta ao voltar acima do ponto de atuação.")));
  } else if (rtPress !== undefined && rtRelease !== undefined) {
    const a = actuation ?? 0;
    svg.append(el("rect", { class: "rt", x: X(Math.max(0, a - rtRelease)), y: 88, width: Math.max(2, X(a) - X(Math.max(0, a - rtRelease))), height: 8 }));
    svg.append(el("rect", { class: "rt", x: X(a), y: 88, width: Math.max(2, X(a + rtPress) - X(a)), height: 8 }));
    const rtText = t("Solta ao subir {0} mm; aciona de novo ao descer {1} mm.", [fmtMm(rtRelease), fmtMm(rtPress)]);
    const fsText = t("Full stroke: vale em todo o curso.");
    svg.append(el("text", { class: "rt-t", x: x0, y: 112 }, mode === 2 ? `${fsText} ${rtText}` : rtText));
  }
}

function applyEdit() {
  if (!state.selection.size || !Object.keys(state.edit).length) return;
  const next = applyTravelEdit(travelBank(), [...state.selection], state.edit);
  state.pendingTravel = travelDiff(state.data.travel, next).length ? next : null;
  log(t("ajuste aplicado a {0} tecla(s), ainda não gravado", [state.selection.size]));
  state.edit = {};
  syncEditorFromSelection();
  renderBoard(); renderPerfPane(); renderPendingBar();
}

// ---------- Luz ----------
function stageConfig(edit) {
  if (!state.data) return;
  const next = applyConfig(configBank(), edit);
  state.pendingConfig = next.some((b, i) => b !== state.data.config[i]) ? next : null;
  renderPane();
}

function setupLightPane() {
  const box = $("#lt-effects");
  for (const [code, name] of LIGHT_EFFECTS.filter(([c]) => c !== 255)) {
    const b = document.createElement("button");
    b.setAttribute("role", "radio");
    b.dataset.effect = code;
    b.textContent = name;
    b.addEventListener("click", () => stageConfig({ effect: code }));
    box.append(b);
  }
  $("#lt-on").addEventListener("change", (e) => {
    const lastOn = Number(localStorage.getItem("raven68he:last-effect") ?? 6);
    stageConfig({ effect: e.target.checked ? lastOn : 255 });
  });
  $("#lt-brightness").addEventListener("input", (e) => stageConfig({ brightness: Number(e.target.value) }));
  $("#lt-speed").addEventListener("input", (e) => stageConfig({ speed: Number(e.target.value) }));
  const paint = (hex) => {
    if (!state.selection.size) return;
    const next = applyColours(colourBank(), [...state.selection], hex);
    state.pendingColours = colourDiff(state.data.colours, next).length ? next : null;
    renderBoard(); renderPendingBar();
  };
  $("#lt-colour-apply").addEventListener("click", () => paint($("#lt-colour").value));
  $("#lt-colour-off").addEventListener("click", () => paint(null));
}

function renderLightPane() {
  const base = configSettings(state.data.config), cur = configSettings(configBank());
  if (cur.effect !== 255) localStorage.setItem("raven68he:last-effect", String(cur.effect));
  $("#lt-on").checked = cur.effect !== 255;
  for (const b of $$("#lt-effects button")) {
    const code = Number(b.dataset.effect);
    b.setAttribute("aria-checked", String(code === cur.effect));
    b.classList.toggle("pending-mark", code === cur.effect && cur.effect !== base.effect);
  }
  $("#lt-effects").classList.toggle("dim", cur.effect === 255);
  $("#lt-brightness").value = cur.brightness;
  $("#lt-brightness-v").textContent = `${cur.brightness}%`;
  $("#lt-speed").value = cur.speed;
  $("#lt-speed-v").textContent = t("{0} de 5", [cur.speed]);
  const n = state.selection.size;
  $("#lt-colour-apply").disabled = !n;
  $("#lt-colour-off").disabled = !n;
  $("#lt-colour-apply").textContent = !n ? t("Pintar selecionadas") : n === 1 ? t("Pintar 1 tecla") : t("Pintar {0} teclas", [n]);
  $("#lt-colour-hint").textContent = cur.effect === 0
    ? t("O efeito atual mostra estas cores. Selecione teclas e escolha a cor.")
    : t("Estas cores só aparecem com o efeito “Cores por tecla”. Dá para editar mesmo assim.");
}

// ---------- Configuração ----------
function setupConfigPane() {
  const fill = (sel, options) => { const el = $(sel); for (const [v, label] of options) el.add(new Option(label, v)); };
  fill("#cfg-polling", Object.entries(POLLING));
  fill("#cfg-debounce", DEBOUNCE.map((l, i) => [i, l]));
  $("#cfg-polling").addEventListener("change", (e) => stageConfig({ polling: Number(e.target.value) }));
  $("#cfg-debounce").addEventListener("change", (e) => stageConfig({ debounce: Number(e.target.value) }));
  $("#cfg-bottoming").addEventListener("change", (e) => stageConfig({ bottoming: e.target.checked }));
}

function renderConfigPane() {
  listAutoBackups();
  const base = configSettings(state.data.config), cur = configSettings(configBank());
  $("#cfg-polling").value = String(cur.polling);
  $("#cfg-debounce").value = String(cur.debounce);
  $("#cfg-bottoming").checked = cur.bottoming;
  $("#cfg-polling").closest(".field").classList.toggle("touched", cur.polling !== base.polling);
  $("#cfg-debounce").closest(".field").classList.toggle("touched", cur.debounce !== base.debounce);
  const d = state.raven?.device;
  kv($("#device-info"), [
    [t("Produto"), d?.productName ?? "—"],
    ["Firmware", state.data.firmware],
    ["Switch", decodeTravel(state.data.travel, realKeys()[0].pos).switchLabel],
    [t("Lido em"), state.data.readAt.toLocaleString()],
  ]);
}

// ---------- detalhes técnicos ----------
function kv(dl, rows) {
  dl.replaceChildren();
  for (const [k, v] of rows) {
    const dt = document.createElement("dt"); dt.textContent = k;
    const dd = document.createElement("dd"); dd.textContent = v;
    dl.append(dt, dd);
  }
}

function renderTech() {
  if (!state.data) return;
  const key = state.selected;
  if (key) {
    const tv = decodeTravel(state.data.travel, key.pos);
    kv($("#tech-key"), [
      [t("Tecla"), key.name],
      [t("Posição na matriz"), String(key.pos)],
      [t("Linha e coluna"), `${key.row}, ${key.col}`],
      [t("Camadas"), state.data.layers.map((b, i) => `${LAYER_NAMES[i]}: ${keymapEntry(b, key.pos).label || t("nada")}`).join("; ")],
      ["Switch", tv.switchLabel],
      [t("Precisão"), t("pressionar {0}, soltar {1}", [tv.pressPrecision, tv.releasePrecision])],
      [t("Zona morta"), t("pressionar {0}, soltar {1}", [tv.pressDeadzone, tv.releaseDeadzone])],
      [t("Cor gravada"), colourAt(state.data.colours, key.pos)],
      [t("Bytes do curso"), hexdump(tv.raw)],
    ]);
  } else kv($("#tech-key"), [[t("Tecla"), t("Selecione uma tecla.")]]);
  kv($("#tech-config"), [...decodeConfig(state.data.config), [t("Bytes 0 a 31"), hexdump(state.data.config.subarray(0, 32))]]);
}

// ---------- pendências, revisão e gravação ----------
function pendingSummary() {
  const travel = state.pendingTravel ? travelDiff(state.data.travel, state.pendingTravel) : [];
  const keymap = Object.entries(state.pendingKeymap).map(([layer, bank]) => [Number(layer), keymapDiff(state.data.layers[layer], bank)]);
  const colours = state.pendingColours ? colourDiff(state.data.colours, state.pendingColours) : [];
  const config = configChanged();
  const adv = Object.keys(state.pendingAdv);
  const total = travel.length + keymap.reduce((n, [, d]) => n + d.length, 0) + colours.length + (config ? 1 : 0) + adv.length;
  return { travel, keymap, colours, config, adv, total };
}

function renderPendingBar() {
  if (!state.data) { $("#pending").hidden = true; return; }
  const { total } = pendingSummary();
  $("#pending").hidden = !total;
  $("#pending-text").textContent = total === 1 ? t("1 alteração ainda não gravada no teclado") : t("{0} alterações ainda não gravadas no teclado", [total]);
}

function describeTravelChange(before, after) {
  const parts = [];
  if (before.mode !== after.mode) parts.push(t("modo {0} → {1}", [before.modeLabel, after.modeLabel]));
  if (before.actuation !== after.actuation) parts.push(t("atuação {0} → {1} mm", [fmtMm(before.actuation), fmtMm(after.actuation)]));
  if (before.rtPress !== after.rtPress) parts.push(t("pressionar {0} → {1} mm", [fmtMm(before.rtPress), fmtMm(after.rtPress)]));
  if (before.rtRelease !== after.rtRelease) parts.push(t("soltar {0} → {1} mm", [fmtMm(before.rtRelease), fmtMm(after.rtRelease)]));
  if (before.priority !== after.priority) parts.push(t("prioridade do Snap Tap {0} → {1}", [before.priority, after.priority]));
  if (before.switchType !== after.switchType) parts.push(t("switch {0} → {1}", [before.switchLabel, after.switchLabel]));
  return parts.join("; ");
}

function openReview() {
  const { travel, keymap, colours, config, adv } = pendingSummary();
  const list = $("#review-list");
  list.replaceChildren();
  const item = (label, text) => {
    const li = document.createElement("li");
    const b = document.createElement("strong"); b.textContent = label;
    li.append(b, ` ${text}`);
    list.append(li);
  };
  for (const pos of travel) item(keyByPos(pos)?.name ?? t("pos {0}", [pos]), describeTravelChange(decodeTravel(state.data.travel, pos), decodeTravel(state.pendingTravel, pos)));
  for (const [layer, diff] of keymap) for (const pos of diff) {
    item(`${keyByPos(pos)?.name ?? `pos ${pos}`} (${LAYER_NAMES[layer]})`,
      `${keymapEntry(state.data.layers[layer], pos).label || t("nada")} → ${keymapEntry(state.pendingKeymap[layer], pos).label || t("nada")}`);
  }
  if (colours.length) item("Cores", `${colours.length}: ${colours.slice(0, 8).map((p) => keyByPos(p)?.name).join(", ")}${colours.length > 8 ? "…" : ""}`);
  if (config) item("Configuração", describeConfigChange(state.data.config, state.pendingConfig));
  const ADV_NAMES = { dks: "DKS", pairs: t("Mod-Tap, Snap Tap e Rappy Snappy"), toggle: "Toggle", macros: "Macros" };
  for (const name of adv) item("Banco", ADV_NAMES[name]);
  $("#review-progress").hidden = true;
  $("#review-confirm").disabled = false;
  $("#review").showModal();
}

function backupJson() {
  const d = state.data;
  const b64 = (u8) => btoa(String.fromCharCode(...u8));
  return {
    format: "raven68he-backup/2", device: "19f5:fe20", firmware: d.firmware, readAt: d.readAt.toISOString(),
    banks: { config: b64(d.config), factoryKeymap: [b64(d.factory), b64(d.factoryFn)], keymap: d.layers.map(b64), travel: b64(d.travel), colours: b64(d.colours),
      dks: b64(d.adv.dks), pairs: b64(d.adv.pairs), toggle: b64(d.adv.toggle), macros: b64(d.adv.macros) },
  };
}

function saveLocalBackup(reason) {
  const key = `raven68he:backup:${new Date().toISOString()}`;
  localStorage.setItem(key, JSON.stringify({ reason, ...backupJson() }));
  log(t("backup automático salvo no navegador ({0})", [key]), "ok");
}

async function writeConfig(r) {
  const expected = Uint8Array.from(state.pendingConfig.subarray(0, CONFIG_WRITE_SIZE));
  expected[7] = (expected[7] & ~0x08) | (state.data.config[7] & 0x08); // não mexe na telemetria
  const pollingChanged = expected[4] !== state.data.config[4];
  if (!pollingChanged) {
    const stored = await r.write(WRITE.CONFIG, 0, expected);
    state.data.config.set(stored, 0);
    state.pendingConfig = null;
    log(t("configuração gravada e conferida"), "ok");
    return;
  }
  const gone = new Promise((resolve) => { state.onDisconnect = resolve; });
  const startedAt = Date.now();
  await Promise.race([r.write(WRITE.CONFIG, 0, expected).catch(() => {}), gone]);
  log(t("polling alterado: o teclado está reconectando"), "warn");
  const reread = () => state.raven && state.data && state.data.readAt.getTime() > startedAt;
  for (let i = 0; i < 60 && !reread(); i++) await new Promise((res) => setTimeout(res, 250));
  if (!state.raven) throw new Error(t("o teclado não reconectou em 15 s. Reconecte o cabo e clique em Reler do teclado"));
  const bad = state.data.config.subarray(0, CONFIG_WRITE_SIZE).findIndex((b, i) => b !== expected[i]);
  if (bad >= 0) throw new Error(t("a configuração não confere depois de reconectar (byte {0})", [bad]));
  log(t("configuração gravada; teclado reconectado e conferido"), "ok");
}

async function writePending() {
  if (state.busy || !hasPending()) return;
  state.busy = true;
  const r = state.raven, confirm = $("#review-confirm"), progress = $("#review-progress");
  confirm.disabled = true;
  progress.hidden = false;
  setStatus(t("Gravando no teclado…"), "busy");
  const t0 = performance.now();
  try {
    saveLocalBackup(t("antes de gravar alterações"));
    r.enableWrites(true);
    const jobs = [];
    const ADV_WRITE = { dks: WRITE.DKS, pairs: WRITE.PAIRS, toggle: WRITE.TOGGLE, macros: WRITE.MACROS };
    for (const [name, bank] of Object.entries(state.pendingAdv)) {
      jobs.push([t("banco {0}", [name]), ADV_WRITE[name], 0, bank, (b) => { state.data.adv[name] = b; delete state.pendingAdv[name]; }]);
    }
    const written = new Set([...pendingSummary().travel, ...pendingSummary().colours, ...pendingSummary().keymap.flatMap(([, d]) => d)]);
    if (state.pendingTravel) jobs.push([t("curso das teclas"), WRITE.TRAVEL, 0, state.pendingTravel, (b) => { state.data.travel = b; state.pendingTravel = null; }]);
    for (const [layer, bank] of Object.entries(state.pendingKeymap)) {
      jobs.push([t("mapa {0}", [LAYER_NAMES[layer]]), WRITE.KEYMAP, Number(layer) * LAYER_STRIDE, bank, (b) => { state.data.layers[layer] = b; delete state.pendingKeymap[layer]; }]);
    }
    if (state.pendingColours) jobs.push(["cores", WRITE.COLOURS, 0, state.pendingColours, (b) => { state.data.colours = b; state.pendingColours = null; }]);
    for (const [i, [label, cmd, offset, bank, done]] of jobs.entries()) {
      const stored = await r.write(cmd, offset, bank, (p) => { progress.value = (i + p) / Math.max(1, jobs.length); });
      done(stored);
      log(t("{0}: gravado e conferido", [label]), "ok");
    }
    if (configChanged()) await writeConfig(state.raven ?? r);
    $("#review").close();
    state.justWritten = written;
    log(t("tudo gravado e conferido em {0} s", [new Intl.NumberFormat(lang, { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format((performance.now() - t0) / 1000)]), "ok");
    setStatus(t("Conectado. Firmware {0}", [state.data.firmware]), "on");
  } catch (err) {
    log(t("falha ao gravar: {0}", [err.message]), "err");
    setStatus(t("Erro na gravação: {0}", [err.message]), "err");
    confirm.disabled = false;
  } finally {
    r.enableWrites(false);
    state.busy = false;
    renderAll();
  }
}

function exportBackup() {
  if (!state.data) return;
  const blob = new Blob([JSON.stringify(backupJson(), null, 1)], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(blob),
    download: `raven68he-backup-${state.data.readAt.toISOString().replace(/[:.]/g, "-")}.json`,
  });
  a.click();
  URL.revokeObjectURL(a.href);
  log(t("backup exportado"), "ok");
}

/** Entrada "normal" de uma tecla numa camada (para ações padrão e para desfazer uma tecla avançada). */
function defaultEntry(pos, layer = 0) {
  const stored = Array.from(state.data.layers[layer].subarray(pos * 3, pos * 3 + 3));
  if (!KIND_LABEL[stored[0]] && stored[0] !== 0xff) return stored;
  const src = layer === 1 ? state.data.factoryFn : layer === 0 ? state.data.factory : null;
  return src ? Array.from(src.subarray(pos * 3, pos * 3 + 3)) : [0x10, 0x00, 0x00];
}

// ---------- backups e reset de fábrica ----------
function loadBackup(json, label) {
  if (!json?.banks || !String(json.format).startsWith("raven68he-backup/")) throw new Error(t("arquivo não é um backup do Raven68 HE"));
  const u8 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const b = json.banks, d = state.data;
  const differs = (a, c) => a.length !== c.length || a.some((x, i) => x !== c[i]);
  if (b.travel && differs(u8(b.travel), d.travel)) state.pendingTravel = u8(b.travel);
  if (b.colours && differs(u8(b.colours), d.colours)) state.pendingColours = u8(b.colours);
  (b.keymap ?? []).forEach((k, l) => { if (l < d.layers.length && differs(u8(k), d.layers[l])) state.pendingKeymap[l] = u8(k); });
  if (b.config) {
    const cfg = Uint8Array.from(d.config);
    cfg.set(u8(b.config).subarray(0, CONFIG_WRITE_SIZE), 0);
    if (differs(cfg, d.config)) state.pendingConfig = cfg;
  }
  for (const name of ["dks", "pairs", "toggle", "macros"]) {
    if (b[name] && differs(u8(b[name]).subarray(0, SIZES[name]), d.adv[name])) state.pendingAdv[name] = u8(b[name]).subarray(0, SIZES[name]);
  }
  log(t("backup carregado ({0}); revise e grave para aplicar", [label]), "ok");
  renderAll();
  if (hasPending()) openReview();
  else log(t("o backup é igual ao que já está no teclado"), "ok");
}

function listAutoBackups() {
  const sel = $("#auto-backups");
  sel.replaceChildren();
  const keys = Object.keys(localStorage).filter((k) => k.startsWith("raven68he:backup:")).sort().reverse();
  for (const k of keys.slice(0, 20)) {
    let reason = "";
    try { reason = JSON.parse(localStorage.getItem(k)).reason ?? ""; } catch { /* ignora */ }
    sel.add(new Option(`${new Date(k.slice(17)).toLocaleString()}${reason ? `, ${reason}` : ""}`, k));
  }
  if (!keys.length) sel.add(new Option(t("Nenhum backup automático ainda"), ""));
  $("#auto-load").disabled = !keys.length || !state.data;
}

function setupBackupAndReset() {
  $("#import-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file || !state.data) return;
    try { loadBackup(JSON.parse(await file.text()), file.name); } catch (err) { log(t("erro ao importar: {0}", [err.message]), "err"); }
  });
  $("#auto-load").addEventListener("click", () => {
    const k = $("#auto-backups").value;
    if (!k) return;
    try { loadBackup(JSON.parse(localStorage.getItem(k)), t("backup automático")); } catch (err) { log(t("erro: {0}", [err.message]), "err"); }
  });
  $("#factory-open").addEventListener("click", () => { $("#factory-ok").checked = false; $("#factory-confirm").disabled = true; $("#factory").showModal(); });
  $("#factory-ok").addEventListener("change", (e) => { $("#factory-confirm").disabled = !e.target.checked; });
  $("#factory-cancel").addEventListener("click", () => $("#factory").close());
  $("#factory-confirm").addEventListener("click", async () => {
    if (!state.data || !$("#factory-ok").checked) return;
    $("#factory-confirm").disabled = true;
    const r = state.raven;
    try {
      exportBackup();
      saveLocalBackup(t("antes do reset de fábrica"));
      setStatus(t("Restaurando padrão de fábrica…"), "busy");
      if (live.enabled) await live.setEnabled(false).catch(() => {});
      r.enableWrites(true);
      await r.factoryReset("RESET");
      r.enableWrites(false);
      $("#factory").close();
      if (state.raven) await readAll();
      log(t("padrão de fábrica restaurado. Ajuste o switch em Desempenho e recalibre"), "ok");
      setSection("perf");
    } catch (err) {
      r.enableWrites(false);
      log(t("falha no reset: {0}", [err.message]), "err");
      setStatus(t("Erro no reset: {0}", [err.message]), "err");
    }
  });
}

// ---------- ao vivo, animações, início ----------
function renderLiveToggle() {
  const btn = $("#live-toggle");
  btn.disabled = !state.data;
  btn.setAttribute("aria-pressed", String(!!live?.enabled));
  btn.textContent = live?.enabled ? t("Desligar profundidade ao vivo") : t("Ver profundidade ao vivo");
}

function setupMotion() {
  const saved = localStorage.getItem("raven68he:motion");
  const on = saved === null ? !window.matchMedia("(prefers-reduced-motion: reduce)").matches : saved === "on";
  const box = $("#motion");
  box.checked = on;
  document.body.classList.toggle("motion", on);
  box.addEventListener("change", () => {
    document.body.classList.toggle("motion", box.checked);
    localStorage.setItem("raven68he:motion", box.checked ? "on" : "off");
  });
}

function renderAll() {
  syncEditorFromSelection();
  renderBoard();
  renderPane();
  renderSelectionBar();
  renderTech();
  renderLiveToggle();
}

async function main() {
  applyI18n();
  const langSel = $("#lang");
  for (const [code, name] of Object.entries(LANGS)) langSel.add(new Option(name, code));
  langSel.value = lang;
  langSel.addEventListener("change", () => {
    if (hasPending() && !window.confirm(t("Trocar o idioma recarrega a página e descarta alterações não gravadas. Continuar?"))) { langSel.value = lang; return; }
    setLang(langSel.value);
  });
  state.layout = await (await fetch("layout/raven68.json")).json();
  live = new LiveView(state, { canvas: $("#live-canvas"), log });
  window.live = live; // para testes pelo console
  setupSelection();
  setupKeymapPane();
  setupPerfPane();
  setupLightPane();
  setupConfigPane();
  setupBackupAndReset();
  setupMotion();
  advUI = createAdvUI({ state, $, $$, log, keyByPos, keymapBank, travelBank, rerender: () => { renderBoard(); renderPane(); renderPendingBar(); },
    actionOptions: () => Object.values(KM_CATEGORIES).map((c) => [c.label, c.items().map(optionBytes)]), defaultEntry });
  advUI.setup();
  new ResizeObserver(fitBoard).observe($("#board-frame"));

  for (const b of $$("#sections button")) b.addEventListener("click", () => setSection(b.dataset.section));
  for (const b of $$("#layers button")) {
    b.addEventListener("click", () => {
      $$("#layers button").forEach((x) => x.classList.toggle("active", x === b));
      state.layer = Number(b.dataset.layer);
      renderBoard(); renderPane();
    });
  }
  for (const b of $$("#metric button")) {
    b.addEventListener("click", () => {
      $$("#metric button").forEach((x) => x.classList.toggle("active", x === b));
      state.metric = b.dataset.metric;
      renderBoard();
    });
  }
  $("#live-toggle").addEventListener("click", async () => {
    $("#live-toggle").disabled = true;
    try { await live.setEnabled(!live.enabled); } catch (e) { log(t("erro: {0}", [e.message]), "err"); }
    renderLiveToggle();
    renderBoard();
  });
  window.addEventListener("pagehide", () => { if (live?.enabled) live.setEnabled(false).catch(() => {}); });
  $("#pending-review").addEventListener("click", openReview);
  $("#pending-discard").addEventListener("click", () => {
    state.pendingTravel = null; state.pendingKeymap = {}; state.pendingConfig = null; state.pendingColours = null; state.pendingAdv = {};
    log(t("alterações descartadas"));
    renderAll();
  });
  $("#review-cancel").addEventListener("click", () => $("#review").close());
  $("#review-confirm").addEventListener("click", writePending);
  $("#export").addEventListener("click", exportBackup);
  $("#reload").addEventListener("click", () => {
    if (hasPending()) log(t("releitura descartou alterações não gravadas"), "warn");
    readAll().catch((e) => log(t("erro: {0}", [e.message]), "err"));
  });
  window.addEventListener("beforeunload", (e) => { if (hasPending()) e.preventDefault(); });

  setSection("keys");
  if (!("hid" in navigator)) {
    $("#unsupported").hidden = false;
    $("#connect").disabled = true;
    return;
  }
  $("#connect").addEventListener("click", async () => {
    try {
      const device = await Raven.request();
      if (device) await connect(device);
    } catch (err) { log(t("erro: {0}", [err.message]), "err"); }
  });
  navigator.hid.addEventListener("disconnect", (e) => {
    if (state.raven && e.device === state.raven.device) {
      state.raven = null;
      state.onDisconnect?.(); state.onDisconnect = null;
      setStatus(t("Desconectado. Reconecte o cabo ou clique em Conectar teclado."), "off");
      $("#connect").hidden = false;
      $("#reload").disabled = true;
      log(t("teclado desconectado"), "warn");
    }
  });
  navigator.hid.addEventListener("connect", (e) => { if (!state.raven && matchesRaven(e.device)) connect(e.device); });
  const paired = await Raven.paired();
  if (paired) await connect(paired);
}

main().catch((err) => log(t("erro ao iniciar: {0}", [err.message]), "err"));
