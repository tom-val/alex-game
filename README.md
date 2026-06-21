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

## Porting approach (work in progress)

The game is being compiled to WebAssembly with [Emscripten](https://emscripten.org).
Rather than rewriting the game, the original C is compiled almost unchanged against a
small compatibility layer that re-implements the subset of the Allegro 4 and DUMB
APIs the game actually uses:

* **Graphics** — an 8-bit paletted, 160×120 software framebuffer (the game's native
  resolution) presented to an HTML `<canvas>`.
* **Input** — keyboard (and optionally touch) mapped onto Allegro's `key[]` array.
* **Timing** — Allegro's `install_int` timers driven by the browser animation loop
  (50 Hz logic tick, as in the original).
* **Audio** — Allegro `SAMPLE` playback plus DUMB module music, mixed and sent to
  Web Audio.
* **Data** — the original encrypted/compressed Allegro datafiles are read at runtime
  by a vendored copy of Allegro's packfile/LZSS/datafile reader.
