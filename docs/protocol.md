# Protocol

Raven68 HE (`19F5:FE20`), firmware `HALL_HS_USB_KB,Dec 26 2024`. Worked out by capturing the
vendor driver's USB traffic (usbmon, VM with USB pass-through) while changing one setting at
a time, and confirmed by writing from Linux and reading back. Everything here is implemented
in `web/js/hid.js`, `model.js`, `advanced.js` and `live.js`, and covered by `tests/`.

## Transport

Interface 1, usage page `0x0001`, usage `0x0000`. 64-byte output and input reports, no report ID.

```
request  55 cmd 00 cks len addr_lo addr_hi 00  data…(≤56 B)
reply    AA cmd 00 cks len addr_lo addr_hi 00  data…
cks = (sum of bytes 4..63) & 0xFF
```

Every command is acknowledged with `AA <cmd>`. Reads and writes are wrapped in a session:
`55 01` (open) … `55 02` (close). Larger banks are moved in chunks of 56 bytes, addressed
by byte offset.

## Commands

| Read | Write | Bank | Size used | Notes |
| --- | --- | --- | --- | --- |
| `03` | | firmware string | 35 B | |
| `05` | `06` | settings | 32 B | |
| `07` | | factory keymap | base @0, Fn @0x200 | read-only |
| `08` | `09` | keymap | 4 layers × 0x200 (384 B used each) | |
| `0A` | `0B` | per-key colour | 3 B × matrix position | |
| `0C` | `0D` | macros | 2048 B | |
| `A0` | `A1` | key travel | 8 B × 128 positions | |
| `A2` | `A3` | DKS | **1008 B** | `A2`@1008 already aliases the pair bank; per-key calibration (float32) lives at `A2`@2048–3071. Never write beyond 1008. |
| `A4` | `A5` | pairs (Mod-Tap, Rappy Snappy, SOCD) | 256 B | |
| `A6` | `A7` | toggle | 128 B | |
| | `A8` | calibration keep-alive | — | sent repeatedly while calibrating |
| | `A9` | stop calibration | — | |
| | `EE` | factory reset | — | sent **outside** a session; the keyboard needs ~6 s |

The vendor driver clears `A3`, `A5`, `A7` and `0D` before `EE`, then rereads everything.
Unsolicited input reports starting with `A0` are live telemetry (see below).

## Settings (32 B)

| Byte | Meaning |
| --- | --- |
| 4 | polling: `01` 8000 Hz, `02` 4000, `03` 2000, `04` 1000 (the keyboard re-enumerates after a change) |
| 7 | bit 1 always trigger at bottom · bit 3 live telemetry · bits 5–7 debounce (0 high, 1 medium, 2 low) |
| 8 | lighting effect (table below) |
| 9 | brightness 0–100 |
| 10 | speed, inverted: `00` fastest … `04` slowest |

Effects: `00` per-key colours, `01` spectrum, `02` staircase, `03` static, `04` breathing,
`05` hundred flowers, `06` wave, `07` up-and-down wave, `08` fountain, `09` galaxy,
`0A` rotation, `0B` tide, `0C` sea wave, `0D` ripple, `0E` constant ripple, `0F` single point,
`10` grid, `11` piano, `12` flowing light, `13` falling rain, `14` starlight, `15` fireworks,
`16` wave band, `80` music rhythm, `FF` off. All codes confirmed by capture.

## Keymap entries (3 B per matrix position)

| Bytes | Meaning |
| --- | --- |
| `10 mods hid` | key with modifier mask (`hid` = 0 for a bare modifier) |
| `30 lo hi` | consumer (media) usage, little-endian |
| `F0 code 00` | keyboard function (lighting, Win lock, …); `F0 FF n` = momentary layer *n* (Fn = `F0 FF 01`) |
| `90 slot hid` | DKS |
| `91 slot hid` | Toggle |
| `92 slot t` | Mod-Tap, hold time = t × 10 ms |
| `93 slot pos` | Rappy Snappy, `pos` = partner's matrix position |
| `94 slot pos` | Snap Tap (SOCD), `pos` = partner's matrix position |
| `70 slot n` | macro, repeated *n* times (documented for the HE30; unconfirmed here) |
| `FF FF FF` | empty |

The Base layer must keep at least one `F0 FF 01`, or the Fn layer becomes unreachable.

## Key travel (8 B per position)

| Byte | Meaning |
| --- | --- |
| 0 low nibble | switch: 0 Magnetic Orange, 1 Gateron Magnetic White, 2 Magnetic Jade, 3 Light Breeze (factory), 4 Light Breeze V2, 5 GEON RAW HE, 6 TTC Magneto |
| 1 low nibble | mode: 0 no Rapid Trigger, 1 Rapid Trigger, 2 full-stroke Rapid Trigger |
| 1 high nibble | SOCD priority: 0 last pressed, 1 this key, 2 partner |
| 2–7 | 9-bit actuation, press and release sensitivity, in 0.02 mm steps stored as steps − 1, plus precision and dead-zone fields |

Limits: actuation 0.10–2.86 mm, sensitivity 0.02–2.00 mm. The vendor driver resets
actuation to 1.40 mm when the switch type changes, and asks for a recalibration.
It also leaves the SOCD priority behind when an SOCD pair is removed; this app clears it.

## Advanced key slots

- **Pairs** (`A4`/`A5`), 6 B per slot = two keymap entries. Mod-Tap: tap action, hold action.
  Rappy Snappy and SOCD: one slot per key of the pair, each holding (own key, partner key).
- **Toggle** (`A6`/`A7`), 3 B per slot = the action that stays latched.
- **DKS** (`A2`/`A3`), 24 B per slot: four points in 0.1 mm (press 1, press 2, release 2,
  release 1), then four × (keymap entry 3 B + state u16 LE). State has three bits per event
  *k* at bits 3k…3k+2: 1 fire, 2 hold afterwards, 4 hold until the next event.

Removing an advanced key only restores the plain keymap entry; the slot stays in the bank.
Free slots are found by scanning the keymap entries of all layers.

## Macros (`0C`/`0D`)

Ten u16 little-endian pointers at offset 0 (M1–M10), records from offset 64. Each record is
4 B: `delay_lo delay_hi flags value`. Flags: bits 0–5 kind (1 modifier with a one-bit mask,
2 HID key), bit 6 press (clear = release), bit 7 last record. Empty macros point to the end of
the used area. The vendor driver writes the whole bank; this app produces identical bytes.

## Live telemetry

With settings byte 7 bit 3 set, the keyboard streams input reports:

| Byte | Meaning |
| --- | --- |
| 0 | `A0` |
| 1–3 | keymap entry of the key (identifies it) |
| 6–7 | depth, big-endian, in 0.02 mm (0–200) |
| 9 | `01` actuated, `FF` released |
| 14–15 | full travel |
| 18–19 | sensor rest value |
