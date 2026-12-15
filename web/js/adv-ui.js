// Interface das seções "Teclas avançadas" e "Macros".
import { t } from "./i18n.js";
import {
  TYPE, KIND_LABEL, SIZES, SLOTS, listAdvanced, freeSlot, readSlot, writeSlot,
  decodeDks, encodeDks, DKS_EVENTS, decodeMacros, encodeMacros, stepFromCode,
} from "./advanced.js";
import { keymapEntry, setEntry, applyTravelEdit, hidName } from "./model.js";

const ADV_INFO = {
  socd: { type: TYPE.SOCD, keys: 2, desc: t("Snap Tap (SOCD): duas teclas opostas, como A e D. Quando as duas estão pressionadas, só uma vale.") },
  rs: { type: TYPE.RS, keys: 2, desc: t("Rappy Snappy: entre duas teclas, vale a que estiver mais funda.") },
  mt: { type: TYPE.MT, keys: 1, desc: t("Mod-Tap: um toque faz uma coisa; segurar faz outra (por exemplo, toque = J, segurar = Ctrl).") },
  tgl: { type: TYPE.TGL, keys: 1, desc: t("Toggle: um toque trava a tecla pressionada; outro toque solta. Segurar funciona normal.") },
  dks: { type: TYPE.DKS, keys: 1, desc: t("DKS: até 4 ações na mesma tecla, conforme a profundidade ao pressionar e ao soltar.") },
};

