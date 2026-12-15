import { t } from "./i18n.js";
// Transporte WebHID do Raven68 HE.
//
// Protocolo G-COME 0x55/0xAA (ver NOTES.md). Só aceita os comandos que o
// driver oficial usa. Escrita fica DESLIGADA até `enableWrites()` e só vale
// para os bancos em WRITE; cada escrita é feita numa sessão 0x01…0x02 (como o
// driver) e conferida relendo o banco.

import { MODELS, VENDOR_ID } from "./models.js";

// Canal de configuração: interface 1, usage page 0x0001 / usage 0x0000, em qualquer modelo suportado.
export const FILTERS = MODELS.map((m) => ({ vendorId: VENDOR_ID, productId: m.productId, usagePage: 0x0001, usage: 0x0000 }));

export const CMD = {
  FIRMWARE: 0x03,
  CONFIG: 0x05,
  FACTORY_KEYMAP: 0x07,
  KEYMAP: 0x08,
  COLOURS: 0x0a,
  TRAVEL: 0xa0,
  MACROS: 0x0c,
  DKS: 0xa2,
  PAIRS: 0xa4,
  TOGGLE: 0xa6,
};

export const SESSION = { BEGIN: 0x01, END: 0x02 };

// ATENÇÃO: no Raven, o banco 0xA2/0xA3 a partir do endereço 2048 guarda a CALIBRAÇÃO
// por tecla (float32 + `ff aa bb ff`), não DKS como no HE30. 0xA3 fica fora da lista.
/** Banco gravável → comando de leitura correspondente (leitura = escrita − 1). */
export const WRITE = {
  CONFIG: 0x06,
  KEYMAP: 0x09,
  COLOURS: 0x0b,
  TRAVEL: 0xa1,
  MACROS: 0x0d,
  DKS: 0xa3,
  PAIRS: 0xa5,
  TOGGLE: 0xa7,
};
const READ_OF = { 0x06: 0x05, 0x09: 0x08, 0x0b: 0x0a, 0xa1: 0xa0, 0x0d: 0x0c, 0xa3: 0xa2, 0xa5: 0xa4, 0xa7: 0xa6 };
// A2/A3 a partir de 1008 já é o banco de pares; a partir de 2048, a calibração. Nunca passar disso.
const DKS_LIMIT = 1008;
const checkDksRange = (cmd, offset, size) => {
  if ((cmd === 0xa2 || cmd === 0xa3) && offset + size > DKS_LIMIT) throw new Error(t("DKS limitado a {0} B (protege pares e calibração)", [DKS_LIMIT]));
};

const READ_ONLY = new Set(Object.values(CMD));
const WRITABLE = new Set(Object.values(WRITE));
const PACE_MS = 2; // o driver dorme ~2 ms entre pacotes
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const REQUEST = 0x55;
const RESPONSE = 0xaa;
const CHUNK = 56;
const TIMEOUT_MS = 2000;
const WRITE_TIMEOUT_MS = 10000; // gravar flash pode demorar; escrita nunca é repetida
const ATTEMPTS = 3;

export class Raven {
  #device;
  #pending = null;
  #writes = false;
  #inSession = false;
  #queue = Promise.resolve();
  onLog = () => {};
  onTelemetry = () => {};

