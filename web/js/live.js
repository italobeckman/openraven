// Profundidade das teclas ao vivo (telemetria 0xA0 do Raven68 HE).
//
// Formato confirmado por captura do driver oficial (NOTES.md, captura 02):
//   [0] a0 · [1..3] entrada de keymap da tecla · [4..5] sinal bruto (BE)
//   [6..7] profundidade calibrada (BE), passos de 0,02 mm · [9] 01 desce / ff sobe
//   [14..15] curso máximo (BE) · [18..19] repouso do sensor (BE)
// A telemetria só flui com o bit 3 do byte 7 da config ligado (o driver faz isso
// na aba Performance).

import { t, fmtMm } from "./i18n.js";
import { WRITE } from "./hid.js";
import { decodeTravel } from "./model.js";

const STEP_MM = 0.02;
const HISTORY_MS = 3000;
const IDLE_MS = 400;

export function decodeTelemetry(b) {
  const u16 = (i) => (b[i] << 8) | b[i + 1];
  return {
    entry: `${b[1]},${b[2]},${b[3]}`,
    raw: u16(4),
    depth: u16(6) * STEP_MM,
    max: (u16(14) || 200) * STEP_MM,
    dir: b[9] === 0x01 ? 1 : b[9] === 0xff ? -1 : 0,
    rest: u16(18),
  };
}

export class LiveView {
  #state; #els = new Map(); #byEntry = new Map(); #live = new Map();
  #history = []; #rate = { n: 0, since: performance.now(), value: 0 };
  #raf = 0; #canvas; #log; #followPos = null; #shown = new Map(); #wasHot = new Map();
  enabled = false;

  constructor(state, { canvas, log }) {
    this.#state = state;
    this.#canvas = canvas;
    this.#log = log;
  }

