# OpenRaven

Configurador aberto, no navegador, para o teclado magnético (Hall effect) **Raven68 HE**.
Feito para que quem usa **Linux, macOS ou Windows** possa fazer o que o driver oficial,
só para Windows, faz. Roda inteiro no navegador, via WebHID, e guarda tudo no teclado.

[English](README.md)

## Teclados suportados

| ID USB | Modelo | Situação |
| --- | --- | --- |
| `19F5:FE20` | Raven68 HE | testado no firmware V1.11 (26/12/2024) |
| `19F5:FED0` | Raven61 HE | mesmo driver oficial e protocolo; **ainda não testado** |
| `19F5:FEB1` | ABT68 | mesmo driver oficial e protocolo; **ainda não testado** |

Se você tem um Raven61 HE ou um ABT68, abra uma issue contando o que funcionou. Teclados da
mesma plataforma G-COME com memória de três perfis (ZUOYA HE30, EPOMAKER HE30/GT60, alguns
DrunkDeer) são atendidos pelo [OpenHElity](https://github.com/sourgreis/openhelity).

## Funções

- **Teclas:** remapeia todas as teclas em quatro camadas (Base, Fn, 2 e 3).
- **Desempenho:** atuação por tecla, Rapid Trigger (pressionar e soltar), full stroke e tipo
  de switch (os sete do driver oficial). Seleção com clique, Ctrl, Shift, arrastar e grupos.
- **Profundidade ao vivo:** a tecla "desce" enquanto você aperta, com a marca de atuação e gráfico.
- **Teclas avançadas:** Snap Tap (SOCD) com prioridade, Rappy Snappy, Mod-Tap, Toggle e DKS.
- **Macros:** dez slots, gravados do teclado, com atrasos editáveis e ligados a qualquer tecla.
- **Luz:** 23 efeitos mais ritmo musical, brilho, velocidade e cor por tecla.
- **Configuração:** polling (8000/4000/2000/1000 Hz), debounce e disparo no fundo do curso.
- **Backups:** exportar e importar JSON, backup automático antes de gravar e reset de fábrica.
- **Segurança:** nada é gravado sem revisão; cada banco é relido e conferido; só comandos vistos
  no driver oficial são aceitos; a área de calibração nunca é gravada.
- Português (Brasil) e inglês. Animações opcionais.

## Como usar

Abra a página publicada num navegador Chromium no computador (Chrome, Edge, Brave, Opera) e
clique em **Conectar teclado**.

**Windows e macOS:** não precisa instalar nada. Feche o driver oficial do Raven antes: os dois
usam o mesmo canal e um atrapalha as respostas do outro.

**Linux:** libere o acesso ao teclado uma vez (o app mostra estes passos se o navegador não
conseguir abrir o teclado). Navegadores via Flatpak ou Snap não acessam HID; use o pacote nativo.

```sh
echo 'SUBSYSTEM=="hidraw", ATTRS{idVendor}=="19f5", TAG+="uaccess"' | sudo tee /etc/udev/rules.d/70-raven-he.rules
sudo udevadm control --reload && sudo udevadm trigger
```

Para rodar localmente: `./serve.sh` (http://localhost:8068), `npm test` e `npm run check`.

## Aviso

Projeto independente, sem vínculo com Raven, CIY, Teamwolf ou G-COME. O protocolo foi
descoberto de forma independente, para interoperabilidade. Gravar configurações muda o que
fica no teclado; use por sua conta e risco. Licença [MIT](LICENSE).