  constructor(device) {
    this.#device = device;
    device.addEventListener("inputreport", (e) => this.#onReport(e));
  }

  get device() { return this.#device; }

  static async paired() {
    const devices = await navigator.hid.getDevices();
    return devices.find(matches) ?? null;
  }

  static async request() {
    const [device] = await navigator.hid.requestDevice({ filters: FILTERS });
    return device ?? null;
  }

  async open() {
    if (!this.#device.opened) await this.#device.open();
  }

  async close() {
    if (this.#device.opened) await this.#device.close();
  }

  #onReport(event) {
    const bytes = new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength);
    if (bytes[0] === 0xa0) { this.onTelemetry(bytes); return; } // profundidade ao vivo
    if (bytes[0] !== RESPONSE) return; // outras notificações assíncronas
    const pending = this.#pending;
    if (!pending) return;
    this.#pending = null;
    clearTimeout(pending.timer);
    pending.resolve(Uint8Array.from(bytes));
  }

  #exchange(request, timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending = null;
        reject(Object.assign(new Error(t("sem resposta do teclado")), { code: "timeout" }));
      }, timeoutMs);
      this.#pending = { resolve, timer };
      this.#device.sendReport(0, request).catch((err) => {
        clearTimeout(timer);
        this.#pending = null;
        reject(err);
      });
    });
  }

  // Uma requisição por vez. Leituras podem ser repetidas com segurança;
  // escritas (retry = false) nunca são reenviadas.
  #ask(request, { retry = true, timeoutMs = TIMEOUT_MS } = {}) {
    const run = async () => {
      for (let attempt = 1; ; attempt++) {
        try {
          return await this.#exchange(request, timeoutMs);
        } catch (err) {
          if (!retry || err.code !== "timeout" || attempt >= ATTEMPTS) throw err;
        }
      }
    };
    const answer = this.#queue.then(run);
    this.#queue = answer.catch(() => {});
    return answer;
  }

  /** Monta `55 cmd 00 cks len lo hi 00 data…`; cks = soma dos bytes 4..63 (como o driver). */
  static packet(cmd, len = 0, addr = 0, data = null) {
    const p = new Uint8Array(64);
    p.set([REQUEST, cmd, 0x00, 0x00, len, addr & 0xff, (addr >> 8) & 0xff, 0x00]);
    if (data) p.set(data, 8);
    p[3] = p.subarray(4).reduce((a, b) => a + b, 0) & 0xff;
    return p;
  }

  async #command(packet, options) {
    const rep = await this.#ask(packet, options);
    if (rep[1] !== packet[1]) throw new Error(t("resposta de 0x{0} para comando 0x{1}", [hex(rep[1]), hex(packet[1])]));
    await sleep(PACE_MS);
    return rep;
  }

  /** Executa `fn` entre 0x01 e 0x02, como toda operação do driver oficial. */
  async session(fn) {
    if (this.#inSession) return fn();
    this.#inSession = true;
    await this.#command(Raven.packet(SESSION.BEGIN));
    try {
      return await fn();
    } finally {
      try { await this.#command(Raven.packet(SESSION.END)); } finally { this.#inSession = false; }
    }
  }

  /** Lê `size` bytes do banco `cmd` a partir de `offset`, em blocos de 56. */
  async read(cmd, offset, size) {
    if (!READ_ONLY.has(cmd)) throw new Error(t("comando 0x{0} não é uma leitura permitida", [hex(cmd)]));
    checkDksRange(cmd, offset, size);
    const out = new Uint8Array(size);
    for (let done = 0; done < size; ) {
      const len = Math.min(CHUNK, size - done);
      const addr = offset + done;
      const rep = await this.#command(Raven.packet(cmd, len, addr));
      if (rep[5] !== (addr & 0xff) || rep[6] !== ((addr >> 8) & 0xff)) {
        throw new Error(t("eco inesperado para 0x{0} @{1}: {2}", [hex(cmd), addr, hexdump(rep.subarray(0, 8))]));
      }
      out.set(rep.subarray(8, 8 + len), done);
      done += len;
    }
    this.onLog(t("leu 0x{0} @{1} ({2} B)", [hex(cmd), offset, size]));
    return out;
  }

  /** Liga a escrita. Sem isso, `write()` recusa tudo. */
  enableWrites(on = true) { this.#writes = on; }
  get writesEnabled() { return this.#writes; }

  /**
   * Grava `data` no banco `cmd` (só 06/09/0B/A1) a partir de `offset`, numa
   * sessão 0x01…0x02, e relê para conferir byte a byte. Lança erro se divergir.
   */
  async write(cmd, offset, data, onProgress = () => {}) {
    if (!this.#writes) throw new Error(t("escrita desligada"));
    if (!WRITABLE.has(cmd)) throw new Error(t("comando 0x{0} não é uma escrita permitida", [hex(cmd)]));
    checkDksRange(cmd, offset, data.length);
    const bytes = Uint8Array.from(data);
    await this.session(async () => {
      for (let done = 0; done < bytes.length; ) {
        const len = Math.min(CHUNK, bytes.length - done);
        const addr = offset + done;
        const rep = await this.#command(Raven.packet(cmd, len, addr, bytes.subarray(done, done + len)),
          { retry: false, timeoutMs: WRITE_TIMEOUT_MS });
        if (rep[5] !== (addr & 0xff) || rep[6] !== ((addr >> 8) & 0xff)) {
          throw new Error(t("eco inesperado na escrita 0x{0} @{1}: {2}", [hex(cmd), addr, hexdump(rep.subarray(0, 8))]));
        }
        done += len;
        onProgress(done / bytes.length);
      }
    });
    this.onLog(t("gravou 0x{0} @{1} ({2} B)", [hex(cmd), offset, bytes.length]));
    const stored = await this.session(() => this.read(READ_OF[cmd], offset, bytes.length));
    const bad = stored.findIndex((b, i) => b !== bytes[i]);
    if (bad >= 0) {
      throw new Error(t("verificação falhou em 0x{0} @{1}: lido {2}, esperado {3}", [hex(cmd), offset + bad, hex(stored[bad]), hex(bytes[bad])]));
    }
    this.onLog(t("verificado 0x{0} @{1}", [hex(cmd), offset]));
    return stored;
  }

  /**
   * Reset de fábrica, como o driver oficial (fn 0x443540): `55 EE` sozinho, sem sessão,
   * depois ~6 s de espera. Exige `confirm === "RESET"` além da escrita ligada.
   */
  async factoryReset(confirm) {
    if (!this.#writes || confirm !== "RESET") throw new Error(t("reset de fábrica não autorizado"));
    try {
      await this.#command(Raven.packet(0xee), { retry: false, timeoutMs: 3000 });
    } catch (err) {
      if (err.code !== "timeout") throw err; // o teclado pode reiniciar antes de responder
    }
    this.onLog(t("reset de fábrica enviado (0xEE); aguardando o teclado"));
    await sleep(6000);
  }

  async firmware() {
    // O teclado devolve 35 B independentemente do tamanho pedido; peça folga.
    const rep = await this.session(() => this.read(CMD.FIRMWARE, 0, 48));
    const end = rep.indexOf(0);
    return new TextDecoder("latin1").decode(rep.subarray(0, end < 0 ? rep.length : end));
  }
}

export function matches(device) {
  return FILTERS.some((f) => device.vendorId === f.vendorId && device.productId === f.productId
    && (device.collections ?? []).some((c) => c.usagePage === f.usagePage && c.usage === f.usage));
}

export const hex = (n, w = 2) => n.toString(16).padStart(w, "0");
export const hexdump = (bytes) => Array.from(bytes, (b) => hex(b)).join(" ");
