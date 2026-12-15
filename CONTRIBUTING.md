# Contributing

Thanks for helping. Issues and pull requests are welcome in English or Portuguese.

## Development

There is no build step. Serve `web/` over `http://localhost` (WebHID needs a secure context):

```sh
./serve.sh          # http://localhost:8068 (IPv4 and IPv6 loopback)
npm test            # node --test tests/*.test.mjs
npm run check       # module syntax + translation coverage
```

CI runs the same checks plus gitleaks on every pull request, and deploys `web/` to GitHub
Pages on every push to `main`.

Code style: plain ES modules, no dependencies, no frameworks. Keep the protocol code
(`hid.js`, `model.js`, `advanced.js`) free of DOM access so it stays testable in Node.

## Safety rules for protocol changes

1. New commands go through the allow-lists in `web/js/hid.js` and must have been observed
   in the vendor driver's USB traffic first. Write down the evidence in `docs/protocol.md`.
2. Every write is followed by a read-back comparison. Do not add writes that skip it.
3. The DKS bank (`A2`/`A3`) is capped at 1008 bytes: beyond that sit the pair bank and the
   per-key calibration. Never lift that cap.
4. Firmware update / bootloader commands are out of scope.
5. Add a test with real bytes (`tests/fixtures/`) for every new record format.

## Translations

Source strings are Portuguese (Brazil), wrapped with `t("…")` in JavaScript and marked with
`data-i18n`, `data-i18n-title` or `data-i18n-aria-label` in `index.html`. Each other language
is a flat JSON file in `web/locales/` mapping source → translation, with `{0}`, `{1}` placeholders.

To add a language:

1. `node tools/check-i18n.mjs --missing > web/locales/xx.json` and translate the values.
2. Add the code and native name to `LANGS` in `web/js/i18n.js`.
3. `npm run check` must report 0 missing and 0 placeholder mismatches.

## Adding a keyboard model

1. Add it to `web/js/models.js` (`productId`, name, layout file, `verified: false`).
2. Add a layout JSON in `web/layout/` (`tools/gen_layout.py` converts the vendor's layout XML).
3. Connect it, read everything (no writes) and compare the banks with `docs/protocol.md`.
4. Only set `verified: true` after reads, writes and read-backs worked on real hardware.

## Research tools

`tools/research/` holds the scripts used to map the protocol: a read-only dump over hidraw
(`dump.py`), a usbmon capture parser (`parse_capture.py`) and helpers to run the vendor
driver in a VirtualBox VM with USB pass-through and capture its traffic. They are Linux-only
and are not needed to use or develop the web app. Never commit captures, dumps of your own
keyboard, or vendor binaries.
