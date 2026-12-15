# Hardware

## Raven68 HE

| | |
| --- | --- |
| USB ID | `19F5:FE20`, product string "G-COME Raven68 HE" |
| MCU | WCH CH32V30x (RISC-V) |
| Firmware | `HALL_HS_USB_KB,Dec 26 2024` (shown by the vendor driver as V1.11) |
| Switches | Hall effect, 4.0 mm travel, sold with Gateron Magnetic White or Light Breeze |
| Polling | 1000 / 2000 / 4000 / 8000 Hz |
| Profiles | one (the HE30-family boards have three) |

The keyboard exposes several HID interfaces. Configuration uses interface 1: a vendor
collection with usage page `0x0001`, usage `0x0000`, 64-byte input and output reports
without a report ID.

## Same driver, same protocol

The vendor package "Raven Driver" 1.0.1.1 maps three USB IDs to layout files:

| USB ID | Model | Layout | Status |
| --- | --- | --- | --- |
| `19F5:FE20` | Raven68 HE | 68 keys | tested |
| `19F5:FED0` | Raven61 HE | 61 keys (60 %) | expected to work, untested |
| `19F5:FEB1` | ABT68 | 68 keys | expected to work, untested |

Because the driver handles all three with the same code path, they should share the
protocol in `protocol.md`. Until someone tests them they are marked untested in the app,
which shows a warning when one connects.

## Related but different

Several boards share the vendor (`19F5`), the packet format (`55 … / AA …`) and most
command numbers, but use a **three-profile memory map** with different offsets. Writing
Raven offsets to them would corrupt their configuration, so this app refuses them:

| USB ID | Board | Use |
| --- | --- | --- |
| `19F5:FD50` | ZUOYA HE30 | [OpenHElity](https://github.com/sourgreis/openhelity) |
| `19F5:FB27`, `19F5:FB4C` | EPOMAKER HE30 | OpenHElity |
| `19F5:FB79` | EPOMAKER GT60 | OpenHElity |
| `19F5:FB5C` | DrunkDeer (some) | OpenHElity |

Supporting one of them here would mean adding a per-model memory map; the record formats
(keymap entries, travel records, lighting effects) are largely the same.
