// Teclados suportados. Todos vêm no mesmo instalador oficial ("Raven Driver" 1.0.1.1), que
// liga cada ID USB a um layout (strings do executável). Só o Raven68 HE foi testado.
import { t } from "./i18n.js";

export const VENDOR_ID = 0x19f5;

export const MODELS = [
  { productId: 0xfe20, name: "Raven68 HE", layout: "raven68", verified: true },
  { productId: 0xfed0, name: "Raven61 HE", layout: "raven61", verified: false },
  { productId: 0xfeb1, name: "ABT68", layout: "abt68", verified: false },
];

export const modelFor = (productId) => MODELS.find((m) => m.productId === productId) ?? null;

export const modelStatus = (m) => (m.verified ? "" : t("modelo ainda não testado: confira tudo antes de gravar"));
