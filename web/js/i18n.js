// Idiomas. O texto-fonte no código e no HTML é pt-BR; os outros idiomas ficam em
// ../locales/<idioma>.json como { "texto em pt-BR": "tradução" }. Parâmetros: {0}, {1}…
// O dicionário é carregado com top-level await, ANTES de qualquer módulo que importe este,
// então até as tabelas de rótulos (efeitos, funções, switches) já saem traduzidas.
// Trocar de idioma recarrega a página.

// Versão do deploy ("?v=<commit>"), carimbada pelo CI no index.html. Vai junto em todo
// arquivo que o app busca, para o cache do navegador nunca misturar versões.
export const VERSION = typeof window === "undefined" ? "" : new URL(import.meta.url).search;
export const asset = (path) => `${path}${VERSION}`;

export const LANGS = { "pt-BR": "Português (Brasil)", en: "English" };
export const SOURCE_LANG = "pt-BR";
const STORE = "raven68he:lang";

function pickLang() {
  if (typeof window === "undefined") return SOURCE_LANG;
  const saved = window.localStorage?.getItem(STORE);
  if (saved && saved in LANGS) return saved;
  return (navigator.language || "").toLowerCase().startsWith("pt") ? "pt-BR" : "en";
}

export const lang = pickLang();
let dict = {};
if (lang !== SOURCE_LANG && typeof window !== "undefined") {
  try {
    dict = await (await fetch(new URL(asset(`../locales/${lang}.json`), import.meta.url))).json();
  } catch {
    dict = {};
  }
}

/** Traduz um texto-fonte (pt-BR). Sem tradução, devolve o próprio texto. */
export function t(src, params) {
  let s = dict[src] ?? src;
  if (params) s = s.replace(/\{(\d+)\}/g, (_, i) => String(params[i] ?? ""));
  return s;
}

/** Milímetros com 2 casas no formato do idioma (1,50 / 1.50). */
export const fmtMm = (v) => new Intl.NumberFormat(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);

export function setLang(next) {
  window.localStorage.setItem(STORE, next);
  window.location.reload();
}

/** Traduz o HTML: [data-i18n] (texto), [data-i18n-title], [data-i18n-aria-label]. */
export function applyI18n(root = document) {
  document.documentElement.lang = lang;
  for (const el of root.querySelectorAll("[data-i18n]")) {
    el.dataset.i18nSrc ??= el.textContent.trim().replace(/\s+/g, " ");
    el.textContent = t(el.dataset.i18nSrc);
  }
  for (const attr of ["title", "aria-label"]) {
    for (const el of root.querySelectorAll(`[data-i18n-${attr}]`)) el.setAttribute(attr, t(el.getAttribute(`data-i18n-${attr}`)));
  }
}
