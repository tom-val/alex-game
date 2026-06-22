# Alex the Allegator 4 — Browser Port

A port of **Alex the Allegator 4** (a retro GameBoy-style platformer) to run in the
web browser via WebAssembly.

The original game is © Johan Peitz / [Free Lunch Design](http://www.freelunchdesign.com),
2003, written in C using the [Allegro 4](https://liballeg.org) and
[DUMB](https://github.com/kode54/dumb) libraries. It was released under the
**GNU General Public License, version 2 (or later)**.

## Credits

| Role | Author |
| --- | --- |
| Code & design | Johan Peitz |
| Graphics | Johan Peitz |
| Music & sound effects | Anders Svensson |
| Publisher | Free Lunch Design |

## License

This repository — including the original game source under [`alex4src/`](alex4src/)
and all porting work — is licensed under the **GNU General Public License v2.0 or
later** (`SPDX-License-Identifier: GPL-2.0-or-later`). See [LICENSE](LICENSE) for the
full text.

Because the original code is GPL-licensed, this browser port is a derivative work
and is distributed under the same license. The original license document shipped
with the game is preserved at [`alex4src/license.txt`](alex4src/license.txt).

## Repository layout

| Path | Contents |
| --- | --- |
| `alex4src/` | The original, unmodified game sources, data files and docs |
| `alex4src/src/` | C source (`main.c`, `shooter.c`, `map.c`, …) |
| `alex4src/data/` | Allegro datafiles (`data.dat`, `maps.dat`, `sfx_22.dat`, …) |

The browser port is built on top of these sources; see the porting notes below as
the work progresses.

## The browser port

The game is reimplemented from scratch in **TypeScript** (Canvas 2D + WebAudio),
living in [`web/`](web/). The original C game logic and Allegro 4 / DUMB behavior
are reproduced faithfully; the original art, sound, music and levels are extracted
from the game's encrypted Allegro datafiles by an offline tool.

```bash
cd web && npm install && npm run dev    # http://localhost:5173
```

The port is **complete** — intro story, title menu, all 12 levels with enemies and
both bosses, parallax, audio (SFX + the original `.mod` music), scoring, save/
progression, high scores, the scripted ending, and the secret shooter bonus stage.

* **Graphics** — an 8-bit paletted, 160×120 software framebuffer (the game's native
  resolution) presented to an HTML `<canvas>`, integer-scaled and letterboxed.
* **Input** — keyboard / gamepad mapped onto an Allegro-style `key[]` array.
* **Timing** — a fixed 50 Hz logic tick driven by `requestAnimationFrame`; blocking
  screens are reimplemented as generators that yield once per tick.
* **Audio** — `SAMPLE` playback via WebAudio, module music via libopenmpt with
  start-at-order seeking.
* **Data** — the original password-encrypted, LZSS-compressed Allegro datafiles are
  decoded by [`web/tools/extract.mjs`](web/tools/extract.mjs) into web assets.

See [`docs/PORTING_SPEC.md`](docs/PORTING_SPEC.md) for the architecture and the
milestone plan, and [`web/README.md`](web/README.md) to run it.
