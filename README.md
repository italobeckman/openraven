# OpenRaven

An open, browser-based configurator for the **Raven68 HE** magnetic (Hall effect)
keyboard, built so that owners on **Linux, macOS and Windows** can do what the
Windows-only vendor driver does. It runs entirely in the browser over WebHID and
stores everything on the keyboard.

[Português (Brasil)](README.pt-BR.md)

## Supported keyboards

| USB ID | Model | Status |
| --- | --- | --- |
| `19F5:FE20` | Raven68 HE | tested on firmware V1.11 (Dec 26 2024) |
| `19F5:FED0` | Raven61 HE | same vendor driver and protocol; **not tested yet** |
| `19F5:FEB1` | ABT68 | same vendor driver and protocol; **not tested yet** |

All three ship in the same vendor package ("Raven Driver" 1.0.1.1). If you own a
Raven61 HE or an ABT68, please open an issue with what works and what does not.
Other boards built on the same G-COME platform but with a three-profile memory map
(ZUOYA HE30, EPOMAKER HE30/GT60, some DrunkDeer) are served by
[OpenHElity](https://github.com/sourgreis/openhelity).

See [`docs/hardware.md`](docs/hardware.md) for details.

## Features

- **Keys**: remap every key on four layers (Base, Fn, 2, 3): keys, modifiers, media,
  keyboard functions. Shows what is stored, what is pending and the factory value.
- **Performance**: per-key actuation point, Rapid Trigger (press / release sensitivity),
  full-stroke Rapid Trigger, switch type (all seven types of the vendor driver).
  Multi-select with click, Ctrl+click, Shift+click, drag and quick groups (WASD, arrows…).
- **Live depth**: each key fills as you press it, with the actuation mark and a 3-second graph.
- **Advanced keys**: Snap Tap (SOCD) with priority, Rappy Snappy, Mod-Tap, Toggle, DKS.
- **Macros**: ten slots, recorded from the keyboard, editable delays, bound to any key.
- **Lighting**: 23 effects plus music rhythm, brightness, speed, per-key colours.
- **Settings**: polling rate (8000/4000/2000/1000 Hz), debounce, bottom-out trigger.
- **Backups**: export/import JSON, automatic backup before every write, factory reset.
- **Safety**: nothing is written without a review; every bank is read back and compared;
  only commands observed in the vendor driver are allowed; the calibration area is never
  written; firmware update is out of scope.
- English and Portuguese (Brazil). Optional animations that follow your system's
  reduced-motion setting.

## Use it

Open the published page in a Chromium-based desktop browser (Chrome, Edge, Brave, Opera)
and click **Connect keyboard**. Firefox and Safari do not support WebHID.

**Windows and macOS:** nothing to install. Close the official Raven driver first: both talk
over the same channel and would mix up each other's replies.

**Linux:** give your user access to the keyboard's HID interface once (the app shows these
steps if the browser cannot open the keyboard). Flatpak and Snap browsers cannot reach HID
devices; use your distribution's native Chrome/Chromium package.

```sh
echo 'SUBSYSTEM=="hidraw", ATTRS{idVendor}=="19f5", TAG+="uaccess"' | sudo tee /etc/udev/rules.d/70-raven-he.rules
sudo udevadm control --reload && sudo udevadm trigger
```

## Run locally

```sh
./serve.sh        # http://localhost:8068
npm test          # protocol codecs and safety checks (Node 22+)
npm run check     # module syntax and translations
```

No build step and no dependencies: plain ES modules, HTML and CSS.

## Documentation

| Path | Contents |
| --- | --- |
| [`docs/protocol.md`](docs/protocol.md) | the USB protocol, memory banks and record formats |
| [`docs/hardware.md`](docs/hardware.md) | models, chip, platform and sibling keyboards |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | development, translations, adding a model, research tools |

## Disclaimer

This is an independent project. It is not affiliated with, endorsed by or supported by
Raven, CIY, Teamwolf or G-COME; their names are used only to say which hardware this works
with. The protocol was worked out independently, for interoperability, by observing the
vendor driver's USB traffic and reading its data files. Key coordinates of the drawn
layouts are derived from the vendor driver's layout files.

Writing settings changes what is stored on the keyboard. The software is provided as is,
without warranty of any kind. Use it at your own risk.

## License

[MIT](LICENSE).
