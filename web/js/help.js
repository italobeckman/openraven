// Ajuda quando a conexão falha. O caso comum é o Linux: os nós /dev/hidraw* são só do root
// até uma regra udev liberar o teclado para o usuário logado. Windows e macOS não pedem
// permissão para o canal de configuração (é uma coleção HID do fabricante, não a de teclado).
import { t } from "./i18n.js";

export const UDEV_RULE = 'SUBSYSTEM=="hidraw", ATTRS{idVendor}=="19f5", TAG+="uaccess"';
export const UDEV_COMMANDS = [
  `echo '${UDEV_RULE}' | sudo tee /etc/udev/rules.d/70-raven-he.rules`,
  "sudo udevadm control --reload && sudo udevadm trigger",
].join("\n");

export function platform(nav = globalThis.navigator) {
  const p = `${nav?.userAgentData?.platform ?? ""} ${nav?.platform ?? ""} ${nav?.userAgent ?? ""}`.toLowerCase();
  if (p.includes("android") || p.includes("cros")) return "other";
  if (p.includes("win")) return "windows";
  if (p.includes("mac")) return "mac";
  if (p.includes("linux")) return "linux";
  return "other";
}

/**
 * Descreve o que fazer depois de uma falha. stage: "open" (o sistema não deixou abrir)
 * ou "read" (abriu, mas o teclado não respondeu). Devolve { title, steps[], command? }.
 */
export function connectHelp(stage, os = platform()) {
  const closeOthers = t("Feche o driver oficial do Raven e outros programas de teclado: eles usam o mesmo canal e atrapalham as respostas.");
  const replug = t("Desconecte e reconecte o cabo do teclado e clique em Conectar teclado de novo.");
  if (stage === "read") {
    return { title: t("O teclado abriu, mas não respondeu."), steps: [closeOthers, t("Feche outras abas com este configurador aberto."), replug] };
  }
  if (os === "linux") {
    return {
      title: t("O Linux não deixou o navegador abrir o teclado."),
      steps: [
        t("No Linux, o acesso ao teclado precisa ser liberado uma vez por computador. Rode no terminal:"),
        replug,
        t("Chrome ou Chromium instalados por Flatpak ou Snap não enxergam o teclado mesmo assim; use o pacote nativo da distribuição."),
      ],
      command: UDEV_COMMANDS,
    };
  }
  if (os === "windows") {
    return {
      title: t("O Windows não deixou o navegador abrir o teclado."),
      steps: [closeOthers, replug, t("Se continuar, troque de porta USB (de preferência direto na placa-mãe) e reinicie o navegador.")],
    };
  }
  return { title: t("O sistema não deixou o navegador abrir o teclado."), steps: [closeOthers, replug, t("Se continuar, reinicie o navegador.")] };
}