  /** Chamado depois de cada renderBoard: guarda os elementos das teclas por posição. */
  bind(board) {
    this.#els.clear();
    for (const el of board.querySelectorAll(".key[data-pos]")) this.#els.set(Number(el.dataset.pos), el);
    const base = this.#state.data?.layers[0];
    this.#byEntry.clear();
    if (base) for (const k of this.#state.keys) {
      if (k.pos === null) continue;
      const e = `${base[k.pos * 3]},${base[k.pos * 3 + 1]},${base[k.pos * 3 + 2]}`;
      if (!this.#byEntry.has(e)) this.#byEntry.set(e, k.pos);
    }
    this.#paintAll();
  }

  /** Relatório 0xA0 recebido do teclado. */
  onReport(bytes) {
    const tv = decodeTelemetry(bytes);
    const pos = this.#byEntry.get(tv.entry);
    if (pos === undefined) return;
    const now = performance.now();
    this.#live.set(pos, { ...tv, at: now });
    // Acompanha a tecla selecionada; sem seleção, a última tecla que se moveu.
    const sel = this.#state.selected?.pos ?? null;
    if (sel === null && this.#followPos !== pos && tv.depth > 0.05) { this.#followPos = pos; this.#history = []; }
    if (pos === (sel ?? this.#followPos)) this.#history.push([now, tv.depth]);
    this.#rate.n++;
    if (!this.#raf) this.#raf = requestAnimationFrame(() => this.#frame());
  }

  async setEnabled(on) {
    const r = this.#state.raven;
    const data = this.#state.data;
    if (!r || !data) return;
    const cfg = Uint8Array.from(data.config.subarray(0, 32));
    cfg[7] = on ? cfg[7] | 0x08 : cfg[7] & ~0x08;
    r.enableWrites(true);
    try {
      const stored = await r.write(WRITE.CONFIG, 0, cfg);
      data.config.set(stored, 0);
      // mantém uma config pendente coerente com o novo bit
      if (this.#state.pendingConfig) this.#state.pendingConfig[7] = (this.#state.pendingConfig[7] & ~0x08) | (cfg[7] & 0x08);
    } finally {
      r.enableWrites(false);
    }
    this.enabled = on;
    if (!on) { this.#live.clear(); this.#history = []; this.#paintAll(); }
    this.#drawDetail();
    this.#log(on ? t("profundidade ao vivo ligada (o teclado passa a enviar telemetria)") : t("profundidade ao vivo desligada"), "ok");
  }

  /** Estado vindo da config lida (ex.: o driver oficial deixou ligado). */
  syncFromConfig() {
    this.enabled = !!(this.#state.data?.config[7] & 0x08);
    this.#drawDetail();
  }

  sampleRate() { return this.#rate.value; }

  #frame() {
    this.#raf = 0;
    const now = performance.now();
    let active = false;
    for (const [pos, v] of this.#live) {
      if (now - v.at > IDLE_MS && v.depth < 0.05) { this.#live.delete(pos); if (this.#paint(pos)) active = true; continue; }
      this.#paint(pos);
      active = true;
    }
    for (const [pos, d] of this.#shown) if (!this.#live.has(pos) && d > 0 && this.#paint(pos)) active = true;
    if (now - this.#rate.since >= 1000) {
      this.#rate.value = Math.round((this.#rate.n * 1000) / (now - this.#rate.since));
      this.#rate = { n: 0, since: now, value: this.#rate.value };
      const out = document.querySelector("#live-rate");
      if (out) out.textContent = t("Telemetria: {0} amostras/s", [this.#rate.value]);
    }
    this.#history = this.#history.filter(([tv]) => now - tv < HISTORY_MS);
    this.#drawDetail();
    if (active || this.#history.length) this.#raf = requestAnimationFrame(() => this.#frame());
  }

  #actuation(pos) {
    const bank = this.#state.pendingTravel ?? this.#state.data?.travel;
    return bank ? decodeTravel(bank, pos) : null;
  }

  #paint(pos) {
    const el = this.#els.get(pos);
    if (!el) return false;
    const v = this.#live.get(pos);
    const tv = this.#actuation(pos);
    const max = v?.max ?? 4;
    // Com animações: a barra persegue a amostra (suaviza entre relatórios); sem: salta direto.
    const target = v ? Math.min(1, v.depth / max) : 0;
    const motion = document.body.classList.contains("motion");
    const prev = this.#shown.get(pos) ?? 0;
    const shown = motion ? prev + (target - prev) * 0.45 : target;
    this.#shown.set(pos, Math.abs(shown - target) < 0.004 ? target : shown);
    el.style.setProperty("--depth", this.#shown.get(pos).toFixed(3));
    const hot = !!(v && tv && v.depth >= tv.actuation);
    if (hot && !this.#wasHot.get(pos) && motion) {
      el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
    }
    this.#wasHot.set(pos, hot);
    const still = this.#shown.get(pos) !== target;
    if (tv) el.style.setProperty("--act", Math.min(1, tv.actuation / max).toFixed(3));
    el.classList.toggle("live-on", this.enabled);
    el.classList.toggle("hot", hot);
    return still;
  }

  #paintAll() { for (const pos of this.#els.keys()) this.#paint(pos); }

  #target() {
    return this.#state.selected?.pos ?? this.#followPos;
  }

  #drawDetail() {
    const c = this.#canvas;
    if (!c) return;
    const box = c.parentElement;
    box.hidden = !this.enabled;
    if (box.hidden) return;
    const pos = this.#target();
    const key = this.#state.keys.find((k) => k.pos === pos);
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const css = getComputedStyle(document.documentElement);
    const col = (n) => css.getPropertyValue(n).trim();
    const v = pos === null ? null : this.#live.get(pos);
    const tv = pos === null ? null : this.#actuation(pos);
    const max = v?.max ?? 4;
    const top = 10, bottom = h - 10, gh = bottom - top;
    const y = (mm) => top + (Math.min(Math.max(mm, 0), max) / max) * gh;
    const fmt = (mm) => fmtMm(mm);
    g.font = `12px ${css.fontFamily}`;
    g.textBaseline = "middle";
    // eixo: 0 mm em cima (tecla solta), curso máximo embaixo
    const labelW = 78, gaugeX = labelW, gaugeW = 28, plotX = gaugeX + gaugeW + 16, plotW = w - plotX - 4;
    g.fillStyle = col("--muted");
    g.fillText("0 mm", 0, y(0));
    g.fillText(`${fmt(max)} mm`, 0, y(max));
    g.fillStyle = col("--panel-2"); g.fillRect(gaugeX, top, gaugeW, gh);
    g.strokeStyle = col("--line"); g.lineWidth = 1; g.strokeRect(plotX + 0.5, top + 0.5, plotW - 1, gh - 1);
    const hot = !!(v && tv && v.depth >= tv.actuation);
    if (v) { g.fillStyle = hot ? col("--accent") : col("--muted"); g.fillRect(gaugeX, top, gaugeW, y(v.depth) - top); }
    if (tv) {
      g.fillStyle = col("--warn");
      g.fillText(t("atua {0}", [fmt(tv.actuation)]), 0, y(tv.actuation));
      g.strokeStyle = col("--warn"); g.lineWidth = 2;
      g.beginPath(); g.moveTo(gaugeX - 4, y(tv.actuation)); g.lineTo(gaugeX + gaugeW + 4, y(tv.actuation)); g.stroke();
      g.setLineDash([4, 4]); g.lineWidth = 1;
      g.beginPath(); g.moveTo(plotX, y(tv.actuation)); g.lineTo(plotX + plotW, y(tv.actuation)); g.stroke(); g.setLineDash([]);
    }
    const now = performance.now();
    g.strokeStyle = col("--accent"); g.lineWidth = 2; g.beginPath();
    this.#history.forEach(([ts, d], i) => {
      const x = plotX + plotW - ((now - ts) / HISTORY_MS) * plotW;
      i ? g.lineTo(x, y(d)) : g.moveTo(x, y(d));
    });
    g.stroke();
    g.fillStyle = col("--muted"); g.textAlign = "right";
    g.fillText(t("últimos 3 s"), plotX + plotW - 6, bottom - 10); g.textAlign = "left";
    const set = (sel, text) => { const el = document.querySelector(sel); if (el) el.textContent = text; };
    set("#live-key", !key ? t("Aperte uma tecla") : this.#state.selected ? t("Tecla {0}", [key.name]) : t("Tecla {0} (última pressionada)", [key.name]));
    set("#live-depth", `${fmt(v?.depth ?? 0)} mm`);
    const st = document.querySelector("#live-state");
    if (st) { st.textContent = hot ? t("acionada") : t("solta"); st.classList.toggle("on", hot); }
  }
}