export function createAdvUI(ctx) {
  const { state, $, $$, log, keyByPos, keymapBank, travelBank, rerender, actionOptions, defaultEntry } = ctx;
  let advType = "socd";
  let macroSlot = 0;
  let recording = null;

  const advBank = (name) => state.pendingAdv[name] ?? state.data.adv[name];
  const banks = () => ({ dks: advBank("dks"), pairs: advBank("pairs"), toggle: advBank("toggle") });
  const allLayers = () => state.data.layers.map((_, l) => keymapBank(l));
  const posName = (pos) => keyByPos(pos)?.name ?? t("pos {0}", [pos]);

  function stageAdv(name, bank) {
    const same = bank.every((b, i) => b === state.data.adv[name][i]);
    if (same) delete state.pendingAdv[name]; else state.pendingAdv[name] = bank;
  }

  function stageKeymapEntry(layer, pos, bytes) {
    const next = setEntry(keymapBank(layer), pos, bytes);
    state.pendingKeymap[layer] = next;
  }

  // ---------- teclas avançadas ----------
  function fillActionSelect(sel, selected) {
    sel.replaceChildren();
    for (const [group, items] of actionOptions()) {
      const og = document.createElement("optgroup");
      og.label = group;
      for (const bytes of items) {
        const o = new Option(keymapEntry(Uint8Array.from(bytes), 0).label, bytes.join(","));
        og.append(o);
      }
      sel.append(og);
    }
    const none = new Option("nada", "16,0,0");
    sel.prepend(none);
    sel.value = (selected ?? [16, 0, 0]).join(",");
  }
  const selBytes = (sel) => sel.value.split(",").map(Number);

  function setup() {
    for (const b of $$("#adv-type button")) b.addEventListener("click", () => { advType = b.dataset.adv; render(); });
    $("#mt-time").addEventListener("input", () => { $("#mt-time-v").textContent = t("{0} ms", [$("#mt-time").value]); });
    $("#adv-create").addEventListener("click", create);
    // DKS: 4 linhas de ação
    const body = $("#dks-grid tbody");
    for (let i = 0; i < 4; i++) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      const sel = document.createElement("select");
      sel.dataset.row = i;
      td.append(sel);
      tr.append(td);
      for (let k = 0; k < 5; k++) {
        const c = document.createElement("td");
        const box = document.createElement("input");
        box.type = "checkbox";
        box.dataset.row = i;
        box.dataset.ev = k;
        box.setAttribute("aria-label", k < 4 ? t("Ação {0}: {1}", [i + 1, DKS_EVENTS[k]]) : t("Ação {0}: segurar", [i + 1]));
        c.append(box);
        tr.append(c);
      }
      body.append(tr);
    }
    // macros
    const slots = $("#macro-slots");
    for (let i = 0; i < SLOTS.macros; i++) {
      const b = document.createElement("button");
      b.dataset.slot = i;
      b.addEventListener("click", () => { macroSlot = i; stopRecording(); renderMacros(); });
      slots.append(b);
    }
    $("#macro-record").addEventListener("click", () => (recording ? stopRecording() : startRecording()));
    $("#macro-clear").addEventListener("click", () => setMacro(macroSlot, []));
    $("#macro-assign").addEventListener("click", assignMacro);
    document.addEventListener("keydown", onRecKey, true);
    document.addEventListener("keyup", onRecKey, true);
  }

  function selectedKeys() {
    return [...state.selection].slice(0, ADV_INFO[advType].keys);
  }

  function render() {
    if (!state.data) return;
    const info = ADV_INFO[advType];
    for (const b of $$("#adv-type button")) b.classList.toggle("active", b.dataset.adv === advType);
    for (const box of $$(".adv-opts")) box.classList.toggle("show", box.dataset.for === advType);
    $("#adv-desc").textContent = info.desc;
    const keys = selectedKeys();
    const need = info.keys;
    $("#adv-keys").textContent = keys.length
      ? keys.map(posName).join(" e ") + (keys.length < need ? t(" (falta mais {0})", [need - keys.length]) : "")
      : need === 2 ? t("Selecione duas teclas no teclado.") : t("Selecione uma tecla no teclado.");
    if (need === 2 && keys.length === 2) {
      $("#socd-first").textContent = t("Prioridade de {0}", [posName(keys[0])]);
      $("#socd-second").textContent = t("Prioridade de {0}", [posName(keys[1])]);
    }
    if (advType === "mt" && keys[0] !== undefined) {
      fillActionSelect($("#mt-tap"), defaultEntry(keys[0]));
      if (!$("#mt-hold").options.length) fillActionSelect($("#mt-hold"), [0x10, 0x01, 0x00]);
    } else if (!$("#mt-tap").options.length) { fillActionSelect($("#mt-tap")); fillActionSelect($("#mt-hold"), [0x10, 0x01, 0x00]); }
    if (advType === "tgl") fillActionSelect($("#tgl-act"), keys[0] !== undefined ? defaultEntry(keys[0]) : undefined);
    if (advType === "dks") {
      for (const sel of $$("#dks-grid select")) if (!sel.options.length || keys[0] !== undefined && sel.dataset.row === "0" && sel.dataset.for !== String(keys[0])) {
        fillActionSelect(sel, sel.dataset.row === "0" && keys[0] !== undefined ? defaultEntry(keys[0]) : undefined);
        if (sel.dataset.row === "0") sel.dataset.for = String(keys[0]);
      }
    }
    $("#mt-time-v").textContent = t("{0} ms", [$("#mt-time").value]);
    const busy = keys.some((p) => KIND_LABEL[keymapBank(state.layer)[p * 3]]);
    $("#adv-create").disabled = keys.length < need || busy;
    $("#adv-create").textContent = busy ? t("Tecla já é avançada: remova antes") : t("Criar {0}", [{ socd: "Snap Tap", rs: "Rappy Snappy", mt: "Mod-Tap", tgl: "Toggle", dks: "DKS" }[advType]]);
    renderList();
  }

  function renderList() {
    const ul = $("#adv-list");
    ul.replaceChildren();
    const items = listAdvanced([keymapBank(state.layer)]).filter((a) => a.type !== TYPE.MACRO);
    const seen = new Set();
    for (const a of items) {
      if (seen.has(a.pos)) continue;
      seen.add(a.pos);
      const li = document.createElement("li");
      const label = document.createElement("span");
      let text = `${KIND_LABEL[a.type]}: ${posName(a.pos)}`;
      if (a.type === TYPE.SOCD || a.type === TYPE.RS) { text += t(" com {0}", [posName(a.arg)]); seen.add(a.arg); }
      if (a.type === TYPE.MT) {
        const slot = readSlot(banks(), "pairs", a.slot);
        text += t(": toque {0}, segurar {1} ({2} ms)", [keymapEntry(slot.subarray(0, 3), 0).label, keymapEntry(slot.subarray(3, 6), 0).label, a.arg * 10]);
      }
      label.textContent = text;
      const rm = document.createElement("button");
      rm.textContent = t("Remover");
      rm.addEventListener("click", () => remove(a));
      li.append(label, rm);
      ul.append(li);
    }
    if (!ul.children.length) {
      const li = document.createElement("li");
      li.className = "empty-li";
      li.textContent = t("Nenhuma tecla avançada nesta camada.");
      ul.append(li);
    }
  }

  function create() {
    const layer = state.layer;
    const keys = selectedKeys();
    const L = allLayers();
    const hidOf = (pos) => keyByPos(pos)?.code ?? 0;
    if (advType === "socd" || advType === "rs") {
      const [k1, k2] = keys;
      const s1 = freeSlot(L, "pairs"), s2 = freeSlot(L, "pairs", [s1]);
      if (s1 < 0 || s2 < 0) return log(t("sem slots livres para pares"), "warn");
      let pairs = writeSlot(banks(), "pairs", s1, [...defaultEntry(k1), ...defaultEntry(k2)]);
      pairs = writeSlot({ pairs }, "pairs", s2, [...defaultEntry(k2), ...defaultEntry(k1)]);
      stageAdv("pairs", pairs);
      const tv = ADV_INFO[advType].type;
      stageKeymapEntry(layer, k1, [tv, s1, k2]);
      stageKeymapEntry(layer, k2, [tv, s2, k1]);
      if (advType === "socd") {
        const mode = $("input[name=socd-mode]:checked").value;
        const [p1, p2] = mode === "first" ? [1, 2] : mode === "second" ? [2, 1] : [0, 0];
        let tr = applyTravelEdit(travelBank(), [k1], { priority: p1 });
        tr = applyTravelEdit(tr, [k2], { priority: p2 });
        state.pendingTravel = tr;
      }
    } else if (advType === "mt") {
      const [k] = keys;
      const s = freeSlot(L, "pairs");
      if (s < 0) return log(t("sem slots livres para Mod-Tap"), "warn");
      stageAdv("pairs", writeSlot(banks(), "pairs", s, [...selBytes($("#mt-tap")), ...selBytes($("#mt-hold"))]));
      stageKeymapEntry(layer, k, [TYPE.MT, s, Math.round(Number($("#mt-time").value) / 10)]);
    } else if (advType === "tgl") {
      const [k] = keys;
      const s = freeSlot(L, "toggle");
      if (s < 0) return log(t("sem slots livres para Toggle"), "warn");
      stageAdv("toggle", writeSlot(banks(), "toggle", s, selBytes($("#tgl-act"))));
      stageKeymapEntry(layer, k, [TYPE.TGL, s, hidOf(k)]);
    } else if (advType === "dks") {
      const [k] = keys;
      const s = freeSlot(L, "dks");
      if (s < 0) return log(t("sem slots livres para DKS"), "warn");
      const p1 = Number($("#dks-p1").value), p2 = Number($("#dks-p2").value);
      const actions = [0, 1, 2, 3].map((i) => ({
        entry: selBytes($(`#dks-grid select[data-row="${i}"]`)),
        fire: [0, 1, 2, 3].map((ev) => $(`#dks-grid input[data-row="${i}"][data-ev="${ev}"]`).checked),
        hold: $(`#dks-grid input[data-row="${i}"][data-ev="4"]`).checked,
      }));
      stageAdv("dks", writeSlot(banks(), "dks", s, encodeDks({ points: [p1, p2, p2, p1], actions })));
      stageKeymapEntry(layer, k, [TYPE.DKS, s, hidOf(k)]);
    }
    log(t("{0} preparado (ainda não gravado)", [ADV_INFO[advType].type === TYPE.SOCD ? "Snap Tap" : advType.toUpperCase()]));
    rerender();
  }

  function remove(a) {
    const layer = state.layer;
    const positions = a.type === TYPE.SOCD || a.type === TYPE.RS ? [a.pos, a.arg] : [a.pos];
    for (const p of positions) stageKeymapEntry(layer, p, defaultEntry(p, layer));
    // Corrige o bug do driver oficial: ao remover um SOCD, zera a prioridade das duas teclas.
    if (a.type === TYPE.SOCD) state.pendingTravel = applyTravelEdit(travelBank(), positions, { priority: 0 });
    log(t("{0} removido de {1} (ainda não gravado)", [KIND_LABEL[a.type], positions.map(posName).join(" e ")]));
    rerender();
  }

  /** Rótulo pequeno para a tecla no teclado desenhado. */
  function tagFor(pos) {
    const tv = keymapBank(state.layer)[pos * 3];
    return KIND_LABEL[tv] ? { 0x90: "DKS", 0x91: "TGL", 0x92: "MT", 0x93: "RS", 0x94: "SOCD", 0x70: "M" }[tv] : null;
  }

  // ---------- macros ----------
  const macros = () => decodeMacros(advBank("macros"));

  function setMacro(slot, steps) {
    const list = macros();
    list[slot] = { steps };
    const { bank } = encodeMacros(list, SIZES.macros);
    stageAdv("macros", bank);
    rerender();
  }

  function startRecording() {
    recording = { steps: [], last: performance.now(), down: new Set() };
    $("#macro-record").textContent = t("Parar");
    $("#macro-record").classList.add("recording");
    $("#macro-rec-hint").hidden = false;
  }

  function stopRecording() {
    if (!recording) return;
    const steps = recording.steps;
    recording = null;
    $("#macro-record").textContent = t("Gravar do teclado");
    $("#macro-record").classList.remove("recording");
    $("#macro-rec-hint").hidden = true;
    if (steps.length) {
      steps[steps.length - 1].delay = Math.max(1, steps[steps.length - 1].delay);
      setMacro(macroSlot, steps);
      log(t("macro M{0}: {1} passos gravados (ainda não gravado no teclado)", [macroSlot + 1, steps.length]));
    }
  }

  function onRecKey(e) {
    if (!recording) return;
    const s = stepFromCode(e.code);
    e.preventDefault();
    e.stopPropagation();
    if (!s || e.repeat) return;
    const down = e.type === "keydown";
    const now = performance.now();
    // o atraso de um registro é o tempo até o PRÓXIMO; ajusta o anterior
    if (recording.steps.length) recording.steps[recording.steps.length - 1].delay = Math.min(65535, Math.round(now - recording.last));
    recording.last = now;
    recording.steps.push({ ...s, down, delay: 0 });
    renderMacros(recording.steps);
  }

  function assignMacro() {
    const pos = state.selected?.pos;
    if (pos === undefined || pos === null) return;
    const rep = Math.max(1, Math.min(255, Number($("#macro-repeat").value) || 1));
    stageKeymapEntry(state.layer, pos, [TYPE.MACRO, macroSlot, rep]);
    log(t("M{0} ligada a {1} ({2}×), ainda não gravado", [macroSlot + 1, posName(pos), rep]));
    rerender();
  }

  function stepName(s) {
    if (s.kind === 1) return ["LCtrl", "LShift", "LAlt", "LWin", "RCtrl", "RShift", "RAlt", "RWin"][Math.log2(s.value)] ?? t("mod {0}", [s.value]);
    return hidName(s.value);
  }

  function renderMacros(liveSteps) {
    if (!state.data) return;
    const list = macros();
    const bound = listAdvanced(allLayers()).filter((a) => a.type === TYPE.MACRO);
    for (const b of $$("#macro-slots button")) {
      const i = Number(b.dataset.slot);
      const n = list[i].steps.length;
      b.classList.toggle("active", i === macroSlot);
      b.innerHTML = "";
      b.append(`M${i + 1}`);
      const sm = document.createElement("span");
      sm.className = "n";
      sm.textContent = n ? t("{0} passos", [n]) : t("vazia");
      b.append(sm);
    }
    const keysUsing = bound.filter((a) => a.slot === macroSlot).map((a) => posName(a.pos));
    $("#macro-title").textContent = `M${macroSlot + 1}${keysUsing.length ? `, ligada a ${keysUsing.join(", ")}` : ""}`;
    const ol = $("#macro-steps");
    ol.replaceChildren();
    const steps = liveSteps ?? list[macroSlot].steps;
    steps.forEach((s, idx) => {
      const li = document.createElement("li");
      const row = document.createElement("div");
      row.className = "row";
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = `${stepName(s)} ${s.down ? "↓" : "↑"}`;
      const delay = document.createElement("input");
      delay.type = "number"; delay.min = 1; delay.max = 65535; delay.value = s.delay;
      delay.setAttribute("aria-label", t("Espera até o próximo passo, em ms"));
      delay.disabled = !!liveSteps;
      delay.addEventListener("change", () => {
        const cur = macros()[macroSlot].steps;
        cur[idx].delay = Math.max(1, Math.min(65535, Number(delay.value) || 1));
        setMacro(macroSlot, cur);
      });
      const ms = document.createElement("span"); ms.className = "muted"; ms.textContent = "ms";
      const rm = document.createElement("button"); rm.textContent = t("Tirar"); rm.disabled = !!liveSteps;
      rm.addEventListener("click", () => { const cur = macros()[macroSlot].steps; cur.splice(idx, 1); setMacro(macroSlot, cur); });
      row.append(name, delay, ms, rm);
      li.append(row);
      ol.append(li);
    });
    if (!steps.length && !liveSteps) {
      const li = document.createElement("li"); li.className = "muted"; li.textContent = t("Macro vazia. Clique em “Gravar do teclado”.");
      ol.append(li);
    }
    const key = state.selected;
    $("#macro-key-hint").textContent = key ? t("Tecla selecionada: {0}", [key.name]) : t("Selecione uma tecla no teclado.");
    $("#macro-assign").disabled = !key || !list[macroSlot].steps.length;
  }

  return { setup, render, renderMacros, tagFor, stopRecording };
}
