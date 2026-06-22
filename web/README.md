# Alex 4 — Web port

Browser rewrite of *Alex the Allegator 4* in TypeScript (Canvas 2D + WebAudio).
The original C game logic and Allegro 4 / DUMB behavior are reimplemented faithfully;
the original art, sound, music and levels are extracted from the game's encrypted
Allegro datafiles by `tools/extract.mjs`.

## Run

```bash
cd web
npm install
npm run dev        # extracts assets, then starts Vite on http://localhost:5173
```

`npm run dev` / `npm run build` automatically run the extractor first, decoding
`../alex4src/data/*.dat` into `public/assets/` (palette, sprite atlases, fonts,
WAV sound effects, `.mod` music, and level data). Those outputs are derived and
git-ignored.

## Layout

| Path | Contents |
| --- | --- |
| `tools/extract.mjs` | Offline Allegro-datafile decoder (XOR + LZSS + container walk) |
| `src/engine/` | Allegro-compat layer: paletted framebuffer, blit, text, palette/fades, input, timing, audio |
| `src/game/` | Gameplay subsystems (mirrors the original C: map, player, actors, …) |
| `public/assets/` | Extractor output (generated) |

## Controls

Arrows move · **Alt** jump · **Left Ctrl** shoot · **Esc** pause · **Enter/Space** confirm.
A gamepad works too. In the level-select screen, **F1** enters the secret shooter
bonus stage.

## Status — complete

The full game is ported: intro story → title menu → all 12 levels (enemies, both
bosses, parallax, audio, scoring, save/progression) → high-score entry → scripted
ending, plus the shooter bonus stage. See [`../docs/PORTING_SPEC.md`](../docs/PORTING_SPEC.md)
for the architecture and milestone plan.

`npm test` runs the headless verification suite (physics, combat, campaign flow,
cutscene VM, high scores, shooter).
