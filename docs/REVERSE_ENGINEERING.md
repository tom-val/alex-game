# Alex 4 — Reverse-Engineering Notes (per subsystem)

# survey:main-statemachine

I have read the entire file. Now producing the spec.

## Core Program Flow & State Machine (main.c / main.h)

Subsystem responsible for: program init/uninit, the global game-status state machine, all top-level screens (logo/intro script, title menu, level select, in-game loop, end-of-level cutscene, game over, win/ending, high-score entry, credits), fade routines, datafile loading, password/garble mechanism, level-file loading, and music orchestration.

---

### 1. Global Constants & Defines

#### 1.1 Version
- `GAME_VERSION_STR = "v1.1"`.

#### 1.2 Sample-id shortcuts (main.h) — indices into the `sfx[]` array
| Name | Value | Name | Value |
|---|---|---|---|
| `SMPL_STARTUP` | 0 | `SMPL_HEART` | 11 |
| `SMPL_POINT` | 1 | `SMPL_HURT` | 12 |
| `SMPL_JUMP` | 2 | `SMPL_XTRALIFE` | 13 |
| `SMPL_MASH` | 3 | `SMPL_CHERRY` | 14 |
| `SMPL_EAT` | 4 | `SMPL_MENU` | 15 |
| `SMPL_SPIT` | 5 | `SMPL_SHOOT` | 16 |
| `SMPL_A_DIE` | 6 | `SMPL_SPIN` | 17 |
| `SMPL_HIT` | 7 | `SMPL_STAR` | 18 |
| `SMPL_CRUSH` | 8 | `SMPL_CRUSH_LAND` | 19 |
| `SMPL_E_DIE` | 10 | `SMPL_PAUSE` | 20 |
| | | `SMPL_ENGINE` | 21 |
| | | `SMPL_CHOPPER` | 22 |
| | | `SMPL_SHIP` | 23 |
| | | `SMPL_TALK` | 24 |
| | | `SMPL_BEAM` | 25 |

Note: index **9 is unused** (gap between `SMPL_CRUSH=8` and `SMPL_E_DIE=10`). `MAX_SOUNDS = 32`. `sfx[]` is a 32-entry `SAMPLE*` array, all initialized `NULL`.

#### 1.3 Game-status states (`game_status` / function return values)
```
GS_OK            = 1   // normal/running
GS_GAMEOVER      = 2   // out of lives
GS_QUIT_GAME     = 3   // quit an in-progress game (pause-menu ESC, level-select ESC)
GS_QUIT_MENU     = 4   // quit the whole program (title menu QUIT)
GS_PLAY          = 5   // title menu -> start game
GS_LEVEL_DONE    = 6   // level win conditions met
GS_GAME_COMPLETE = 7   // all levels finished
GS_GAME_DIED     = 8   // player death fully resolved (fell off / dead body off-screen)
GS_SCORES        = 9   // show high-score tables
GS_EDIT          = 10  // title menu -> editor
```
Global: `int game_status = 0;`

#### 1.4 Module start orders (pattern positions into the IT/MOD music `data[MSC_GAME]`)
```
MOD_INTRO_SONG  = 0x00   (0)
MOD_MENU_SONG   = 0x08   (8)
MOD_BOSS_SONG   = 0x0c   (12)
MOD_OUTRO_SONG  = 0x11   (17)
MOD_PLAYER_DIES = 0x1a   (26)
MOD_LEVEL_DONE  = 0x1b   (27)
MOD_GAME_OVER   = 0x1c   (28)
MOD_LEVEL_SONG  = 0x1d   (29)
```
A single tracker module holds all songs; `start_music(order)` starts playback at the given pattern order using `dumb_it_start_at_order`.

#### 1.5 Bounding-box macro
```
check_bb_collision(x1,y1,w1,h1, x2,y2,w2,h2) =
  !( (x1>=x2+w2) || (x2>=x1+w1) || (y1>=y2+h2) || (y2>=y1+h1) )
```
Standard AABB overlap (true when overlapping).

---

### 2. Global Variables (main.c)

| Name | Type | Purpose |
|---|---|---|
| `game_status` | int | Master state-machine variable; see §1.3. |
| `data` | DATAFILE* | Main asset datafile (`data/data.dat`), password-protected. |
| `maps` | DATAFILE* | Original-campaign maps (`data/maps.dat`), password-protected. |
| `sfx_data` | DATAFILE* | Sound-effects datafile (`data/sfx_44.dat` or fallback `data/sfx_22.dat`). |
| `swap_screen` | BITMAP* | 160×120 8-bit offscreen framebuffer; everything renders here then is stretch-blit to `screen`. |
| `org_pal` | PALETTE | Backup of the datafile's original 256-entry palette (RGB 0–63 each); fade routines reference indices `org_pal[1..4]`. |
| `hscroll` | Tscroller | Title-screen horizontal text scroller. |
| `hisc_table` | Thisc* | Main high-score table. |
| `hisc_table_space` | Thisc* | Secondary ("space"/shooter) high-score table, shown only when `options.one_hundred`. |
| `working_directory` | char[1024] | Directory of the executable; `chdir`'d into at startup. |
| `map` | Tmap* | Current level map. |
| `ctrl` | Tcontrol | The single global input controller (keyboard + joystick). |
| `actor[MAX_ACTORS]` | Tactor[] | All actors; `actor[0]` is always Alex (the player). |
| `editing` | int | 1 while in the level editor, else 0. |
| `dp` (static) | AL_DUH_PLAYER* | Active DUMB music player instance. |
| `sr` (static) | DUH_SIGRENDERER* | DUMB sig-renderer. |
| `duh` (static) | DUH* | The music module (= `data[MSC_GAME].dat`). |
| `scroller_message[]` | char[] | The literal title-scroller string (credits/instructions, see §10). |
| `init_string[]` | char[] | Garbled datafile password seed: `"[YhJPJKUSY`0-'\"7 "` (see §6). |
| `level_files[256]` | char*[] | Resolved full paths to custom map files (strdup'd). |
| `num_levels` | int | Count of playable levels (campaign maps, or custom maps loaded). |
| `got_sound` | int | 1 if sound was successfully installed. |
| `options` | Toptions | Persisted config/progress (max_levels, stars[], cherries[], one_hundred, use_vsync). |
| `menu_choice` | int | Title-menu cursor (1=Play,2=Scores,3=Editor,4=Quit), init 1. |
| `playing_original_game` | int | 1 = campaign (datafile maps), 0 = custom maps from a .ini file; init 1. |
| `init_ok` | int | 1 once init completed; gates saving of options/highscores at exit. |

Cross-module globals referenced (defined elsewhere): `player` (Tplayer), `particle[MAX_PARTICLES]`, `bullet[MAX_BULLETS]`, and timer globals `cycle_count`, `logic_count`, `frame_count`, `game_count` (from timer.h). `cycle_count` is decremented by a 50 Hz timer ISR and is the heartbeat for all logic loops.

---

### 3. Timing Model (critical for TS port)

The engine uses a fixed **50 Hz logic tick**. A timer ISR increments `cycle_count` (and `game_count`) 50×/sec. The universal loop pattern is:
```
cycle_count = 0;
while (running) {
    while (cycle_count > 0) {   // catch up logic ticks
        logic_count++;
        ... one logic tick ...
        cycle_count--;
    }
    yield_timeslice();          // give CPU to OS
    frame_count++;
    draw_frame(...); blit_to_screen(...);  // render once per drawn frame
}
```
TS port: drive logic at a fixed 50 Hz accumulator; render on rAF. `game_count` is a free-running 50 Hz counter used for animations (e.g. `game_count & 32`, `game_count % 4`). Many busy-wait loops `while(!cycle_count);` block until the next tick — in TS these become "advance to next tick".

---

### 4. Initialization Sequence — `init_game(map_file)`

Returns TRUE/FALSE. Order is exact and load-bearing:

1. `text_mode(-1)`.
2. `garble_string(init_string, 53)` — un-garbles the datafile password in place (XOR; see §6).
3. `set_config_file("alex4.ini")` — all `get_config_int/string` calls read from this INI.
4. `set_window_close_button(FALSE)`.
5. `install_timers()`.
6. `set_color_depth(8)` — **8-bit paletted** throughout.
7. Allocate `swap_screen = create_bitmap(160,120)`; fail → message + FALSE.
8. `hisc_table = make_hisc_table()`; `hisc_table_space = make_hisc_table()`; fail → FALSE each.
9. Determine gfx resolution from INI:
   - `[graphics] fullscreen` (default 0). If set: `f_width`(640)/`f_height`(480). Else `w_width`(640)/`w_height`(480).
   - `set_gfx_mode(fullscreen ? GFX_AUTODETECT_FULLSCREEN : GFX_AUTODETECT_WINDOWED, w, h, 0, 0)`.
   - On failure: fall back to `640×480 windowed`, then `640×480 fullscreen`; final failure → FALSE.
10. Draw "loading..." centered text (system font) at (320,200) on swap_screen, blit to screen.
11. `set_display_switch_mode(SWITCH_PAUSE)`; register `display_switch_in` / `display_switch_out` callbacks (pause/resume music on focus loss; TS: pause audio on tab blur).
12. `set_window_title("Alex 4")`.
13. Register DUMB: `dumb_register_packfiles()`, `dumb_register_dat_mod(DUMB_DAT_MOD)`, `dumb_resampling_quality` (INI `[dumb] dumb_resampling_quality`, default 4), `dumb_it_max_to_mix` (default 128).
14. **Load main datafile** with password:
    ```
    packfile_password(init_string);
    data = load_datafile("data/data.dat");
    packfile_password(NULL);
    ```
    Fail → FALSE.
15. Load options: `pack_fopen("alex4.sav","rp")` → `load_options(&options,pf)`; else `reset_options(&options)`.
16. Load highscores: `pack_fopen("alex4.hi","rp")` → `load_hisc_table(hisc_table)` then `load_hisc_table(hisc_table_space)`; else reset both:
    - `reset_hisc_table(hisc_table, "alex", 25000, 5000)` then sort.
    - `reset_hisc_table(hisc_table_space, "Lola", 3000000, 600000)` then sort.
    (Args: name, top score, score step between ranks.)
17. Fix palette entries: set `data[0].dat` palette index 0 to RGB(0,0,0); `fix_gui_colors()` sets index 255→black, 254→white(63,63,63), `gui_fg_color=255`, `gui_bg_color=254`. `set_palette(data[0].dat)`.
18. **Splash screen**: `clear_to_color(swap_screen, 3)`; draw `data[FLD_LOGO]` centered at x=80 (offset to center on its width), y=50, with a 1px shadow (color 1) under the color-4 image; blit to screen.
19. **Load maps**:
    - Campaign (`playing_original_game`): `num_levels = -1` (to skip the trailing datafile end-object), then `maps = load_datafile_callback("data/maps.dat", count_maps_callback)` (callback increments `num_levels` per object) under password. Fail → FALSE.
    - Custom: verify `map_file` exists, `load_level_files(map_file)` (see §7). If `num_levels == 0` → error+FALSE; missing file → FALSE.
20. `install_keyboard()`, `install_mouse()`.
21. Copy `data[0].dat` palette → `org_pal` (all 256 entries, fields r/g/b each 0–63).
22. `init_control(&ctrl)`.
23. `install_joystick(JOY_TYPE_AUTODETECT)`; success → `ctrl.use_joy = 1`.
24. **Install sound**: `set_volume_per_voice(0)`. Select driver from INI `[sound] sound_device` (default 0):
    - 0/default → no sound (`got_sound=0`).
    - 1 → `DIGI_AUTODETECT`; 2 → `DIGI_DIRECTX(0)`; 3 → `DIGI_DIRECTAMX(0)`.
    - If a driver chosen, `install_sound(driver, MIDI_NONE, NULL)`; success → `got_sound=1`.
25. If `got_sound`:
    - `duh = data[MSC_GAME].dat` (the music module).
    - If INI `[sound] use_sound_datafile` (default 1): load `data/sfx_44.dat`; if missing, `data/sfx_22.dat` (22 kHz fallback) — both under password. Then **assign samples** by datafile object index (see §5).
    - Else load WAVs from disk path `[sound] sfx_path` (default `"sfx"`); filenames per §5.
26. `init_scroller(&hscroll, data[THE_FONT].dat, scroller_message, 160, 10, TRUE)` — width 160, y=10, looping.
27. `options.use_vsync = [graphics] vsync` (default 0).
28. `play_sound(sfx[SMPL_STARTUP])`; `wait_key(2)` (waits up to 2 s or any key/fire/jump); `fade_out_pal(100)`.
29. `init_ok = 1`; return TRUE.

#### 4.1 Sound-volume formulas
- `play_sound(s)`: `play_sample(s, [sound]sample_volume (default 100), pan=128, freq=1000, loop=0)`.
- `play_sound_ex(s,vol,freq,loop)`: effective volume `v = sample_volume * vol / 100.0`; pan 128.
- `adjust_sound_id_ex(id, x)` (positional, looping engine/chopper SFX):
  - `vol = MAX(100 - ABS(player.actor->x - x)/2, 0)`
  - `v = sample_volume * vol / 100.0`
  - `pan = MID(0, 128 + x - player.actor->x, 255)`
  - `adjust_sample(sfx[id], v, pan, 1000, 1)`.
- Music: `al_duh_encapsulate_sigrenderer(sr, [sound]music_volume(255)/255.0, [dumb]buffer_size(4096), [dumb]sound_freq(44100))`, stereo (2 channels).

---

### 5. Asset / Datafile Object Indices

Object names are enum constants from `../data/data.h` (the compiled datafile header). Referenced in main.c:

**Palette / fonts / logos**: `data[0]` = palette (RGB struct array, also GUI color fix target), `THE_FONT`, `FLD_LOGO`, `ALEX_LOGO`, `FLD_HEAD`, `POINTER`.

**Backgrounds**: `BG0` (far, scroll `>>3` mod 1280), `BG1` (mid, scroll `>>2` mod 640), `BG2` (near, scroll `>>1` mod 320), `INTRO_BG`, `ALEX_BG`, `ALEX`, `LOLA`.

**Status bar / HUD**: `HERO_NORM`, `HEART2`, `EGG`, `EGG2` (bullet sprite).

**Signs**: `GAME_OVER`, `LETSGO`, `LEVELCOMPLETE`, `ALL100`, `SHIP100`, `STAR`, `CHERRY`.

**Player frames** (assigned in `new_game`): `HERO000, HERO001, HERO002, HERO003`, plus `HERO_NORM` as frame[4].

**Enemy frames** (assigned in `init_map`): `ENEMY1_01..05`, `ENEMY2_01..05`, `ENEMY3`, `ENEMY4`, `ENEMY5_01`, `GUARD1_1..4`, `GUARD2_1a`, `GUARD2_1b`. Particle frame `PARTICLE_BOPP`.

**Music**: `MSC_GAME` (the whole module).

**Scripts**: `SCR_INTRO` (run at startup, campaign only), `SCR_OUTRO` (run on game-complete, campaign only). Both via `run_script((char*)data[...].dat, data)`.

**Script maps**: `SCRIPTMAP0 + n` — datafile map objects loaded when a script requests a map (via `new_level("datafile_index_string", -2, ...)` path; level_id < -1).

**Space high-score background**: external file `data/a45.dat`, object `"BG1"`, loaded on demand in `show_scores(space=1, …)` under password.

**Sample assignment from `sfx_data` (datafile object index → sfx[] slot):**
```
0 ->CHERRY   1 ->CHOPPER  2 ->CRUSH    3 ->A_DIE    4 ->EAT
5 ->BEAM     6 ->ENGINE   7 ->HEART    8 ->HIT      9 ->HURT
10->CRUSH_LAND 11->JUMP   12->E_DIE    13->MENU     14->PAUSE
15->POINT    16->SHIP     17->SHOOT    18->SPIT     19->STAR
20->STARTUP  21->MASH     22->TALK     23->SPIN     24->XTRALIFE
```
**Disk-WAV filenames** (when `use_sound_datafile=0`): startup.wav, point.wav, jump.wav, stomp.wav(MASH), eat.wav, spit.wav, die.wav(A_DIE), hit.wav, crush.wav, kill.wav(E_DIE), heart.wav, hurt.wav, xtralife.wav, cherry.wav, menu.wav, shoot.wav, turn.wav(SPIN), star.wav, impact.wav(CRUSH_LAND), pause.wav, engine.wav, chopper.wav, ship.wav, energy.wav(BEAM), alex.wav(TALK). (Note: TALK/alex.wav loaded only on disk path; not all of these have datafile equivalents but the datafile path also assigns TALK from object 22.)

---

### 6. Password / Garble Mechanism

- `init_string` literal: `"[YhJPJKUSY`0-'\"7 "` (17 chars incl. trailing space; contains an embedded backtick and an escaped double-quote).
- `garble_string(str, key)`: for each char index i: `str[i] ^= (key + i)`. Self-inverse for a fixed key (XOR). Called once at init with `key=53` to produce the real password.
- The decoded `init_string` is used as `packfile_password(init_string)` around every protected datafile load (data.dat, maps.dat, sfx_*.dat, a45.dat), then `packfile_password(NULL)` afterward.
- TS port: replicate the XOR-decode of the 17 bytes with key 53 to obtain the password, then implement the matching Allegro packfile password/decryption (Allegro's XOR-based pack encryption) to read the .dat files — or pre-decrypt assets at build time. `get_init_string()` returns the (decoded) `init_string`; used by the scripting/editor subsystems too.

---

### 7. Level-File Loading (custom maps) — `load_level_files(filename)`

Parses the alex4-style map list file (e.g. an `.ini`/`.txt` passed as argv[1]):
1. `replace_filename(path, filename, "", 1024)` → directory prefix.
2. `num_levels = 0`.
3. Read lines until a line beginning with `"#start#"` (first 7 chars). If never found → error.
4. After `#start#`, each line until one beginning with `"#end#"` (first 5 chars) is a map filename:
   - `clear_trailing_whitespace(buf)` (replaces any space/tab/\n/\r with NUL — effectively truncates at first whitespace).
   - Full path = `path + filename`; `level_files[num_levels] = strdup(full_path)`.
   - If file `exists()`, `num_levels++`; else warn and skip (entry overwritten by next).
5. Close file.

`count_maps_callback(DATAFILE*)` (campaign): increments `num_levels` once per datafile map object during `load_datafile_callback`.

`set_map(Tmap *m)` simply sets the global `map = m`.

`MAX_LEVELS` (from elsewhere) bounds `options.stars[]`/`options.cherries[]` indexing and the per-level ace check.

---

### 8. Fade / Palette Routines (4-color logic palette)

The game's visible art uses only palette indices **1–4** (1=darkest/outline, 4=lightest/highlight). `org_pal[0..4]` hold the canonical RGB (0–63) values. Fades reassign live palette entries 1–4 by copying from `org_pal` entries, producing wipe-to-white or wipe-to-black ramps. There is **no per-component interpolation**; fades are discrete 3-step ramps with timed rests.

- `fade_rest(msec, duh_player)`: waits `msec/20` logic ticks (`cycle_count` heartbeat), polling music each tick. (≈ msec real-time at 50 Hz.)
- `fade_in_pal(delay)` — white → 4-color (3 steps): progressively set live `color[1]=org_pal[3]`; then `[1]=org_pal[2],[2]=org_pal[3]`; then `[1]=org_pal[1],[2]=org_pal[2],[3]=org_pal[3]`. Each step followed by `fade_rest(delay,dp)`.
- `fade_out_pal(delay)` — 4-color → white: `[1]=org_pal[2],[2]=org_pal[3],[3]=org_pal[4]`; then `[1]=org_pal[3],[2]=org_pal[4]`; then `[1]=org_pal[4]`.
- `fade_in_pal_black(delay, dp)` — black → 4-color: `[4]=org_pal[2]`; then `[3]=org_pal[2],[4]=org_pal[3]`; then `[2]=org_pal[2],[3]=org_pal[3],[4]=org_pal[4]`.
- `fade_out_pal_black(delay, dp)` — 4-color → black: `[2]=org_pal[1],[3]=org_pal[2],[4]=org_pal[3]`; then `[3]=org_pal[1],[4]=org_pal[2]`; then `[4]=org_pal[1]`.
- `wipe_pal()`: sets colors 1,2,3,4 all to `org_pal[4]` (instant white).
- `transform_bitmap(bmp, steps)`: per-pixel `c = clamp(c+steps, 1, 4)` over the whole bitmap (darken with steps<0 / lighten with >0); polls music per column. Used to darken backgrounds for pause/cutscene/credits overlays.

(`delay` typically 100; "bye-bye" and dead-fade use 200.)

---

### 9. Rendering Helpers

- `blit_to_screen(bmp)`: `acquire_screen()`; if `options.use_vsync` → `vsync()`; `stretch_blit(bmp, screen, 0,0,160,120, 0,0,SCREEN_W,SCREEN_H)`; release. (The 160×120 buffer is integer/non-integer scaled to window size.)
- `draw_frame(bmp, status_bar)`: draws 3 parallax background layers, the map, actors (1..MAX_ACTORS if active), particles, the player, bullets, then either the status bar (if `status_bar`) at y=110, a black bar (rectfill color 1, y 110–119) if not, or edit overlay if `editing`. Parallax offsets from `map->offset_x` (ox): `x0=(-ox%1280)>>3`, `x1=(-ox%640)>>2`, `x2=(-ox%320)>>1`. Each layer drawn twice (at x and x+160) for wraparound.
- `draw_status_bar(bmp, y)`: rectfill (0,y..159,y+9, color 1); flipped hero head; `lives`; `health` hearts at x=40+10·i, y-3; egg + `ammo`; right-aligned `score`.
- `textout_outline(bmp,txt,x,y)`: 4 shadow copies (color 1) at ±1 offsets + main (color 4). `textout_outline_center` centers via `text_length`.

---

### 10. Static Strings

- `scroller_message` (title scroller): `"Free Lunch Design presents Alex the Allegator 4 Guide Alex to the exit of each level Jump or shoot enemies picking up stars and cherries on the way Use arrows to move Alex, ALT to jump and Left CTRL to shoot, or use a gamepad or joystick Code and GFX by Johan Peitz Music and SFX by Anders Svensson "` (whitespace runs preserved as in source).
- Credits ("bye-bye") screen text (in `play()` on `GS_QUIT_MENU`): "Thanks for playing!", "Design, Code, GFX:", "Johan Peitz", "MUSIC, SFX:", "Anders Svensson".
- Custom ending text: "Congratulations!", "A winner is you!".
- High-score-name prompt: "Congratulations,", "You've got", "a high score!", "Enter your name:".

---

### 11. Top-Level State Machine & Screen Flow

#### 11.1 `main()`
1. `allegro_init()`.
2. `get_executable_name` → `working_directory`; `chdir(working_directory)`.
3. Truncate-create `log.txt`, write header.
4. **Argument-driven mode**: `argc==1` → `playing_original_game = TRUE` (campaign); else `FALSE` and `argv[1]` is the custom map-list file.
5. `init_game(campaign ? "maps from datafile please" : argv[1])`. On success:
   - **Campaign only**: `start_music(MOD_INTRO_SONG)`; `run_script(data[SCR_INTRO].dat, data)` — the intro cutscene; if it returns <0 (skipped), `fade_out_pal(100)`. `stop_music()`.
   - If `got_sound`: `start_music(MOD_MENU_SONG)`.
   - `while (do_main_menu() != GS_QUIT_MENU);` — **the main loop**: repeatedly run the title menu until it returns GS_QUIT_MENU.
6. On init failure: log + `allegro_message`.
7. `uninit_game()`, `allegro_exit()`, log "Done", return 0. `END_OF_MAIN()` (Allegro entry-point macro — in TS, ignore).

#### 11.2 `do_main_menu()` — Title + Menu (returns a GS_* status)
- Draw title (`draw_title`), fade in.
- 50 Hz loop while `status==GS_OK`:
  - Poll music; scroll the hscroll (`scroll_scroller(-1)`, restart when off-screen).
  - Menu navigation (gated by `count` debounce, set to 10 on action; cleared when no input held):
    - Up / KEY_UP: `menu_choice--` wrapping 1↔4. Down: `menu_choice++` wrapping.
    - Fire/Jump/SPACE/ENTER on choice: 1→`GS_PLAY`, 2→`GS_SCORES`, 3→`GS_EDIT`, 4→`GS_QUIT_MENU`. Plays MENU sfx.
    - ESC: if already on Quit (4) → `GS_QUIT_MENU`; else jump cursor to 4.
  - Live gfx-mode shortcuts: `1`→160×120 win, `2`→320×240 win, `3`→640×480 win, `4`→640×480 fullscreen (via `switch_gfx_mode`).
  - Render title each frame; pointer sprite bobs via `fixtoi(3·fcos(itofix(tick<<2)))`.
- After loop, branch on `status`:

  **GS_EDIT**: stop music, fix GUI colors, fade out. Create empty `create_map(50,7)`; `new_game(1)`, `init_player`, `init_map`, reset particles/bullets; `editing=TRUE`; `set_edit_mode(EDIT_MODE_DRAW)`, file "new.map"; fade in; `status = play(-1)`; `deinit_map`; restart MENU_SONG.

  **GS_PLAY**: fade out; `game_status=GS_OK`, `editing=FALSE`, `new_game(1)`.
  - **Level select** (campaign with `options.max_levels>0`): `level = select_starting_level() - 1`; fade out.
    - `-2` (i.e. select returned -1, ESC) → quit game.
    - `-101` (select returned -100, F1 secret) → stop music, `start_shooter(&ctrl, got_sound)` (the bonus shooter mini-game), then quit-game, restart menu music.
  - **Play loop** (`while game_status ∈ {GS_OK, GS_LEVEL_DONE}`):
    - Load level: campaign → `new_level("datafile", level, 1)` (uses `maps[level]`); custom → set edit path, `new_level(level_files[level], -1, 1)`.
    - Music: `map->boss_level` → `MOD_BOSS_SONG`, else `MOD_LEVEL_SONG`.
    - `show_lets_go()` (intro banner), then `status = play(level)`, then `deinit_map`.
    - Outcome handling:
      - `GS_GAME_DIED`: if `player.lives==0` → `game_status=GS_GAMEOVER`; else `game_status=GS_OK`, fade out (retry same level).
      - `GS_QUIT_GAME`: stop music, fade out, restart MENU_SONG.
      - else (level complete): stop music. Campaign progress: if all cherries taken `options.cherries[level]=100`; if all stars `options.stars[level]=100`; if every level aced → `options.one_hundred=1`. `level++`; `show_cutscene(level)`; if `level==num_levels` → `GS_GAME_COMPLETE`; else if `level>options.max_levels` → `options.max_levels=level`. Fade out, save options to `alex4.sav`.
  - **End of run** (GS_GAMEOVER or GS_GAME_COMPLETE):
    - GS_GAMEOVER → `show_game_over()`.
    - GS_GAME_COMPLETE → campaign: `start_music(MOD_OUTRO_SONG)`, `run_script(data[SCR_OUTRO].dat, data)`, stop; custom: `show_custom_ending()`; then clear to color 4.
    - Stop music. Build `Thisc post{ level=level+1, score=player.score }`. If `qualify_hisc_table(hisc_table, post)`: fade out, `get_player_name(post.name)`, `enter_hisc_table` + sort.
    - Restart MENU_SONG; `status = GS_SCORES`.

  **GS_SCORES** (reachable from menu or post-game): fade out; `show_scores(0, hisc_table)`; if `options.one_hundred` also `show_scores(1, hisc_table_space)`.

  **GS_QUIT_MENU**: stop music, fade out; draw "bye-bye"/credits screen over darkened INTRO_BG; fade in; wait until ESC or `cycle_count>=200` (~4 s); fade out; clear screen.

- Returns `status` to `main`.

#### 11.3 `play(level)` — In-Game Loop (returns GS_*)
`game_status=GS_OK`; 50 Hz loop while `game_status==GS_OK`:
- Per tick: poll music. If custom & not editing and `KEY_F1` → enter editor mid-play (`editing=1`, stop music, set draw mode).
- **Not editing**: `update_player()`; if newly dead and not already, start `MOD_PLAYER_DIES` (lives>0) or `MOD_GAME_OVER` (lives==0). If `player.actor->y>160`: if alive → kill, set y=150, dy=-20, A_DIE sfx; if already dead → `game_status=GS_GAME_DIED`. `calculate_camera_pos`. Update actors (guards always; others only within `[offset_x-32, offset_x+192]`). Apply queued `player.dy`. Update particles, bullets. Collisions: `check_bullets_with_enemies`, `check_alex_with_enemies`, `check_bullets_with_alex`. Win: if `num_enemies==0` set the KILL_ALL win bit; if `win_conditions_fullfilled==win_conditions` → `GS_LEVEL_DONE`.
- **Editing**: pin player to map start, `update_edit_mode`.
- Common: `KEY_ESC` → `do_pause_menu(swap_screen)` then reset `cycle_count`. `KEY_F12` → `take_screenshot` (writes `a4_NNN.pcx`, 000–999).
- Render each frame.
- Returns `game_status` (GS_GAME_DIED, GS_LEVEL_DONE, GS_QUIT_GAME, GS_GAMEOVER).

#### 11.4 `do_pause_menu(bg)` (returns 1 resume / -1 quit)
Pause music + PAUSE sfx; darken bg via `transform_bitmap(-1)`; overlay text ("<<< GAME PAUSED >>>" or editor variant, "esc to quit", "any key to resume"); wait for ESC release; then any key/fire/jump → resume (PAUSE sfx), ESC → `game_status=GS_QUIT_GAME` + MENU sfx. Resume music.

#### 11.5 `select_starting_level()` (returns chosen level number, or -1 ESC, or -100 secret shooter)
Left/Right change level (1..`max_levels+1`), debounced by `counter`. Jump/Fire/SPACE/ENTER confirm. ESC → -1. F1 (only if `options.one_hundred`) → -100 (shooter). Draws via `draw_select_starting_level` showing per-level star/cherry-aced icons (or SHIP100 blinking when one_hundred).

#### 11.6 Cutscene / banner sequences
- `show_lets_go()`: scrolls the LETSGO sign in, holds (wait>50), then map name drops in; modes 0→3.
- `show_game_over()`: scrolls GAME_OVER sign in, holds (wait>120) or ESC, exits.
- `show_cutscene(level)`: end-of-level scoring tally. Starts `MOD_LEVEL_DONE`. Darkens prior frame. Scoring: `_level=level*100`, `_lives=lives*100`, `_stars=stars_taken*100`, `_cherries=cherries_taken*10`. After the panel scrolls in (mode 0→1, x steps of 8 to 0), waits for input or auto-advances (`my_counter>200`) to mode 2, then every 4th `game_count` tick decrements each remaining bucket (score +100/+100/+100/+10 respectively), playing POINT sfx, until all empty → mode 3. `wait_key(5)`, stop music. (Note operator-precedence quirk: the `mode==1 && (keypressed||fire||jump) || my_counter>200` condition can advance even in mode 0 once `my_counter>200`.)
- `show_custom_ending()`: animated heads orbiting (radius `70 + 20·fcos(game_count>>1)+20·fsin(game_count/2.7)`, 8 heads at 32-unit angle steps), Alex+Lola sprites, congrats text; auto-exits after `wait=1000` ticks (~20 s) or any confirm/ESC.
- `show_scores(space, table)`: draws table over INTRO_BG (or space bg from `data/a45.dat` object "BG1" when space), fade in, wait for jump/key, MENU sfx, fade out.

#### 11.7 High-score name entry — `get_string(...)` / `get_player_name(name)`
On-screen letter selector. `letters = "_abcdefghijklmnopqrstuvwxyz {}"`. Up/Right next letter, Down/Left prev (wrap), Jump/Fire commits current letter — `'{'` = backspace, `'}'` = done. Keyboard also works directly (printable chars, BACKSPACE, ENTER). `print_delay` debounce (8 ticks on move, 50 on commit). Max name length passed as 10. Runs at 50 Hz (`while(!cycle_count)` gate).

---

### 12. `new_game`, `new_level`, `init_player`, `init_map`, `deinit_map`

- `new_game(reset_player_data)`: if reset → `player.ammo=0, lives=2, score=0, health=1`. Always: `player.actor=&actor[0]`, eat_counter=0; activate actor[0], assign data ptr and frames HERO000..003 + HERO_NORM (num_frames=4, anim_max=4).
- `init_player(p,m)`: place Alex at map start: `actor[0].x = m->start_x<<4` (if negative → direction=0 and negate, i.e. start facing left), `actor[0].y=(m->start_y<<4)+16`, dy=0, direction=1. Reset jumping/wounded/dy/ammo/eat_counter; status = (ammo?AC_FULL:AC_NORM); `health=MAX(health,1)`.
- `new_level(fname, level_id, draw)`: destroy old map; `level_id<0` → file (`-1`) or datafile script-map (`SCRIPTMAP0+atoi(fname)`); else `maps[level_id]`. Set `map->data`, `init_player`, compute initial `offset_x` (direction-dependent: `x-60` facing right, `x-85` facing left, clamped to `[0, width*16-160]`), `init_map`, reset particles/bullets, update actors with map, count stars/cherries on the map into `player.stars`/`player.cherries`. If `draw` → render + fade in.
- `init_map(m)`: clears win flags & enemy count, deactivates actors 1..N, then scans every tile and spawns enemies/guards by `type` (MAP_ENEMY1..6, MAP_GUARD1/2), assigning per-type frames, hitbox (w/h/ox/oy), and flags (ACF_JUMPABLE/FLATABLE/HURTS/SHOOTABLE/ROLLABLE/BOUNCEABLE/ROLLABLE_BACK). Guards have `energy` (GUARD1=100, GUARD2=150) and `hit_offset`; GUARD1 starts looping ENGINE sfx. (Full per-enemy table belongs to the actor subsystem spec, but indices/flags are listed in §5.)
- `deinit_map(m)`: stops any looping actor sounds (`actor[i].sound != -1`).

---

### 13. `uninit_game()`
Unload `data`, `maps`; destroy `map`; free `level_files[0..num_levels)`; **only if `init_ok`**: save options to `alex4.sav` and both hisc tables to `alex4.hi`. Unload `sfx_data` (or `destroy_sample` each non-datafile sample). `dumb_exit()`, `allegro_exit()`.

---

### 14. Browser-Relevant Notes / Platform Quirks
- **File I/O at startup**: reads `alex4.ini` (config), `alex4.sav` (options/progress), `alex4.hi` (highscores), and password-protected datafiles `data/data.dat`, `data/maps.dat`, `data/sfx_44.dat`|`sfx_22.dat`, optional `data/a45.dat`. Writes `log.txt`, `a4_NNN.pcx` screenshots, and saves `alex4.sav`/`alex4.hi` at exit and after each level. In TS: pre-extract assets; persist options/highscores in `localStorage`/IndexedDB. The "save after each level" must be preserved for progression.
- **Blocking waits**: `wait_key`, `fade_rest`, all `while(!cycle_count)` and `while(cycle_count<N)` loops, and the pause/score waits block on the 50 Hz timer. In a browser these must be re-expressed as async/state-driven loops driven by the fixed-step accumulator — no synchronous busy-wait.
- **Display switch callbacks** (`SWITCH_PAUSE`, in/out) ⇒ pause/resume audio on focus loss → map to `visibilitychange`/blur.
- **8-bit palette**: only indices 0–4 (game art), 254/255 (GUI), and full 256 for the loaded palette matter; all fades operate on indices 1–4 using `org_pal` RGB(0–63) values. WebAudio/Canvas port should emulate the discrete palette swaps for faithful fades, or precompute the 3 ramp frames.
- **Stretch scaling**: internal 160×120 always stretch-blit to a (default 640×480) window; non-integer scaling is original behavior.
- **`game_count`/`cycle_count`** are the only time bases; lock logic to exactly 50 Hz for faithful physics/animation timing.
- **Music** is one tracker module with multiple start-orders (§1.4); a WebAudio tracker player (or pre-rendered stems with loop points per order) is required.
- **Custom-map mode** is selected purely by presence of `argv[1]`; in browser, expose as an alternate entry that supplies a map-list file and disables campaign-only intro/outro scripts and progress saving in the same places the C does (`playing_original_game` guards).

---

# survey:main-gameloop-render

I have read both files completely. Here is the spec.

## In-Level Gameplay Loop & Rendering/Present Pipeline

Scope: `main.c` / `main.h`. Covers the per-frame in-level loop (`play`), the 50 Hz logic/render split, the rendering pipeline into `swap_screen`, parallax background, camera/scroll math, the present (stretch-blit) pipeline, palette fades, pause, and the animated title/menu/cutscene/ending visuals. Player physics and collision are documented here only as they appear inside `update_player`/collision functions in this file (the canonical physics subsystem may be split across `player.c`; everything here is what `main.c` actually executes).

---

### 1. Global timing model (50 Hz)

The game uses Allegro timer-driven counters declared in `timer.h` (not in these files) but referenced throughout:
- `cycle_count` — incremented by a 50 Hz hardware timer ISR. The main loops zero it, then spin `while(!cycle_count)` or drain `while(cycle_count > 0)` to pace logic at exactly 50 ticks/sec.
- `logic_count` — incremented once per logic tick (diagnostic/stat counter; drives nothing functional except being a running tick count).
- `frame_count` — incremented once per rendered frame (render-rate counter).
- `game_count` — a free-running counter (also incremented by the timer) used as the phase source for all sin/cos menu/ending animations.

**Logic vs render split (the universal pattern), used by `play`, `do_main_menu`, `show_lets_go`, `show_game_over`, `show_cutscene`, `show_custom_ending`, `select_starting_level`:**

```
cycle_count = 0;
while (running) {
    while (cycle_count > 0) {        // LOGIC: runs 0..N times to catch up to real time
        logic_count++;
        if (got_sound) al_poll_duh(dp);   // pump music each tick
        ... per-tick logic ...
        cycle_count--;
    }
    yield_timeslice();              // cooperative yield
    frame_count++;                  // (only in play/menu loops)
    draw_frame(swap_screen, ...);   // RENDER: once per outer iteration
    blit_to_screen(swap_screen);
}
```

Logic is decoupled from render: logic runs an integer number of 50 Hz ticks (possibly 0 if the host is fast, possibly several if it stalled). Render happens once per outer pass regardless. **Browser port:** drive logic with a fixed-timestep accumulator at 20 ms (50 Hz); render via `requestAnimationFrame`. `al_poll_duh` (music pump) must be called once per logic tick for music timing fidelity. `yield_timeslice()` is a no-op in a browser.

---

### 2. Screen / framebuffer constants

- Logical framebuffer: `swap_screen` = BITMAP 160×120, 8-bit paletted (`create_bitmap(160,120)` after `set_color_depth(8)`).
- Physical screen: `screen` is `SCREEN_W × SCREEN_H` (default 640×480; configurable via `alex4.ini` `[graphics]` keys `w_width/w_height` or `f_width/f_height`). All gameplay is rendered at 160×120 then stretched.
- HUD/status bar occupies framebuffer rows y=110..119 (10 px tall); play area is effectively rows 0..109.

### 3. Present pipeline — `blit_to_screen(BITMAP *bmp)`

```c
acquire_screen();
if (options.use_vsync) vsync();
stretch_blit(bmp, screen, 0,0, bmp->w, bmp->h, 0,0, SCREEN_W, SCREEN_H);
release_screen();
```
- Stretches the full 160×120 source to the full physical screen (640×480 → 4× integer scale by default, but any size — non-integer scale possible).
- `vsync()` only when `options.use_vsync` (set from `[graphics] vsync`, default 0).
- **Browser:** draw the 160×120 ImageData/offscreen canvas, then `ctx.drawImage` scaled to canvas size with `imageSmoothingEnabled=false` (nearest-neighbor; Allegro `stretch_blit` is nearest-neighbor). vsync maps to rAF.

### 4. Palette model & the 4-color gameplay palette

- The game is paletted. `data[0].dat` is the master PALETTE (RGB[256], Allegro 6-bit components 0..63). `org_pal[256]` is a saved copy made at init.
- Gameplay uses only palette indices **0,1,2,3,4** meaningfully:
  - Index 0 = transparent (Allegro masked sprite color) and forced to RGB black `(0,0,0)`.
  - Indices 1,2,3,4 = the 4 visible "ink" colors (1 = darkest, 4 = lightest/white). `org_pal[1..4]` hold the true colors.
- GUI colors patched: index 255 = black `(0,0,0)`, index 254 = white `(63,63,63)`; `gui_fg_color=255`, `gui_bg_color=254` (`fix_gui_colors`).
- `rectfill(..., color 1)` is the dark "background ink"; HUD background is color 1; text is usually color 4 with color-1 outline.

**Fades are implemented by rewriting palette entries 1..4 to other org_pal slots (no per-pixel blending):**

- `fade_in_pal(delay)` — fade FROM white TO the 4-color palette, in 3 steps. Each step calls `set_color` then `fade_rest(delay, dp)`:
  - Step1: `col1=org_pal[3]`
  - Step2: `col1=org_pal[2], col2=org_pal[3]`
  - Step3: `col1=org_pal[1], col2=org_pal[2], col3=org_pal[3]` (col4 already = white = org_pal[4]).
- `fade_out_pal(delay)` — fade 4-color → white:
  - Step1: `col1=org_pal[2], col2=org_pal[3], col3=org_pal[4]`
  - Step2: `col1=org_pal[3], col2=org_pal[4]`
  - Step3: `col1=org_pal[4]` (all become white).
- `fade_in_pal_black(delay, duh)` — black → 4-color (mirror, shifting from low/black slots up):
  - Step1: `col4=org_pal[2]`
  - Step2: `col3=org_pal[2], col4=org_pal[3]`
  - Step3: `col2=org_pal[2], col3=org_pal[3], col4=org_pal[4]`.
- `fade_out_pal_black(delay, duh)` — 4-color → black:
  - Step1: `col2=org_pal[1], col3=org_pal[2], col4=org_pal[3]`
  - Step2: `col3=org_pal[1], col4=org_pal[2]`
  - Step3: `col4=org_pal[1]`.
- `wipe_pal()` — sets col1=col2=col3=col4=org_pal[4] (all white) instantly.

`fade_rest(msec, duh)`: waits `msec/20` ticks at 50 Hz; each tick pumps music and `yield_timeslice()`. So `fade_in_pal(100)` = 3 steps × (100/20 = 5 ticks) = 15 ticks ≈ 300 ms total. **Browser:** implement each fade step as a palette swap (remap the LUT entries 1..4) held for `delay/20` ticks.

`transform_bitmap(bmp, steps)`: per-pixel; for each pixel `c`, write `MIN(MAX(c+steps,1),4)` — clamps to the 1..4 ink range. Used to darken (`steps=-1`) a captured frame for pause/menu/score backgrounds. It pumps music once per column. **Browser:** for each pixel index in 1..4, new = clamp(old+steps, 1, 4); index 0 untouched (but loop runs over all pixels — color 0 would become 1; in practice these backgrounds are full-screen blits with no transparency).

---

### 5. The in-level render pipeline — `draw_frame(BITMAP *bmp, int _status_bar)`

Called once per rendered frame in `play` (and in `show_lets_go`/`show_game_over`). Exact draw order (back to front):

**Camera/parallax offsets.** Let `ox = map->offset_x` (the camera scroll X in pixels, computed in logic). Compute three parallax x-offsets:
```c
x0 = (-ox % 1280) >> 3;   // BG0: slowest, /8, wraps every 1280 px of scroll
x1 = (-ox % 640)  >> 2;   // BG1: medium,  /4, wraps every 640
x2 = (-ox % 320)  >> 1;   // BG2: fastest parallax, /2, wraps every 320
```
Note `%` of a negative number in C yields a non-positive result, then `>>` (arithmetic right shift on the negative int). These produce offsets in range (−160..0]. Each layer is drawn twice (at `x` and `x+160`) to cover the wrap seam.

**Draw order:**
1. **BG0** (datafile object `BG0`) — opaque `blit` (not masked), full 160×120:
   `blit(data[BG0].dat, bmp, 0,0, x0, 0, 160,120);`
   `blit(data[BG0].dat, bmp, 0,0, x0+160, 0, 160,120);`
   BG0 source assumed 160×120; clears the frame.
2. **BG1** (object `BG1`) — masked `draw_sprite` (color 0 transparent), bottom-aligned:
   `draw_sprite(bmp, BG1, x1,   120 - BG1->h);`
   `draw_sprite(bmp, BG1, x1+160, 120 - BG1->h);`
3. **BG2** (object `BG2`) — masked, bottom-aligned:
   `draw_sprite(bmp, BG2, x2,   120 - BG2->h);`
   `draw_sprite(bmp, BG2, x2+160, 120 - BG2->h);`
4. **Tile map** — `draw_map(bmp, map, 0,0, 160,120, editing)` (map subsystem; draws tiles offset by `map->offset_x` internally).
5. **(if not editing) Actors** — for `i=1..MAX_ACTORS-1`, if `actor[i].active`: `draw_actor(bmp, &actor[i], actor[i].x - ox, actor[i].y)`. (Actor index 0 is the player, drawn separately.) Screen X = world `actor.x − ox`; Y passed unmodified (actor Y is already screen-space / non-scrolled vertically).
6. **(if not editing) Particles** — for `i=0..MAX_PARTICLES-1`, if `particle[i].life`: `draw_particle(bmp, &particle[i], ox, 0)` (particle draw subtracts `ox` internally).
7. **Player** — always: `draw_player(bmp, &player, player.actor->x - ox, player.actor->y)`.
8. **Bullets** — always: for `i=0..MAX_BULLETS-1`, if `bullet[i].exist`: `draw_bullet(bmp, &bullet[i], ox, 0)`.
9. **HUD / status bar**:
   - if `!editing`: if `_status_bar` → `draw_status_bar(bmp, 110)`; else fill rows 110..119 with color 1: `rectfill(bmp, 0,110, 159,119, 1)`.
   - if `editing`: compute mouse tile `mx = mouse_x/(SCREEN_W/160)`, `my = mouse_y/(SCREEN_H/120)`, then `draw_edit_mode(bmp, map, mx, my)`.

All sprite draws use Allegro masked `draw_sprite` (palette index 0 = transparent) except BG0 (opaque blit) and `rectfill`s. `draw_sprite_h_flip` is the horizontally-mirrored variant.

### 6. HUD layout — `draw_status_bar(BITMAP *bmp, int y)` (called with y=110)

Font: `data[THE_FONT].dat`. Text color 4. Background fill color 1.
```
rectfill(bmp, 0, y, 159, y+9, 1);                       // 10px dark bar across full width
draw_sprite_h_flip(bmp, data[HERO_NORM].dat, 0, y+1);   // mirrored hero head icon at (0, 111)
textprintf(bmp, font, 9, y+1, 4, " :%d", player.lives); // lives, at x=9, y=111
for i in 0..player.health-1:
    draw_sprite(bmp, data[HEART2].dat, 40 + 10*i, y-3); // hearts at x=40,50,60..., y=107
draw_sprite(bmp, data[EGG].dat, 80, y-5);               // ammo/egg icon at (80, 105)
textprintf(bmp, font, 85, y+1, 4, " :%d", player.ammo); // ammo count at (85, 111)
textprintf_right(bmp, font, 158, y+1, 4, "%d", player.score); // score right-aligned to x=158, y=111
```
Elements: hero icon + lives (left), heart row = current health (one HEART2 sprite per health point, spaced 10 px), egg icon + ammo count (center), score right-aligned (right). Note hearts/egg overhang slightly above the bar (drawn at y−3 / y−5).

---

### 7. The in-level loop — `play(int level)`

Returns a `game_status` code. States used: `GS_OK=1, GS_GAMEOVER=2, GS_QUIT_GAME=3, GS_QUIT_MENU=4, GS_PLAY=5, GS_LEVEL_DONE=6, GS_GAME_COMPLETE=7, GS_GAME_DIED=8, GS_SCORES=9, GS_EDIT=10`.

```
game_status = GS_OK; cycle_count = 0;
while (game_status == GS_OK):
  while (cycle_count > 0):        // logic tick
    logic_count++;
    if got_sound: al_poll_duh(dp);
    // F1 toggles editor (only custom games, only when not already editing)
    if (!playing_original_game && !editing && key[F1]):
        editing=1; stop_music(); set_edit_mode(EDIT_MODE_DRAW);
    if (!editing):
        update_player();
        // death music trigger (once)
        if (player.actor.status==AC_DEAD && !playing_go_music):
            start_music(player.lives ? MOD_PLAYER_DIES : MOD_GAME_OVER); playing_go_music=1;
        // fell off bottom
        if (player.actor.y > 160):
            if status != AC_DEAD: kill_player(); y=150; dy=-20; play A_DIE;
            else: game_status = GS_GAME_DIED;
        calculate_camera_pos(&player, map);
        // update actors: guards always; others only if within [offset_x-32, offset_x+192]
        for i in 1..MAX_ACTORS-1 if active:
            if type==GUARD1||GUARD2: update_actor_with_map(...)
            else if actor.x > offset_x-32 && actor.x < offset_x+192: update_actor_with_map(...)
        if (player.dy): player.actor.dy = player.dy; player.dy = 0;   // deferred dy apply
        for particles if life: update_particle_with_map(...)
        for bullets if exist: update_bullet_with_map(...)
        check_bullets_with_enemies();
        check_alex_with_enemies();
        check_bullets_with_alex();
        // win conditions
        if (map.num_enemies==0): win_conditions_fullfilled |= win_conditions & MAP_WIN_KILL_ALL;
        if (win_conditions_fullfilled == win_conditions): game_status = GS_LEVEL_DONE;
    else:   // editor logic — keeps player parked at map start, runs update_edit_mode
        mx=mouse_x/(SCREEN_W/160); my=mouse_y/(SCREEN_H/120);
        player.actor.x = map.start_x*16; player.actor.y = map.start_y*16+16;
        (if start_x<0: x=-start_x*16, direction=0; else direction=1)
        update_edit_mode(map, swap_screen, mx, my, mouse_b);
    // common
    if key[ESC]: do_pause_menu(swap_screen); cycle_count=0;
    if key[F12]: take_screenshot(swap_screen); wait release; cycle_count=0;
    cycle_count--;
  yield_timeslice();
  frame_count++;
  draw_frame(swap_screen, 1);
  blit_to_screen(swap_screen);
return game_status;
```

Key off-screen-culling constant: actors update only when `offset_x-32 < x < offset_x+192` (i.e., on-screen ±32 px). Bosses (GUARD1/GUARD2) always update.

The `player.dy` → `player.actor->dy` deferral: collision code (e.g. bounce) writes to `player.dy`; after all actor updates, that value is moved into the actor and cleared. This lets a stomp/bounce override gravity computed earlier the same tick.

---

### 8. Player movement & collision (as executed in `update_player`)

Direction: `direction==1` = facing right, `0` = left. Status enum (from `actor.h`): `AC_NORM, AC_FULL, AC_EAT, AC_SPIT, AC_BALL, AC_FLAT, AC_DEAD` (used here).

Collision sample X offsets depend on facing:
- direction (right): `x1=2, x2=10`
- left: `x1=13, x2=6`

Per-tick (alive, `status != AC_DEAD`):
- `if wounded: wounded--` (invulnerability countdown).
- **Eat anim:** if status==AC_EAT, `eat_counter++`; at 8 → status=AC_FULL, eat_counter=0.
- **Fire/spit:** if `is_fire` && status==AC_FULL && !eat_pressed → status=AC_SPIT, eat_pressed=1; if `ammo>0`: spawn bullet at `(actor.x+7, actor.y-14)`, dx = `direction?4:-4`, dy=0, bitmap `data[EGG2].dat`, bad=0; ammo--; play SPIT.
- On `!is_fire`: eat_pressed=0; if eat_counter==0 && status!=AC_BALL → status = ammo?AC_FULL:AC_NORM.
- **Horizontal move** (only if status != AC_BALL):
  - left: `x -= 1`; if currently facing right also `x -= 3` (turn penalty); direction=0; `animate_actor`.
  - right: `x += 1`; if currently facing left also `x += 3`; direction=1; `animate_actor`.
  (So sustained walk = 1 px/tick = 50 px/s; a turn costs an extra 3 px snap.)
- **Rolling (AC_BALL):** `if direction: angle += 8, x += 2; else angle -= 8, x -= 2` (rolls at 2 px/tick).
- **Horizontal tile collision:** at 4 sample points `(x+x1, y-1), (x+x2, y-1), (x+x1, y-15), (x+x2, y-15)` — if `is_ground`, revert `x = old_x`; if was AC_BALL play HIT and revert status to AC_NORM.
- **Gravity / fall:** if NOT ground at `(x+x1, y)` AND NOT at `(x+x2, y)`: `dy++`, jumping=1. Else jumping=0, dy=0 (grounded).
- **Jump:** if `is_jump` && !jumping && !jump_pressed: `dy = -16`, jumping=1, jump_pressed=1, play JUMP. On `!is_jump`: if dy<0 then `dy >>= 1` (variable jump height — releasing jump halves upward velocity); jump_pressed=0.
- **Apply vertical:** `y += dy >> 2` (dy is in quarter-pixels; effective velocity = dy/4 px/tick).
- **Floor resolve:** `while is_ground(x+x1, y-1): y--, jumping=0;` and same for x2 (push up out of floor).
- **Roof resolve:** `while is_ground(x+x1, y-15): y++, dy=0;` and same for x2 (push down out of ceiling, kill upward dy).
- **Pickups/eats** at tile `tx=(x + (direction?10:6))>>4, ty=(y-10)>>4`:
  - MAP_EGG: clear item; status=AC_EAT (unless AC_BALL); eat_counter=0; ammo++; play EAT.
  - MAP_HEART: clear; AC_EAT; if health>=2 score+=100 else health++; play HEART.
  - MAP_STAR: clear; AC_EAT; score+=100; stars_taken++; play STAR; if stars==stars_taken spawn particle ALL100 at `((tx<<4)+4, ty<<4)` vy=-0.5 life50.
  - MAP_CHERRY: clear; AC_EAT; score+=10; cherries_taken++; play CHERRY; if all cherries → particle ALL100 at `((tx<<4)+8, ty<<4)`.
  - MAP_1UP: `create_burst(particle, (tx<<4)+7, (ty<<4)+7, 4, 32, 0, -1)`; clear; AC_EAT; lives++; play XTRALIFE.
- **Middle tile** `tx=(x+7)>>4, ty=(y-7)>>4`: clear `MAP_WIN_EXIT` bit; if MAP_DEAD → kill_player + play A_DIE; if MAP_EXIT → set `win_conditions_fullfilled |= win_conditions & MAP_WIN_EXIT`.
- **Breakables** `tx=(x + (direction?15:0))>>4, ty=(y-7)>>4`: if MAP_BRK && status==AC_BALL → clear tile/type/mask; two `create_burst(...,16,64,0,-1)`; play CRUSH.
- **Spin floor** `tx=(x+7)>>4, ty=(y+4)>>4`: if MAP_SPIN && status!=AC_BALL, and the tile diagonally ahead-above (`tx + (direction?1:-1), ty-1`) has no mask → status=AC_BALL, play SPIN.

Dead branch (`status==AC_DEAD`): `y += dy>>2; dy++; x += direction?1:-1` (ragdoll arc off-screen).

Collision functions:
- `check_bullets_with_enemies`: for each good bullet (`bad==0`) vs each active AC_NORM ACF_SHOOTABLE actor, bb-collision `(bullet.x,bullet.y,7,6)` vs `(actor.x, actor.y-actor.h, 16, actor.h)`: kill actor, num_enemies--, set actor.direction by bullet dx, kill bullet, burst, play E_DIE.
- `check_bullets_with_alex`: for each bad bullet, if alex !AC_DEAD and bb `(bx+1,by+1, bmp.w-1, bmp.h-1)` vs `(actor0.x+4, actor0.y-16, 8,16)`: if !wounded → wound_player (A_DIE if dead else HURT); kill bullet; burst.
- `check_alex_with_enemies`: stomp logic (jump-on), roll-kill, hurt, eat-flattened. Key magic numbers: stomp bb `(actor0.x+2, y+12-16, 12, 8)` vs `(e.x, e.y-e.h, e.w, 4)`; stomp gives `player.dy=-5` (or `-20` if jump held), bounce-type (`ACF_BOUNCEABLE`) sets `player.actor.y = e.y-e.h-6, player.dy=-15`. Body-hit bb `(actor0.x+(direction?0:8), y-16, 8,16)`. Eat-flat bb uses `(actor0.x+(direction?16:-8), y, 8,16)` vs `(e.x+2, e.y+8, 12, 8)`; eating a flat enemy: score+=50, status=AC_EAT, play EAT.

---

### 9. Camera / scroll — `calculate_camera_pos(Tplayer *p, Tmap *m)`

Sets `m->offset_x` (the scroll used by `draw_frame`/`draw_map`). `camera_type` is chosen each call: `AC_BALL` → type 2 (roll camera), else type 1 (walk camera). (Type 0 centered camera exists but is never selected.)

Clamp helper everywhere: `MAX(0, MIN(target, m->width*16 - 160))`.

**Type 1 — walk camera:**
- `x = p->actor->x - m->offset_x` (player's on-screen X).
- Dead-zone: if `side` (last-faced side) true: no-pan when `40 < x < 60`; else when `85 < x < 105`. Inside dead-zone `pan=0`.
- If pan: `side = direction`, `count=0`. Else `d_step=0`, and `if ++count > 50: pan=1` (force pan after 50 ticks idle).
- When panning, target:
  - direction(right): `tox = clamp(p->actor->x - 60)`
  - left: `tox = clamp(p->actor->x - 85)`
- `d_tox = tox - offset_x`; step = 2 if |d_tox|>1, 1 if |d_tox|>0, else 0; if not AC_BALL `step = MIN(step,3)`; `step *= SGN(d_tox)`.
- Smoothed accel: `d_step` chases `step` by ±1/tick; `offset_x = clamp(offset_x + d_step)`.

**Type 2 — roll camera (when AC_BALL):**
- Dead-zone: side true → `8 < x < 34`; else → `111 < x < 136`. (Wider/edge-biased so the fast ball stays framed.)
- Target: direction → `clamp(x - 34)`; left → `clamp(x - 112)`.
- Step ladder by |d_tox|: >70→8, >60→7, >50→6, >40→5, >30→4, >20→3, >1→2, >0→1, else 0. If not AC_BALL clamp to 3 (in ball it's always ≥, so up to 8). `step *= SGN(d_tox)`, `d_step` chases ±1/tick, clamp offset.

Note `side`, `d_step`, `count`, `camera_type` are `static` (persist across calls; effectively single global camera state). **Browser:** keep them as module-level state on the camera object, reset on level load. Initial `offset_x` set in `new_level`: `direction? clamp(x-60) : clamp(x-85)`.

---

### 10. Pause — `do_pause_menu(BITMAP *bg)`

- Pause music (`al_pause_duh` if got_sound && !editing); play SMPL_PAUSE.
- `transform_bitmap(bg, -1)` (darken current frame), `blit_to_screen(bg)`.
- Draw outline-centered text on bg: title (`"<<< EDITOR PAUSED >>>"` if editing else `"<<< GAME PAUSED >>>"`) at (80,40), `"esc to quit"` (80,60), `"any key to resume"` (80,70); present.
- `while(key[ESC]);` wait for ESC release. Then `clear_keybuf()`. Loop: poll music + control; any fire/jump/key → done=1; `key[ESC]` → done=-1; `yield_timeslice`.
- done==-1 → `game_status=GS_QUIT_GAME`, play MENU; else play PAUSE. Resume music. Returns done.
- This is a **blocking modal loop** (no rendering of game). **Browser:** must be reimplemented as a non-blocking state, not a busy-wait.

---

### 11. Animated visuals (game_count / sin / cos driven)

Allegro fixed-point helpers used: `itofix(i)` = i<<16; `fixtoi(f)` = f>>16; `fcos/fsin` take fixed angle where 256 fixed-units = full circle (i.e., angle in "binary degrees", 256 = 360°); they return fixed-point in [-1,1]. To port: `fcos(itofix(a))` ≈ `Math.cos(a * 2π/256)`.

**Title/menu — `draw_title(bmp, tick)`** (rendered every menu frame; `tick` increments per logic tick in `do_main_menu`):
- `blit(data[ALEX_BG].dat, bmp, 0,0,0,0,160,112)`; `rectfill(bmp,0,112,160,120,2)` (color 2 bottom strip).
- Logo `data[ALEX_LOGO].dat` centered: `draw_sprite(bmp, logo, 80-w/2, 30-h/2)`.
- `draw_scroller(&hscroll, bmp, 0, 110)` — the marquee text at y=110 (scroller subsystem; message in `scroller_message`, scrolled −1 px/tick in the menu loop).
- Menu items at x=50, starting y=60, step=12, each drawn twice (shadow color 1 at +1,+1; color 4 on top): `start_string` ("START GAME" or "CUSTOM GAME"), "HIGH SCORES", "EDITOR", "QUIT".
- Pointer `data[POINTER].dat` at `x = 50-25 + fixtoi(3*fcos(itofix(tick<<2)))`, `y = 44 + menu_choice*step`. So pointer bobs horizontally ±3 px at angular speed `tick*4` (per the 256-unit circle), vertical position tracks `menu_choice` (1..4).

**Menu loop `do_main_menu`** logic per tick: `tick++`; pump music; `scroll_scroller(&hscroll,-1)`, restart when not visible; poll control; debounce `count` (set to 10 on action, decremented, cleared when no input). Menu nav: up/down wraps 1↔4; SPACE/ENTER/fire/jump confirms → sets `GS_PLAY/GS_SCORES/GS_EDIT/GS_QUIT_MENU` for menu_choice 1/2/3/4; ESC: if menu_choice==4 quit else jump to 4. Hidden gfx-mode hotkeys: keys 1/2/3 = windowed 160×120 / 320×240 / 640×480, key 4 = fullscreen 640×480 (`switch_gfx_mode`). `play_sound(SMPL_MENU)` on each nav/confirm.

**Custom ending — `draw_custom_ending(bmp)`** (animated, game_count-driven):
- `blit(data[INTRO_BG].dat, bmp, ...160,120)`.
- Orbit radius `r = 70 + fixtoi(20*fcos(itofix(game_count>>1)) + 20*fsin(itofix((int)(game_count/2.7))))`.
- Loop `i=0,32,64,...224`: draw `data[FLD_HEAD].dat` at `(80 - head.w/2 + fixtoi(r*fcos(itofix(game_count+i))), 60 - head.h/2 + fixtoi(r*fsin(itofix(game_count+i))))` — 8 heads orbiting the center, phase-spaced by 32 units.
- `draw_sprite_h_flip(bmp, data[ALEX].dat, 60, 40)`; `draw_sprite(bmp, data[LOLA].dat, 84, 40)`.
- Outline-centered text "Congratulations!" (80,60), "A winner is you!" (80,80).
- `show_custom_ending`: draws once, fades in (saving/restoring game_count around the fade so the animation phase isn't disturbed), then loops until any action key or 1000-tick (10 s) timeout.

**Let's-go / Game-over signs** (`show_lets_go`, `show_game_over`): slide a sign sprite (`LETSGO` / `GAME_OVER`) from `x=-w` rightward at +4 px/tick; mode 0→1 when `x >= 80 - go->w/2` (centered); mode 1 waits (lets-go: 50 ticks; game-over: 120 ticks, or ESC); mode 2 resumes sliding off; mode 3 (`x>160`) ends. Each frame: `draw_frame(swap_screen,1)` (live game behind) + the sign sprite at y=35 + (lets-go only) level name text. Lets-go also animates the level name vertically: `if (y>ty) y -= (y-ty)/8; if (y<ty) y += dy++` (ease toward target ty, then accelerate up when triggered). Both are blocking loops with the standard 50 Hz pattern.

**End-of-level cutscene — `show_cutscene(level)` / `draw_cutscene`:**
- Pre-computes `_lives=lives*100, _level=level*100, _cherries=cherries_taken*10, _stars=stars_taken*100`.
- Captures current `swap_screen`→`swap2`, darkens swap2 (`transform_bitmap(swap2,-1)`); builds tally panel `bmp` (160×120) via `draw_cutscene`: `LEVELCOMPLETE` sprite centered at top (`80-w/2, 10`); four outline text rows at x=3, y=60/72/84/96: `"Level %2d*100 = %4d"` (org level), `"Lives %2d*100=%4d"`, `"Stars %2d*100=%4d"`, `"Cherries %2d* 10=%4d"`.
- Slides bmp in from `x=-160` at +8 px/tick (mode 0) until x==0 (mode 1). Mode advances to 2 on keypress/fire/jump or after `my_counter>200` ticks. Mode 2 (every 4th `game_count`): decrement each tally by its unit, add to `player.score` (+100/+100/+100/+10), play POINT, redraw panel; when all zero → mode 3. Render: blit darkened swap2, `draw_status_bar(swap_screen,110)`, `draw_sprite(swap_screen, bmp, x, 0)`, present. `start_music(MOD_LEVEL_DONE)` at start, `stop_music` + `wait_key(5)` at end.

**Level-select — `select_starting_level` / `draw_select_starting_level`:** background `ALEX_BG` (0..112) + color-2 strip (112..120); a `"%s %d %s"` ("<"/">" arrows around level number) rendered to a 40×10 scratch bitmap then `stretch_sprite` 4× to (80-4*w/2, 30); "SELECT START LEVEL" doubled text at y≈89/90; if `options.one_hundred` shows blinking `SHIP100` (`if game_count&32||game_count&16`); else shows STAR/CHERRY + ALL100 badges if that level was aced. Controls: left/right change level (1..max_levels+1), with a `counter=10` repeat-delay; confirm via jump/fire/SPACE/ENTER; F1 (only if `one_hundred`) returns -100 (shooter minigame); ESC returns -1.

---

### 12. Datafile object indices referenced (from `../data/data.h`)

Bitmaps: `BG0, BG1, BG2` (parallax), `INTRO_BG, ALEX_BG, ALEX_LOGO, FLD_LOGO, FLD_HEAD, ALEX, LOLA, POINTER`, `HERO_NORM, HERO000..HERO003`, `HEART2, HEART` (HEART2 used in HUD), `EGG` (HUD ammo icon), `EGG2` (bullet sprite), `STAR, CHERRY, ALL100, SHIP100`, `LETSGO, GAME_OVER, LEVELCOMPLETE`. Enemy frames: `ENEMY1_01..05, ENEMY2_01..05, ENEMY3, ENEMY4, ENEMY5_01, GUARD1_1..4, GUARD2_1a/1b`. Font: `THE_FONT`. Palette: `data[0]`. Music: `MSC_GAME` (the DUH module; orders enumerated below). Scripts: `SCR_INTRO, SCR_OUTRO`. Script maps: `SCRIPTMAP0 + n`. Maps datafile (`maps.dat`): indexed `maps[level_id].dat`. Space-score bg loaded on demand from `data/a45.dat` object `"BG1"`.

### 13. Music orders (within MSC_GAME DUH module)

`MOD_INTRO_SONG=0x00, MOD_MENU_SONG=0x08, MOD_BOSS_SONG=0x0c, MOD_OUTRO_SONG=0x11, MOD_PLAYER_DIES=0x1a, MOD_LEVEL_DONE=0x1b, MOD_GAME_OVER=0x1c, MOD_LEVEL_SONG=0x1d`. Started via `start_music(order)` = `dumb_it_start_at_order` at stereo, vol from `[sound]music_volume/255`. In-level: boss_level→BOSS else LEVEL_SONG.

### 14. Sample IDs (SMPL_* → sfx_data index)

`SMPL_STARTUP=0, POINT=1, JUMP=2, MASH=3, EAT=4, SPIT=5, A_DIE=6, HIT=7, CRUSH=8, E_DIE=10, HEART=11, HURT=12, XTRALIFE=13, CHERRY=14, MENU=15, SHOOT=16, SPIN=17, STAR=18, CRUSH_LAND=19, PAUSE=20, ENGINE=21, CHOPPER=22, SHIP=23, TALK=24, BEAM=25`. (Note 9 is unused.) Mapping from `sfx_data[]` index → SMPL_* is the explicit table in `init_game` (e.g. `sfx_data[0]=CHERRY, [1]=CHOPPER, [2]=CRUSH, [3]=A_DIE, ...`). Volume scaled by `[sound]sample_volume` (default 100); positional sounds: `vol = MAX(100 - |actor.x - x|/2, 0)`, `pan = MID(0, 128 + x - player.x, 255)`.

---

### 15. Browser-relevant notes / platform quirks

- **Blocking busy-waits everywhere:** `wait_key`, `fade_rest`, `do_pause_menu`, `show_scores`, all the `show_*` sequences, and the inner `while(!cycle_count)` spins must be converted to non-blocking, accumulator-driven state machines in JS (no synchronous spin loops).
- **File I/O:** `alex4.ini` (config), `alex4.sav` (options), `alex4.hi` (highscores), `log.txt`, screenshots `a4_NNN.pcx`. In browser: ini→constants/localStorage defaults, sav/hi→localStorage, log→console (no-op), screenshots→canvas toDataURL (optional).
- **Datafile decryption:** datafiles loaded with `packfile_password(init_string)` where `init_string` starts as `"[YhJPJKUSY\`0-'\"7 "` and is XOR-garbled in `init_game` by `garble_string(init_string, 53)` (each byte `^= (53 + index)`). The password used for `load_datafile` is the post-garble string. The DUMB MOD inside the datafile is registered via `dumb_register_dat_mod(DUMB_DAT_MOD)`.
- **Integer % on negatives:** parallax `(-ox % N) >> k` relies on C truncated modulo + arithmetic shift; reproduce with care (`((-ox) % N)` in JS gives the same sign for `ox>0`, then use `>> k` which is arithmetic shift on 32-bit — matches).
- **`stretch_blit`/`stretch_sprite`** are nearest-neighbor; disable smoothing.
- **Color 0 = transparent** for all `draw_sprite`/`draw_sprite_h_flip`/`stretch_sprite`; opaque `blit` copies all pixels including 0.
- **Fixed timestep is authoritative at 50 Hz**; all velocities above are per-50Hz-tick. `dy` is in quarter-pixels (`y += dy>>2`); jump impulse `dy=-16` → −4 px/tick initial; gravity `dy++` per tick.

Relevant files: `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/main.c`, `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/main.h`. Cross-module dependencies (not in these files, must be read for full fidelity): `timer.h` (cycle_count/logic_count/frame_count/game_count timers), `map.c/.h` (`draw_map`, `is_ground`, `get_mappos`, `load_map*`, `Tmap`, MAP_* item/type/win constants, `offset_x`), `actor.c/.h` (`Tactor`, `draw_actor`, `update_actor_with_map`, `make_actor`, `kill_actor`, `animate_actor`, AC_*/ACF_* enums), `player.c/.h` (`Tplayer`, `player` global, `draw_player`, `kill_player`, `wound_player`), `particle.c/.h` (`set_particle`, `create_burst`, `draw_particle`, `update_particle_with_map`, PARTICLE_BOPP), `bullet.c/.h`, `scroller.c/.h`, `script.c/.h` (`run_script`), `shooter.c/.h`, `hisc.c/.h`, `options.c/.h`, `edit.c/.h`.

---

# survey:map

All three datafiles share the same encrypted/packed Allegro header (`6b 7d 75 6b ...` — Allegro's packed datafile format with the standard magic obfuscated; actually `slh.`=`0x736c682e` packed, here it's password/packed). They are standard Allegro v4 datafiles loaded via `load_datafile`. The maps.dat contains N DATA objects, each a serialized `Tmap`+tile array.

I now have everything. Producing the spec.

## Tile Map System

This subsystem (`map.c` / `map.h`) implements the level tile map: in-memory `Tmap` structure, on-disk serialization, rendering of the visible 11×7 tile window, analytic ground/slope collision, and per-tile metadata (visual tile id, collision mask, behavior type, item). All level geometry, item placement, enemy spawn markers, water, exits and goals are encoded in the per-tile `Tmappos` array.

### 1. Coordinate & dimensional conventions

- **Tile size: 16×16 pixels.** Pixel→tile conversion is `tile = pixel >> 4` (integer divide by 16). Tile→pixel is `pixel = tile << 4` (×16). The on-screen framebuffer is 160×120, so a full screen holds 10 tiles wide × 7.5 tiles tall; the renderer draws an 11×7 tile window (one extra column for smooth scroll).
- **World coordinates** passed to collision functions are pixels with the same 16px tile grid (`>> 4`).
- **Map dimensions** `width`, `height` are in **tiles** (`int`, 32-bit). Total tile count = `width * height`.
- **Camera offsets** `offset_x`, `offset_y` are in **pixels** (`int`).

### 2. `Tmappos` — one tile cell (4 bytes, `unsigned char` ×4)

On-disk and in-memory layout, in order:

| Offset | Field  | Type            | Meaning |
|--------|--------|-----------------|---------|
| 0      | `tile` | `unsigned char` | Visual tile id into the tileset. `0` = empty (not drawn). `n>0` draws datafile object `TILE000 + n - 1` (see §7). |
| 1      | `mask` | `unsigned char` | Collision mask id, range `[0,8]`. Analytic shape; see §6. `0`=passable, `1`=full solid, `2`=top-half open / bottom-half solid, `3–8`=slopes. |
| 2      | `type` | `unsigned char` | Behavior/spawn marker (water, exit, goal, enemy/boss spawn, spin coin, dead/hazard). Values = the `MAP_*` constants in §4. |
| 3      | `item` | `unsigned char` | Collectible item in this cell. Values = item `MAP_*` constants (§4). `0` = none. |

`tile`, `mask`, `type`, `item` are independent layers in a single cell. A cell can have a visual tile, a separate collision mask, a behavior type, and an item simultaneously.

### 3. `Tmap` — map header struct (`map.h`)

Field order **matters** because the whole struct (including padding and the live `dat`/`data` pointers as written by the original compiler) is `fwrite`/`fread`'d verbatim. Layout as declared:

```c
typedef struct {
    char name[32];                          // offset 0:  level name, NUL-terminated; init "noname"
    char dummy[27];                         // offset 32: reserved padding (uninitialized)
    char map_data_needs_to_be_destroyed;    // offset 59: ownership flag (runtime only)
    char win_conditions_fullfilled;         // offset 60: runtime flag, init 0
    char num_enemies;                       // offset 61: enemy count (used by KILL_ALL win cond)
    char boss_level;                        // offset 62: 0/1 boss flag
    char win_conditions;                    // offset 63: bitmask of MAP_WIN_* (§4)
    int  width, height;                     // offset 64: map size in tiles (4 bytes each, LE)
    Tmappos *dat;                           // offset 72: pointer (written to disk but ignored on load)
    int  offset_x;                          // camera x (pixels), runtime; init 0
    int  offset_y;                          // camera y (pixels), runtime; init 0
    DATAFILE *data;                         // tileset datafile pointer (runtime; set by caller after load)
    int  start_x;                           // player spawn tile x; init 2
    int  start_y;                           // player spawn tile y; init 4
} Tmap;
```

Notes for the TS port:
- Offsets above assume 32-bit pointers (original was MSVC 32-bit; `sizeof(pointer)=4`) and 1-byte `char` with no struct packing pragma — fields up to `width` are byte-aligned at 59–63 (no padding gap before the `int` because `char[27]`+5 chars = 32 bytes ⇒ offset 64 is already 4-aligned). `sizeof(Tmap)` ≈ **96 bytes** in the original build (32+27+1+1+1+1+1 = 64; +4+4 ints = 72; +4 ptr = 76; +4+4 offsets = 84; +4 ptr = 88; +4+4 starts = 96).
- `dat` and `data` pointers are serialized to disk but **must be ignored/overwritten** on load. After loading, `dat` is reallocated and refilled; `data` must be set by the caller to the tileset `DATAFILE` (the global `data[]` datafile) before rendering — `draw_map` reads `sm->data[...]`.
- The whole struct is written with native little-endian `int`s.

### 4. Constants (`map.h`)

Map-resize direction flags (editor only):
```
SM_UP=0x01  SM_DOWN=0x02  SM_RIGHT=0x04  SM_LEFT=0x08
```

Item ids (`Tmappos.item`, and some used in `type`):
```
MAP_EGG=1  MAP_DEAD=2  MAP_EXIT=3  MAP_1UP=4  MAP_SPIN=5
MAP_BRK=6  MAP_STAR=7  MAP_CHERRY=8  MAP_HEART=9  MAP_LOLA=10
```

Enemy/boss spawn markers (`Tmappos.type`):
```
MAP_ENEMY1=101  MAP_ENEMY2=102  MAP_ENEMY3=103
MAP_ENEMY4=104  MAP_ENEMY5=105  MAP_ENEMY6=106
MAP_GUARD1=151  MAP_GUARD2=152
```

Water markers (`Tmappos.type`):
```
MAP_WATER=201   // animated water body (opaque blit)
MAP_SURFACE=202 // animated water surface line (masked blit)
```

Win-condition bitmask (`Tmap.win_conditions`):
```
MAP_WIN_EXIT=1            // reach exit tile
MAP_WIN_KILL_GUARDIAN=2   // kill the boss
MAP_WIN_KILL_ALL=4        // kill all enemies
```

**Important:** `MAP_DEAD`, `MAP_EXIT`, `MAP_SPIN`, `MAP_BRK` are used as **`type`** values even though their numeric ids (2,3,5,6) overlap the item id namespace. In rendering, `type==MAP_SPIN(5)` draws an animated spin coin, `type==MAP_WATER/SURFACE` draws water, and (edit mode only) `type==MAP_DEAD(2)`/`MAP_EXIT(3)`/`MAP_BRK(6)` draw editor labels. The `item` field uses the same numeric constants but is interpreted as collectibles (egg/1up/star/heart/cherry/lola). Disambiguation is purely by which field (`type` vs `item`) holds the value.

### 5. Datafile / packfile loading

**Map storage format.** Maps ship inside the Allegro v4 datafile `data/maps.dat`. It is a standard packed Allegro datafile (same encrypted/packed magic as `data.dat`/`a45.dat`: first bytes `6B 7D 75 6B 86 31 3C 25 ...`, i.e. Allegro's packed format). It is loaded via:

```c
maps = load_datafile_callback("data/maps.dat", count_maps_callback);
```

`count_maps_callback` increments the global `num_levels` once per object ⇒ **`num_levels` = number of objects in maps.dat = number of playable levels.** Each datafile object is a `DATA`-type blob; `maps[level_id].dat` points at the raw bytes of one serialized map (header `"AX4MAP"` + `Tmap` struct + tile array — see §5.2).

Script-cutscene maps live inside the main datafile `data/data.dat` as `DATA` objects starting at `SCRIPTMAP0 = 86` (`SCRIPTMAP1 = 87`, …). Loaded by:
```c
map = load_map_from_memory((void *)data[SCRIPTMAP0 + atoi(fname)].dat);
```

A normal level is loaded by:
```c
map = load_map_from_memory((void *)maps[level_id].dat);
```

After loading, the caller sets `map->data = data` (the main tileset datafile) and `map->offset_x`/`offset_y` for the camera.

**Browser-relevant:** `load_map` (the FILE* path) does blocking `fopen`/`fread`. In the port, levels come from the in-memory `maps[]` datafile objects, so use `load_map_from_memory`. No per-frame file I/O.

#### 5.1 `load_map_from_memory(void *mem)` — the parse used at runtime

Byte cursor `c = mem`:
1. Read 6 bytes header. **Header check is buggy/effectively always passes**: `if (header[0]!='A' && header[1]!='X' && header[2]!='4' && header[3]!='M' && header[4]!='A' && header[5]!='P') return NULL;` — uses `&&`, so it only rejects when *all six* bytes are simultaneously wrong. In practice the header is `"AX4MAP"` and the map always loads. Port: skip/relax this check. Advance `c += 6`.
2. `malloc(sizeof(Tmap))`, then `memcpy(m, c, sizeof(Tmap))` — copies the whole header struct (≈96 bytes) including the stale `dat`/`data` pointers. Advance `c += sizeof(Tmap)`.
3. `m->dat = malloc(m->width * m->height * sizeof(Tmappos))`, then `memcpy(m->dat, c, sizeof(Tmappos)*m->width*m->height)`. Advance `c += sizeof(Tmappos)*width*height`.
4. Set `m->map_data_needs_to_be_destroyed = 0` (memory is owned by the datafile, not freed by `destroy_map`).

#### 5.2 Exact on-disk / in-object byte layout of one map

```
[0   .. 5  ]  6 bytes   ASCII "AX4MAP"
[6   .. 6+S-1]  S bytes  Tmap struct (S = sizeof(Tmap) ≈ 96), little-endian:
                 [+0  ] char name[32]
                 [+32 ] char dummy[27]
                 [+59 ] char map_data_needs_to_be_destroyed
                 [+60 ] char win_conditions_fullfilled
                 [+61 ] char num_enemies
                 [+62 ] char boss_level
                 [+63 ] char win_conditions
                 [+64 ] int32 width
                 [+68 ] int32 height
                 [+72 ] ptr   dat   (4 bytes, ignore)
                 [+76 ] int32 offset_x
                 [+80 ] int32 offset_y
                 [+84 ] ptr   data  (4 bytes, ignore)
                 [+88 ] int32 start_x
                 [+92 ] int32 start_y
[6+S ..      ]  width*height*4 bytes: Tmappos[] in row-major order,
                 index = tx + ty*width, each = {tile,mask,type,item} bytes.
```

`load_map`/`save_map` (the disk variants) use the identical layout. `save_map` writes header `"AX4MAP"`, then the struct, then the tile array.

#### 5.3 `create_map(w,h)`
Allocates `Tmap`; defaults: `name="noname"`, `map_data_needs_to_be_destroyed=1`, `boss_level=0`, `num_enemies=0`, `start_x=2`, `start_y=4`, `win_conditions=MAP_WIN_EXIT(1)`, `win_conditions_fullfilled=0`, `offset_x=offset_y=0`, `width=w`, `height=h`, `dat=calloc(w*h, 4)` (memset 0). Editor-time only.

#### 5.4 `destroy_map(m)`
No-op if `m==NULL` or `m->map_data_needs_to_be_destroyed==0`. Otherwise frees `m->dat` then `m`. (Maps from `load_map_from_memory` have the flag 0, so they are never freed here — the owning datafile frees them.)

### 6. Collision: `is_ground(Tmap *sm, int x, int y)`

Returns the **mask id (nonzero)** if pixel `(x,y)` is inside solid ground, else `0`. `x,y` are world pixels.

```
tile_x = x >> 4
tile_y = y >> 4
if (tile_x < 0 || tile_x >= width)  return 1;   // off left/right edge = SOLID (blocks player)
if (tile_y < 0 || tile_y >= height) return 0;   // off top/bottom edge = OPEN
pos  = tile_x + tile_y*width
mask = sm->dat[pos].mask
if (mask < 2) return mask;                       // 0 = open, 1 = full solid
ox = x - (tile_x << 5);                           // *** see QUIRK below ***
oy = y - (tile_y << 5);
if (mask == 2) { return (oy < 16) ? 0 : 2; }      // bottom-half-solid block
if (mask == 5 && oy > 31 - ox)     return 5;      // 45° slope "/"
if (mask == 6 && oy > ox)          return 6;      // 45° slope "\"
if (mask == 3 && oy > 31 - ox/2)   return 3;      // 22° slope "/" (low)
if (mask == 4 && oy > 15 - ox/2)   return 4;      // 22° slope "/" (high)
if (mask == 7 && oy > ox/2)        return 7;      // 22° slope "\" (high)
if (mask == 8 && oy > 16 + ox/2)   return 8;      // 22° slope "\" (low)
return 0;
```

**CRITICAL QUIRK to reproduce faithfully.** Tiles are 16px (`tile = x>>4`), but the in-tile offset uses `<< 5` (×32), not `<< 4`: `ox = x - (tile_x*32)`, `oy = y - (tile_y*32)`. Because `tile_x = x/16`, we get `ox = x - 32*(x>>4)`. For even tile indices `ox≈x mod 32` spanning 0..15 in-tile becomes a large/negative-relative value; effectively `ox`/`oy` are *not* the clean 0..15 in-tile offsets a TS engineer would expect. To match original behavior **exactly**, compute `ox`/`oy` with the literal `<< 5` (×32) shift, not `& 15`. Do not "fix" it. (Masks 0,1 — the overwhelmingly common cases for full solid blocks and open space — are unaffected since they return before the offset math. Mask 2 compares `oy<16`. Slopes 3–8 will therefore behave in the original's idiosyncratic way; replicate verbatim.)

Mask semantics summary table:

| mask | shape | solid test (using the original ox,oy with ×32) |
|------|-------|-----|
| 0 | empty | never solid (returns 0) |
| 1 | full block | always solid |
| 2 | bottom-half block | solid where `oy >= 16` |
| 3 | 22° "/" low | solid where `oy > 31 - ox/2` |
| 4 | 22° "/" high | solid where `oy > 15 - ox/2` |
| 5 | 45° "/" | solid where `oy > 31 - ox` |
| 6 | 45° "\" | solid where `oy > ox` |
| 7 | 22° "\" high | solid where `oy > ox/2` |
| 8 | 22° "\" low | solid where `oy > 16 + ox/2` |

(`ox/2` is integer division of a C `int`.)

#### 6.1 `adjust_ypos(sm, x, y, ground, dy)`
Steps `y` by `dy` while the ground condition holds, returns the delta:
```
oy=y; if (ground) while(is_ground(sm,x,y)) y+=dy; else while(!is_ground(sm,x,y)) y+=dy; return y-oy;
```
Used to snap an actor up out of / down onto ground (caller passes `dy=±1`). Caller must guarantee termination (there is no bounds guard — `is_ground` returns 1 off the sides and 0 off top/bottom, which bounds the loop except in pathological all-open columns).

#### 6.2 `adjust_xpos(sm, x, y, ground, dx)`
Same as above on the x axis.

### 7. Rendering: `draw_map(BITMAP *bmp, Tmap *sm, int dx, int dy, int w, int h, int edit)`

Draws the visible window into `bmp` at `(dx,dy)` with clip rect `(dx,dy)..(dx+w-1,dy+h-1)`. For the game it is called as `draw_map(bmp, map, 0,0,160,120, editing)`.

Camera math (note the **16px** shift here, unlike the 32px in `is_ground`):
```
tox = sm->offset_x >> 4;            // tile offset x
toy = sm->offset_y >> 4;            // tile offset y
ax  = (tox << 4) - sm->offset_x;    // sub-tile pixel scroll x (0..-15)
ay  = (toy << 4) - sm->offset_y;    // sub-tile pixel scroll y
```
Loop `y=0..6`, `x=0..10` (7 rows × 11 cols). For each, `tx=x+tox`, `ty=y+toy`; skip if outside `[0,width)`/`[0,height)`. `pos = tx+ty*width`. Screen pos = `dx + x*16 + ax`, `dy + y*16 + ay`.

Draw order per cell:
1. **Tile layer:** if `dat[pos].tile != 0`, `draw_sprite(bmp, sm->data[ tile + TILE000 - 1 ].dat, ...)`. So tile id `n` → datafile object `TILE000 + n - 1`. `TILE000=105`; tile id 1 → object 105, id 2 → 106, … up to `TILE095=200` (so 96 tile graphics, ids 1..96). `draw_sprite` is masked (color 0 transparent).
2. **Item layer:** if `dat[pos].item` set, draw the matching collectible sprite (masked) at the cell origin:
   - `MAP_EGG(1)` → `EGG`(28); `MAP_1UP(4)` → `ONEUP`(80); `MAP_STAR(7)` → `STAR`(103); `MAP_HEART(9)` → `HEART`(63); `MAP_CHERRY(8)` → `CHERRY`(22); `MAP_LOLA(10)` → `LOLA`(78).
3. **Type/animation layer:** if `dat[pos].type` set:
   - `MAP_SPIN(5)`: animated spin coin, sprite `SPIN1 + ((ABS(game_count) >> 2) % 4)` (`SPIN1=99`, frames 99–102; advances every 4 logic ticks).
   - `MAP_WATER(201)`: opaque `blit` of one 16px frame from the `WATER`(205) bitmap; source x = `((ABS(game_count) >> 2) % 4) << 4` (4 frames, 16px apart), copying 16×16.
   - `MAP_SURFACE(202)`: `masked_blit` of one 16px frame from `WATER_SURFACE`(206); source x = `((ABS(game_count) >> 2) % 8) << 4` (8 frames), 16×16.
4. **Editor overlays (only when `edit != 0`):** text labels / spawn previews:
   - `MAP_DEAD(2)` → text `"D"` (color 0); `MAP_EXIT(3)` → text `"XT"` (color 255); `MAP_BRK(6)` → text `"GL"` (color 255).
   - Enemy/boss spawn previews (animated, `game_count`-driven) with vertical offsets: `MAP_ENEMY1`→`ENEMY1_01 + ((ABS(game_count)>>3)%4)` (ENEMY1_01=30); `MAP_ENEMY2`→`ENEMY2_01 + ((..)%4)` at `y-8` (ENEMY2_01=35); `MAP_ENEMY3`→`ENEMY3`(40) at `y-96`; `MAP_ENEMY4`→`ENEMY4`(41); `MAP_ENEMY5`→`ENEMY5_01`(42); `MAP_ENEMY6`→`ENEMY6`(44); `MAP_GUARD1`→`GUARD1_1`(48) at `y-16`; `MAP_GUARD2`→`GUARD2_1a`(56) at `y-32`. These are **editor-only** — in-game these spawn markers are consumed by the actor/spawn system, not drawn by `draw_map`.

After the loop, clip is reset to full screen `(0,0)..(SCREEN_W-1,SCREEN_H-1)`.

`game_count` is the global 50Hz logic frame counter (defined in the timer module); `ABS(game_count)` guards against negative wrap. All animations key off `ABS(game_count) >> 2` (12.5 fps) or `>> 3` (≈6.25 fps).

### 8. Tile/spawn query helpers

- `Tmappos *get_mappos(Tmap *m, int tx, int ty)`: returns `&m->dat[tx+ty*width]`, or `NULL` if `m==NULL` or `tx,ty` out of `[0,width)`/`[0,height)`. Used by the player code to test the cell at specific pixel-derived tile coords for items/exits/breakable goals (callers compute `tx=(px)>>4`, `ty=(py)>>4`).
- `int get_tile(Tmap *m, int tx, int ty)`: returns `dat[...].tile`, or `0` if out of bounds (`tx<0||ty<0||tx>=width||ty>=height`).
- `int set_tile(Tmap *m, int tx, int ty, int tile)`: writes `.tile`, returns 1 on success, 0 if out of bounds. (Editor/runtime tile mutation — e.g. clearing a collected item's tile.)
- `copy_map`, `change_map_size`: **editor-only**; not needed for the player runtime. `change_map_size` reallocates `dat` and copies sub-regions per `SM_*` flags. (`change_map_size` has a latent bug — it clears `sm->dat` fields *after* repointing `sm->dat` to the new buffer but reads old via `tsm` in `copy_map`; replicate only if porting the editor.)

### 9. Tileset palette

The tileset graphics live in `data/data.dat` (the global `data[]` datafile), objects `TILE000..TILE095` = indices **105..200**. There is no separate per-map palette: the whole game shares the datafile's single 256-color palette (palette is `data[0]`, an Allegro `RGB[256]` PALETTE object; `fix_gui_colors` in main.c overrides indices 254/255 for GUI). The 8-bit 160×120 framebuffer uses this shared palette. Color index `0` is the transparent/mask color for `draw_sprite`/`masked_blit`; `blit` (used for `MAP_WATER`) is opaque. There is **no** separate mask-tileset bitmap — collision masks are the analytic shapes in §6, stored only as the `mask` byte per cell.

### 10. Cross-module dependencies

- **`game_count`** global (timer module) — drives all tile animations.
- **`data[]`** global `DATAFILE*` (main datafile) — the tileset/item/enemy graphics and palette; `map->data` must point to it before `draw_map`.
- **`maps[]`** global `DATAFILE*` (`maps.dat`) — array of serialized maps; `num_levels` = object count.
- **`SCRIPTMAP0..`** objects in `data[]` for cutscene maps.
- Player/actor/bullet/particle modules consume `is_ground`, `adjust_xpos/ypos`, `get_mappos`, the `MAP_*` `type`/`item` constants, and `win_conditions`/`num_enemies`/`boss_level`/`start_x`/`start_y`. The map module itself only depends on Allegro (`BITMAP`, `DATAFILE`, `draw_sprite`, `blit`, `masked_blit`, `textout`, `set_clip`, `font`) and the timer's `game_count`.

### 11. Browser-port notes

- No runtime disk I/O on the hot path: parse `maps[level_id]` bytes from the in-memory datafile via the `load_map_from_memory` byte layout (§5.2). Read multi-byte ints little-endian.
- Treat the serialized `dat`/`data` pointer fields as 4 ignored bytes each (assume 32-bit original build for struct size 96; verify by `(objectSize - 6) - width*height*4 == sizeof(Tmap)` per object to auto-detect pointer width if a 64-bit-built datafile ever appears — but shipped data was built 32-bit MSVC, so 96 is correct).
- Reproduce the `is_ground` `<< 5` offset quirk exactly; do not normalize to `& 15`.
- `is_ground` returns `1` (solid) when off the left/right map edge and `0` (open) off top/bottom — this is the wall/fall boundary behavior; preserve it.
- The header validation `&&` bug means the header is effectively never enforced; you may skip it.

---

# survey:actors

I have read both files completely. Now I'll produce the spec.

## Actor / Enemy System

This subsystem (`actor.c` / `actor.h`) implements all non-player moving entities: enemies, guardians (bosses), cannons, fish, crushers, stompers. Each actor is one `Tactor` struct. The map (`map.c`) spawns them; the player (`player.c`) reads/writes their state for collision/eating; bullets (`bullet.c`) damage them. Logic runs at a fixed 50 Hz tick. The framebuffer is 160x120, tiles are 16x16.

### 1. The `Tactor` struct (every field)

```c
typedef struct {
    int active;       // 1 = slot in use, 0 = free. Used by make_actor() to find slots.
    int status;       // current exclusive mode: one of AC_* (see §2). NOT the same as `mode`.
    int type;         // enemy type = a MAP_* tile id (see §3). Set by spawner, NOT by make_actor.

    int x, y, dy, dx; // position and velocity. ALL plain ints (NOT fixed-point).
                      //   x,y = top-left-ish pixel coords (see per-type for hotspot).
                      //   y is treated as the actor's BOTTOM/feet for ground tests in most code
                      //   (drawing subtracts a->h, see draw_actor). dy = vertical velocity
                      //   accumulator; applied as `y += dy >> 2` (quarter-speed integrator).
                      //   dx is essentially unused (set to 0 in make_actor, never read for movement).

    int w, h;         // width, height in pixels. Set by spawner (map.c), NOT by make_actor.
    int ox, oy;       // draw offset x/y. Only oy is used (draw subtracts h+oy). ox set by spawner.
    int tx;           // target x (used by guardians' jump AI, and fish). Init 0 in make_actor.

    int direction;    // 0 = facing/moving left (default), 1 = facing/moving right.
                      //   Drawing: direction!=0 -> horizontally flipped.
    int frames[16];   // array of datafile object indices, one per animation frame.
                      //   Set by spawner. Guardians rewrite these per-mode at runtime.
    int flat_frame;   // datafile index for the squashed/flat sprite (AC_FLAT drawing).
    int frame;        // current animation frame index into frames[]. Init 0.
    int num_frames;   // number of valid entries in frames[]. If 0, draw_actor() draws nothing.
    int anim_counter; // animation tick counter. Init 0.
    int anim_max;     // animation speed: advance frame when anim_counter > anim_max. Init 4.
    int hit_offset;   // when is_hit, draw frames[frame] + hit_offset (a "flash/hurt" sprite
                      //   that sits hit_offset slots after the normal sprite in the datafile).

    int counter;      // general-purpose timer (flat timer, guardian wait timers). Init 0.

    unsigned int flags; // ACF_* attribute bitmask (see §4). Read by player.c, NOT by actor.c.
    int mode;         // per-type AI sub-state machine. Init 0. Distinct from `status`.
    int toggle;       // per-type boolean/flag (e.g. guardian crush-vs-spike). Init 0.
    int ymax;         // per-type scratch: fish anchor / saved dy; stomper top y. 
    int energy;       // hit points. Init 1. energy<=0 while AC_NORM -> becomes AC_DEAD.
    int is_hit;       // flash flag: when set, draw uses hit_offset sprite. Cleared by player.c.
    int sound;        // looping sample id this actor owns, or -1 for none. Init -1.

    DATAFILE *data;   // datafile pointer (the global `data`). Set by make_actor from arg.
} Tactor;
```

Notes for TS:
- All coordinates/velocities are integers. The only fixed-point-ish convention is the `dy >> 2` integrator: vertical velocity is stored at 4x resolution and applied at quarter strength. Reproduce with integer arithmetic `y += (dy >> 2)` using arithmetic right shift (dy can be negative; C `>>` on negative is arithmetic on these platforms — emulate with `Math.floor(dy/4)`).
- `frames[]` holds datafile object indices (constants from `data/data.h`), not sprite pixel data. `a->data[index].dat` is the BITMAP.

### 2. Status modes (`status` field) — `AC_*`, exclusive

| Constant | Value | Meaning |
|---|---|---|
| `AC_NORM` | 1 | Alive, normal AI/movement. Default after make_actor. |
| `AC_EAT`  | 2 | Being eaten by player (player.c sets this; actor.c does not handle it). |
| `AC_FULL` | 3 | In player's mouth (player.c). |
| `AC_SPIT` | 4 | Spat out (player.c / bullet conversion). |
| `AC_DEAD` | 5 | Killed — death tumble animation, falls off screen. |
| `AC_BALL` | 6 | Rolled into a ball (player.c). |
| `AC_FLAT` | 7 | Squashed flat (jumped on), temporary; recovers to AC_NORM. |

`actor.c` itself only implements drawing/behavior for `AC_NORM`, `AC_DEAD`, `AC_FLAT`. The others (EAT/FULL/SPIT/BALL) are driven by player.c.

### 3. Actor `type` enum — these are `MAP_*` tile ids (from `map.h`)

The actor `type` is the map tile id that spawned it. `actor.c` references these specific ids in its switch. Their numeric values live in `map.h` (not in these files), but the set referenced here is:

- `MAP_ENEMY2` — walker that turns at ledges/walls (uses edge-of-foot ground test).
- `MAP_ENEMY3` — stomper/crusher (vertical pounding block).
- `MAP_ENEMY4` — fish (jumps out of water, plain sprite).
- `MAP_ENEMY5` — fish (jumps out of water, swaps sprite up/down).
- `MAP_ENEMY6` — cannon (fires horizontal bullets at player).
- `MAP_GUARD1` — guardian/boss type 1 (big, emits smoke when dying, special death dy).
- `MAP_GUARD2` — guardian/boss type 2 ("ground pounder", full 13-mode state machine).
- Plus a generic "other people" branch (the final `else if (a->status == AC_NORM)`) that handles every other enemy type (e.g. ENEMY1 and any not special-cased): a plain walker that walks, falls with gravity over gaps, and turns at walls.

A TS engineer must obtain the exact numeric values of `MAP_ENEMY2..6`, `MAP_GUARD1`, `MAP_GUARD2`, `MAP_BRK` from `map.h`; this module only uses them by name.

### 4. Attribute flags (`flags` field) — `ACF_*` bitmask

| Constant | Value | Meaning (consumed by player.c) |
|---|---|---|
| `ACF_JUMPABLE`     | 0x0001 | Player can jump on it (stomp). |
| `ACF_FLATABLE`     | 0x0002 | Can be squashed flat (AC_FLAT) when jumped on. |
| `ACF_HURTS`        | 0x0004 | Touching it hurts the player. |
| `ACF_SHOOTABLE`    | 0x0008 | Can be damaged by bullets. |
| `ACF_BOUNCEABLE`   | 0x0010 | Player bounces off it. |
| `ACF_ROLLABLE`     | 0x0020 | Can be killed by a forward roll. |
| `ACF_ROLLABLE_BACK`| 0x0040 | Can be killed by a backward roll. |

`actor.c` never reads `flags`; it is set by the spawner and interpreted in player.c. Include for completeness so collision semantics match.

### 5. Limits / globals

- `MAX_ACTORS = 64` — the actor array length. Spawner allocates `Tactor actors[MAX_ACTORS]`.
- `extern DATAFILE* data;` — global datafile (from main.c).
- External globals used: `particle[]` / `MAX_PARTICLES` (particle.c), `bullet[]` / `MAX_BULLETS` (bullet.c), `player` and `player.actor` (player.c), `game_count` (main.c — the global 50Hz tick counter; parity `game_count & 1` is used to run movement every OTHER tick = effective 25 Hz for walkers/jitter).

### 6. `make_actor(Tactor *a, int x, int y, DATAFILE *data)` — spawn

Finds the first free slot (`while(a[i].active && i < MAX_ACTORS) i++`) and initializes:

```
active = 1
status = AC_NORM
x = x;  y = y
direction = 0
data = data
frame = 0
anim_counter = 0
anim_max = 4
dy = dx = tx = 0
mode = toggle = 0
counter = 0
energy = 1
is_hit = 0
sound = -1
```

Returns `&a[i]`, or `NULL` if no free slot (i reached MAX_ACTORS).

IMPORTANT: `make_actor` does NOT set `type, w, h, ox, oy, frames[], num_frames, flat_frame, hit_offset, flags, ymax`. The caller (map.c spawn code) fills those per enemy type. So your TS spawn table must supply all of those.

### 7. `draw_actor(BITMAP *bmp, Tactor *a, int x, int y)` — rendering

- If `num_frames == 0`: draw nothing.
- Sprite drawn at screen `(x, y - a->h - a->oy)` (i.e. y is the feet; subtract height and oy to get top).
- Sprite index normally `frames[frame]`; if `is_hit`, use `frames[frame] + hit_offset` (only in AC_NORM).
- By status:
  - `AC_NORM`: `direction` → `draw_sprite_h_flip` else `draw_sprite`. Uses hit_offset.
  - `AC_DEAD`: `direction` → `draw_sprite_vh_flip` else `draw_sprite_v_flip` (vertically flipped = upside-down tumble). Uses `frames[frame]` (no hit_offset).
  - `AC_FLAT`: `direction` → `draw_sprite_h_flip(flat_frame)` else `draw_sprite(flat_frame)`. Uses `flat_frame`, no hit_offset.
- The (x,y) passed in are screen coords (caller applies camera/scroll offset).

TS: `draw_sprite` = blit with color-key transparency (palette index 0 transparent). `_h_flip` horizontal mirror, `_v_flip` vertical mirror, `_vh_flip` both.

### 8. `animate_actor(Tactor *a)` — frame advance

```
anim_counter++
if (anim_counter > anim_max):
    anim_counter = 0
    frame++
    if (frame >= num_frames): frame = 0
```

So with default `anim_max = 4`, frame advances every 5th call. Walkers call this every other tick (gated by `game_count & 1`)? No — `animate_actor` is called unconditionally inside the AC_NORM branch; only the x-movement is gated by `game_count & 1`. Guardians (GUARD2) call it every tick.

### 9. `kill_actor(Tactor *a)`

```
status = AC_DEAD
dy = -10
```
(Used by external code to force-kill an actor with an upward death pop. Note this differs from the energy-death path below which uses dy=-8/-16.)

### 10. `update_actor_with_map(Tactor *a, Tmap *m)` — the main per-tick update

Called once per actor per logic tick. Order of evaluation:

#### 10.0 Energy → death transition (top of function)
```
if (energy <= 0 && status == AC_NORM):
    status = AC_DEAD
    play_sound_id(SMPL_E_DIE)
    dy = -8
    if (type == MAP_GUARD1) dy = -16    // NOTE: source reads `a->dy =- 16` i.e. dy = -16
```
The big death pop is upward (negative dy). GUARD1 pops harder.

#### 10.1 `AC_DEAD` branch
Death tumble:
```
if (direction) x -= 1; else x += 1;   // drift opposite to facing
dy++;                                  // gravity
y += dy >> 2;                          // integrate
if (type == MAP_GUARD1):
    spawn one SMOKE1 particle at (x + 8 + rand()%16, y - 8 - rand()%16),
        vel (0,0), life param -1, 16, SMOKE1   // set_particle(p, px,py,0,0,-1,16,SMOKE1)
```
The actor keeps falling until the off-screen check (§10.9) deactivates it.

#### 10.2 `AC_FLAT` branch (squashed)
```
if (counter > 200):
    x += (counter % 3) - 1;            // jitter -1/0/+1 while waking up
if (++counter > 250):
    status = AC_NORM;                  // recover after 250 ticks
// gravity while not on ground (foot test at x+2 and x+13):
if (!is_ground(m, x+2, y+0)):
    if (!is_ground(m, x+13, y+0)):
        dy++;
        y += dy >> 2;
        while(is_ground(m, x+13, y-2)) { y--; dy = 0; }
        while(is_ground(m, x+2,  y-2)) { y--; dy = 0; }
```
Flat lasts up to 250 ticks (5s at 50Hz); last 50 ticks it shudders. Recovers to AC_NORM.

#### 10.3 `MAP_ENEMY6` — Cannon
```
mode++;
if (mode >= 125):
    b = get_free_bullet(...)
    if (b != NULL):
        diff = (player.actor->x + 8) - (a->x + 8)   // horizontal sign toward player
        set_bullet(b,
            a->x + (diff>0 ? 8 : -12),   // muzzle x
            a->y - 16,                    // muzzle y
            (diff>0 ? 3 : -3),            // bullet vx
            0,                            // bullet vy
            data[ENEMY6].dat,             // bullet sprite = datafile ENEMY6
            1)                            // owner/team flag = 1 (enemy bullet)
        create_burst(particle, a->x + (diff>0 ? 18 : -2), a->y - 8, 8, 8, 25, PARTICLE_DUST)
        mode = 0
        play_sound_id(SMPL_SHOOT)
```
Fires roughly every 125 ticks (2.5s) a bullet of speed ±3 px/tick horizontally toward the player. Cannon itself does not move. Sprite uses its frames[] (static). Datafile index `ENEMY6` is reused as the bullet sprite.

#### 10.4 `MAP_ENEMY4` / `MAP_ENEMY5` — Fish (jump out of water)
Three-phase mode machine. `ymax` is reused as scratch.
```
mode == 0 (init):
    int b[] = {8, 14, 18, 21, 23, 26, 28};   // launch-speed table indexed by jump height
    ymax = y;                                  // remember spawn (apex) y
    y = 120;                                   // teleport to water line (y=120)
    mode = 1;
    dy = -b[ MIN(MAX( ABS(ymax - y)/16, 0), 7) ];   // launch up; index clamped 0..7 (note table has 7 entries 0..6; index 7 reads b[7] = out of bounds in C, but height/16 rarely reaches 7)
    ymax = dy;                                  // SAVE launch velocity in ymax for reuse

mode == 1 (in air):
    dy++;
    y += dy >> 2;
    if (y >= 120):           // back to water
        y = 130;
        mode = 2;
    if (type == MAP_ENEMY5):
        frames[0] = (dy < 0 ? ENEMY5_02 : ENEMY5_01);   // up-sprite vs down-sprite

mode >= 2 (submerged wait):
    mode++;
    if (mode > 40):          // ~40 ticks underwater
        y = 120;
        dy = ymax;           // relaunch with saved velocity
        mode = 1;
```
Behavior: fish sits at y=120 (water line), launches up to its spawn height, arcs back down, waits ~40 ticks below the screen (y=130), then re-launches forever. ENEMY4 keeps a fixed sprite; ENEMY5 swaps `frames[0]` between `ENEMY5_02` (rising) and `ENEMY5_01` (falling). Launch velocity comes from the table `{8,14,18,21,23,26,28}` selected by `clamp(abs(spawnY - 120)/16, 0, 7)`.

#### 10.5 `MAP_ENEMY3` — Stomper / Crusher (vertical)
`ymax` = top (rest) y. Triggered by player proximity.
```
mode == 0 (init):
    ymax = y; mode = 1; dy = 0;

mode == 1 (armed, watch player):
    diff = ABS((player.actor->x + 8) - (a->x + 16));
    if (diff < 32):          // player within 32px horizontally of center
        mode = 2; dy = 0; dy = -4;   // (sets dy=-4; the dy=0 before is dead code)

mode == 2 (falling down to crush):
    int hit = 0;
    dy++;
    y += dy >> 2;
    while(is_ground(m, x+8,  y-1)) { y--; hit = 1; }   // hit ground under left edge
    while(is_ground(m, x+24, y-1)) { y--; hit = 1; }   // ...or right edge
    if (hit):
        dy = -1; mode = 3;
        play_sound_id(SMPL_CRUSH_LAND);
        create_burst(particle, x+16, y, 8, 6, 25, PARTICLE_DUST);

mode >= 3 (retract up):
    mode++;
    if (mode > 25):                       // wait 25 ticks at bottom
        if (game_count & 1) y += dy;      // move up by dy (=-1) every other tick
        if (y <= ymax) mode = 1;          // back to rest -> re-arm
```
So: rest at top, when player comes within 32px it slams down (gravity-accelerated), lands with dust+sound, pauses 25 ticks, then slowly rises (1px every other tick) back to its rest y and re-arms. Width spans ~32px (tests at x+8 and x+24). `dx` is unused; movement is purely vertical.

#### 10.6 `MAP_GUARD2` — "Ground Pounder" guardian (boss). 13-mode FSM.
`get_alex()` gives the player actor. `animate_actor(a)` is called every tick at the end of this branch. Frame indices rewritten per mode. The two jump helpers `_crush_jump` and `_spike_jump` are described in §11.

Mode table (comment-documented in source):
```
case 0: WAIT (start pose)
    frames[0] = GUARD2_1a; frames[1] = GUARD2_1b;
    counter++; if (counter > 60) { mode++; counter = 0; }   // ~60 tick wait
case 1: AIM
    tx = alex->x - 8;
    dy = - MIN(MAX(ABS(x - tx)/2, 10), 30);   // jump impulse: clamp(dist/2,10,30) negated
    mode++;
case 2: JUMP
    frames[0] = frames[1] = GUARD2_2;
    _crush_jump(a, m);          // arcs toward tx, lands -> _crush_jump sets mode++
case 3: LAND
    mode = 0;                   // loop back to wait

case 4: SPIKES ON, WAIT       // entered when player jumps on it (player.c sets mode=4)
    frames[0] = frames[1] = GUARD2_3;
    counter++; if (counter > 50) { mode++; counter = 0; }
case 5: AIM (spike attack)
    tx = alex->x - 8;
    dy = - MAX(ABS(x - tx)/2, 10);   // note: no upper clamp here
    mode++; toggle = 0;              // toggle=0 -> use _spike_jump (crushing)
case 6: JUMP (spike)
    frames[0] = frames[1] = GUARD2_4;
    if (toggle) _crush_jump(a, m); else _spike_jump(a, m);
    // _spike_jump sets toggle=1 on landing (stop crushing), then falls
case 7: LAND, SHORT WAIT
    frames[0] = frames[1] = GUARD2_5;
    counter++; if (counter > 50) { mode++; counter = 0; }
case 8: FIRE (3 bouncing bullets)
    play_sound_id(SMPL_SHOOT);
    for i in 0..2:
        b = get_free_bullet(...)
        if b:
            set_bullet(b, x+16, y-32, rand()%5 - 2, -(rand()%5 + 2), data[BULLET_1].dat, 1)
            b->animate = b->gravity = 1;     // gravity-affected, animated bullet
            b->bmp2 = data[BULLET_2].dat;    // second animation frame
    mode++;
case 9: WAIT
    counter++; if (counter > 10) { mode++; counter = 0; }
case 10: SPIKES OFF
    frames[0] = frames[1] = GUARD2_6; mode++;
case 11: WAIT
    counter++; if (counter > 10) { mode++; counter = 0; }
case 12: RETURN
    frames[0] = GUARD2_1a; frames[1] = GUARD2_1b; mode = 0;
```
Two attack cycles: the "normal" cycle (modes 0→1→2→3→0) is a crush-jump toward the player that loops. When the player jumps on the boss, player.c forces `mode = 4`, starting the "hurt/spike" cycle (4→5→6→7→8→9→10→11→12→0) which jumps with spikes, fires 3 bullets, then resets. Jump impulse magnitude = distance-to-player/2 clamped (mode 1: 10..30; mode 5: min 10, no cap). Bullets: spawn at (x+16, y-32), vx = rand 0..4 − 2 (i.e. −2..+2), vy = −(rand 0..4 + 2) (i.e. −2..−6, upward), gravity + 2-frame animation (BULLET_1/BULLET_2). Team flag 1 (enemy).

#### 10.7 Generic walker — `else if (status == AC_NORM)` (all other enemies)
```
if (game_count & 1):                  // move every OTHER tick (25Hz horizontal)
    if (direction) x += 1; else x -= 1;   // dir 0 = move left, dir 1 = move right, 1px
animate_actor(a);                     // animate every tick

if (type == MAP_ENEMY2 || type == MAP_GUARD1):
    // ledge-aware walker: if no ground just ahead under the leading foot, turn around
    if (!is_ground(m, x + (direction ? w-1 : 0), y+2)):
        direction = (direction ? 0 : 1);
else:
    // gravity walker: fall over gaps instead of turning
    if (!is_ground(m, x+2, y+0)):
        if (!is_ground(m, x+13, y+0)):
            dy++;
            y += dy >> 2;
            while(is_ground(m, x+13, y-1)) { y--; dy = 0; }
            while(is_ground(m, x+2,  y-1)) { y--; dy = 0; }

// wall turn (both kinds): if solid ground ahead at head height, reverse
if (is_ground(m, x + (direction ? w : -1), y-2)):
    direction = (direction ? 0 : 1);
```
Two walker flavors:
- `MAP_ENEMY2` and `MAP_GUARD1`: **patrol** type — turn around at ledges (won't walk off edges). Foot test ahead at `x + (dir? w-1 : 0)`, `y+2`.
- All others (ENEMY1, etc.): **gravity** walker — walk off ledges and fall; the `while` loops snap them up out of any ground they sink into.
- Both reverse direction at walls (ground at head height `y-2` ahead).

#### 10.8 Per-actor looping sound
```
if (sound != -1):
    adjust_sound_id_ex(sound, a->x);   // pan/volume the actor's looping sample by x position
```

#### 10.9 Off-screen / death cleanup
```
threshold = 160 + ((type==MAP_GUARD2 || type==MAP_GUARD1) ? 600 : 0)
if (a->y > threshold):
    if (type==MAP_GUARD2 || type==MAP_GUARD1):
        m->win_conditions_fullfilled |= m->win_conditions & MAP_WIN_KILL_GUARDIAN;
    a->active = 0;
    if (sound != -1) stop_sound_id(sound);
    if (status != AC_DEAD):            // only count down enemies that fell (not killed)
        m->num_enemies--;
```
Normal actors deactivate when they fall below y=160 (one screen-height below top). Guardians get 600 extra px of fall so their death tumble plays out fully; when a guardian falls off, the map's `MAP_WIN_KILL_GUARDIAN` win condition is marked fulfilled. `num_enemies` decrement happens only when the actor leaves while NOT dead (a killed/AC_DEAD actor presumably already decremented elsewhere, e.g. in player/bullet code when energy hit 0).

### 11. Guardian jump helpers

#### `_crush_jump(Tactor *a, Tmap *m)` — used by GUARD2 modes 2 & 6 (when toggle set)
```
y += dy >> 2;
dy++;
if (x < tx) x++;          // home horizontally toward target tx (1px/tick)
if (x > tx) x--;
if (is_ground(m, x,    y-1)) x++;   // unstick from left wall
if (is_ground(m, x+31, y-1)) x--;   // unstick from right wall  (actor is 32px wide)
// landing test at three x columns under feet (x+1, x+15, x+30):
for each column c in {x+1, x+15, x+30}:
    if (is_ground(m, c, y)):
        y += adjust_ypos(m, c, y-1, 1, -1);   // snap to top of ground
        create_burst(particle, x+8,  y, 8, 10, 25, PARTICLE_DUST);
        create_burst(particle, x+16, y, 8, 10, 25, PARTICLE_DUST);
        create_burst(particle, x+24, y, 8, 10, 25, PARTICLE_DUST);
        play_sound_id(SMPL_CRUSH_LAND);
        mode++;                                // advance the boss FSM (land)
```
(In source the three columns are three separate `if/else if` blocks; only the first matching column fires due to else-if chaining for x+1/x+15/x+30.)

#### `_spike_jump(Tactor *a, Tmap *m)` — used by GUARD2 mode 6 when toggle==0
Identical motion to `_crush_jump` (`y += dy>>2; dy++;` homing toward tx; wall-unstick at x and x+31). Difference: on landing it can DESTROY breakable tiles and does NOT advance the FSM via mode++ — instead sets `toggle = 1`:
```
for each column c in {x+1, x+15, x+30}:
    if (is_ground(m, c, y)):
        tx_tile = c >> 4;  ty_tile = y >> 4;
        mp = get_mappos(m, tx_tile, ty_tile);
        if (mp->type == MAP_BRK):                 // breakable block
            mp->tile = mp->type = mp->mask = 0;   // erase the tile (becomes empty)
            create_burst(particle, (tx_tile<<4)+7, (ty_tile<<4)+7, 32, 64, 0, -1);  // x2 bursts
            create_burst(particle, (tx_tile<<4)+7, (ty_tile<<4)+7, 32, 64, 0, -1);
            play_sound_id(SMPL_CRUSH);
        create_burst(particle, x+16, y, 8, 6, 25, PARTICLE_DUST);
        play_sound_id(SMPL_CRUSH_LAND);
        toggle = 1;       // stop crushing; next iteration uses _crush_jump to actually land
```
Here the three columns are NOT else-if'd — all three are independent `if` blocks, so a single spike-jump can break up to three tiles in one tick. Setting `toggle=1` means on the next tick mode 6 calls `_crush_jump`, which finds ground and advances the FSM (lands). So the spike attack: first frame breaks blocks under it (toggle 0 → _spike_jump), then lands normally (toggle 1 → _crush_jump → mode++ to case 7).

### 12. Physics constants summary (quote exactly)

- Vertical integrator: `dy++` each tick (gravity = +1 per tick to dy), position `y += dy >> 2` (apply quarter). Net effective gravity ≈ 0.25 px/tick² with velocity quantized in quarter-pixels.
- Death pop: `dy = -8` (generic), `dy = -16` (GUARD1), `dy = -10` (kill_actor).
- Walker horizontal speed: 1 px every other tick (`game_count & 1`) = 0.5 px/tick.
- Stomper trigger range: `< 32` px (center-to-player). Slam initial `dy = -4` then gravity; retract `1` px every other tick after 25-tick pause; rest detect at `y <= ymax`.
- Cannon fire period: `mode >= 125` ticks; bullet speed ±3 px/tick horizontal.
- Fish launch velocity table: `{8, 14, 18, 21, 23, 26, 28}`, index `clamp(abs(spawnY-120)/16, 0, 7)`; water line y=120; submerged park y=130; underwater wait `> 40` ticks.
- Flat (squashed) duration: `> 250` ticks to recover; jitter when `counter > 200`.
- Guardian jump impulse: mode1 `-clamp(dist/2,10,30)`, mode5 `-max(dist/2,10)`; homing 1px/tick toward `tx`; actor width 32px (foot tests x, x+1, x+15, x+30, x+31).
- Guardian wait timers: mode0 60, mode4 50, mode7 50, mode9 10, mode11 10 ticks.
- Guardian fired bullets: vx ∈ [−2,+2], vy ∈ [−6,−2], gravity on, animated (BULLET_1/BULLET_2).
- Off-screen kill: y > 160 (normal) / y > 760 (guardians, 160+600).

### 13. Datafile object indices referenced (from `data/data.h`)

- `ENEMY6` — cannon sprite AND its bullet sprite.
- `ENEMY5_01`, `ENEMY5_02` — fish ENEMY5 down/up sprites (frames[0] swapped).
- `GUARD2_1a, GUARD2_1b, GUARD2_2, GUARD2_3, GUARD2_4, GUARD2_5, GUARD2_6` — boss pose frames per FSM mode.
- `BULLET_1`, `BULLET_2` — boss bullet animation frames.
- `SMOKE1`, `PARTICLE_DUST` — particle types (PARTICLE_DUST is a particle-type constant; -1 used as "default/generic" burst type in `_spike_jump` block-break and in GUARD1 smoke set_particle).
- Other enemy frame indices (ENEMY1..ENEMY4, GUARD1, flat frames, hit_offset sprites) are set by the spawner in map.c — not literal in this file. The TS spawn table must define `frames[]`, `flat_frame`, `hit_offset`, `num_frames`, `w`, `h`, `oy`, `flags`, `type`, `energy` per enemy type.

### 14. Sound ids referenced

`SMPL_E_DIE` (enemy death), `SMPL_CRUSH` (block broken), `SMPL_CRUSH_LAND` (heavy landing), `SMPL_SHOOT` (cannon/boss fire). Plus per-actor looping `a->sound` panned via `adjust_sound_id_ex(sound, x)` and stopped via `stop_sound_id(sound)` on despawn.

### 15. Cross-module dependencies (for the TS port)

- **map.c**: `is_ground(m,x,y)`, `get_mappos(m,tx,ty)`, `adjust_ypos(m,x,y,dir,step)`, `Tmappos{tile,type,mask}`, constants `MAP_BRK`, `MAP_ENEMY2..6`, `MAP_GUARD1/2`, `MAP_WIN_KILL_GUARDIAN`, fields `m->win_conditions`, `m->win_conditions_fullfilled`, `m->num_enemies`. Spawner sets all per-type actor fields.
- **player.c**: `player`, `player.actor`, `get_alex()`; sets actor `status` to AC_EAT/FULL/SPIT/BALL/FLAT, sets `is_hit`, decrements `energy`, forces GUARD2 `mode=4` on stomp; reads `flags`.
- **bullet.c**: `get_free_bullet(bullet, MAX_BULLETS)`, `set_bullet(b,x,y,vx,vy,bmp,team)`, bullet fields `animate, gravity, bmp2`.
- **particle.c**: `get_free_particle`, `set_particle(p,x,y,vx,vy,a,b,type)`, `create_burst(arr,x,y,count,speed,?,type)`, `SMOKE1`, `PARTICLE_DUST`.
- **main.c**: `game_count` (global tick), datafile `data`.
- **timer.c/sound**: `play_sound_id`, `adjust_sound_id_ex`, `stop_sound_id`, `adjust_sound_id`.

### 16. Browser-relevant notes

- No file I/O or blocking waits in this module — pure per-tick state mutation. Safe to call once per 50Hz logic step.
- Uses `rand()` (C `rand()%n`): the port must mirror randomness for fish/boss-bullet spread but exact PRNG match is not gameplay-critical; use any uniform `[0,n)` int. Affected: GUARD1 death smoke position, GUARD2 bullet vx/vy.
- Fish mode-0 index `MIN(MAX(abs/16,0),7)` can index `b[7]` (out of bounds; table length 7, valid 0..6). In C this reads adjacent memory. In practice spawn heights make index ≤6; in TS clamp the index to 6 to be safe (or replicate UB-safe by extending table; recommended clamp to 6).
- `dy >> 2` and `(c >> 4)` etc. rely on arithmetic right shift of possibly-negative ints — use `Math.floor(v / 4)` / `Math.floor(v/16)` (or `v >> 2` in JS, which is also arithmetic for 32-bit ints) to match.
- All sprite flips correspond to Canvas transforms: h_flip = `scale(-1,1)`, v_flip = `scale(1,-1)`, vh_flip = both. Transparency = palette index 0.

Relevant files: `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/actor.c`, `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/actor.h`. Cross-reference required: `map.h` (for the numeric values of all `MAP_*` type constants and `MAP_WIN_KILL_GUARDIAN`), `data/data.h` (for datafile object index numbers), and the map.c spawner (for the per-type `w/h/oy/frames[]/flat_frame/hit_offset/num_frames/flags/energy` initialization not present in this module).

---

# survey:player-control

I now have everything needed. Producing the spec.

## Player Physics & Input/Control

This subsystem covers Alex (the player) movement, physics, state, damage/death, item pickups, shooting, and the control (input) abstraction. The player's *struct definition* lives in `player.h`; its *physics/update logic* lives in `main.c::update_player()` and `main.c::calculate_camera_pos()`; the player reuses the shared `Tactor` struct (`actor.h`) and shares physics helpers (`is_ground`, `get_mappos`) from `map.c`. Control lives entirely in `control.{c,h}`.

---

### 1. Timing & Tick Model (required context)

From `timer.c`:
- `install_int(cycle_counter, 20)` → `cycle_counter()` fires every **20 ms = 50 Hz**. Each tick it does `cycle_count++; game_count++;`.
- The game loop (`main.c` ~line 2317) runs logic while `cycle_count > 0`, decrementing `cycle_count` once per logic step. So **one logic tick = 20 ms (50 Hz fixed)**. `update_player()` is called exactly once per logic tick.
- `game_count` is a free-running tick counter (never reset during play). Used for: flash blinking (`game_count % 2`), enemy alternate-frame movement (`game_count & 1`).
- **Browser note:** Replace with a fixed 50 Hz accumulator. All velocities/timers below are per-50Hz-tick.

---

### 2. `Tplayer` struct (`player.h`)

```c
typedef struct {
    Tactor *actor;       // points to actor[0]; holds x,y,dy,dx,status,direction,frame,...
    int score;
    int jumping;         // 1 while airborne / not grounded
    int jump_pressed;    // edge-latch: jump key was held (prevents auto re-jump)
    int eat_pressed;     // edge-latch: fire key was held (prevents auto re-spit)
    int eat_counter;     // counts eat-animation ticks
    int angle;           // rotation angle for AC_BALL (roll) sprite, in "itofix" degrees
    int ammo;            // egg ammo count
    int lives;
    int health;          // hit points (hearts)
    int wounded;         // invulnerability timer; >0 = invulnerable+flashing
    int dy;              // DEFERRED vertical velocity override (see §9)
    int cherries;        // total cherries on map
    int stars;           // total stars on map
    int cherries_taken;  // collected this level
    int stars_taken;     // collected this level
} Tplayer;
```
Global singleton: `Tplayer player;`. `player.actor` always = `&actor[0]`.

**Important:** Player position/velocity live in the **actor**, not directly in `Tplayer`:
- `actor->x`, `actor->y` — integer pixel coordinates. **`y` is the BOTTOM of the player** (feet line). Sprites are drawn at `y - 16` (body) so the player occupies `[y-16 .. y]` vertically (16 px tall) and roughly `[x .. x+15]` horizontally (16 px wide).
- `actor->dy` — vertical velocity in **quarter-pixels per tick** (applied as `y += dy >> 2`). Integer.
- `actor->dx` — unused for the player (player uses direct `x +=` deltas).
- `actor->direction` — 0 = facing LEFT, 1 = facing RIGHT.
- `actor->status` — current player mode (see §3).
- `actor->frame`, `actor->frames[16]`, `actor->num_frames`, `actor->anim_counter`, `actor->anim_max` — walk animation.

`Tplayer.dy` (NOT `actor->dy`) is a **deferred velocity injection** set during collision callbacks; at end of tick it's copied into `actor->dy` (see §9).

---

### 3. Player States = `actor->status` (`actor.h`)

Exclusive modes (numeric values):
| Const | Value | Meaning |
|---|---|---|
| `AC_NORM` | 1 | normal (idle/walk/jump/fall) |
| `AC_EAT` | 2 | chewing animation (just ate something) |
| `AC_FULL` | 3 | has ammo, mouth full (ready to spit) |
| `AC_SPIT` | 4 | spitting (fire pressed while full) |
| `AC_DEAD` | 5 | dead, ragdoll falling |
| `AC_BALL` | 6 | rolling ball (from spin tile) |
| `AC_FLAT` | 7 | (enemies only; not used by player) |

There is **no separate idle/walk/jump/fall status** — those are visual sub-states derived from `player.jumping` and walk animation while `status` stays `AC_NORM`/`AC_FULL`. There is **no climb and no duck**.

---

### 4. Control abstraction (`control.c` / `control.h`)

#### Key-flag bitmask (`control.h`)
```
K_LEFT  = 0x0001
K_RIGHT = 0x0002
K_UP    = 0x0004
K_DOWN  = 0x0008
K_FIRE  = 0x0010
K_JUMP  = 0x0020
```

#### `Tcontrol` struct
```c
typedef struct {
    int use_joy;                         // 0 = keyboard only path still also runs
    int key_left,key_right,key_up,key_down,key_fire,key_jump; // Allegro scancodes
    unsigned char flags;                 // bitfield of K_* currently down
} Tcontrol;
```

#### Default key bindings (`init_control`)
| Action | Allegro key | Typical physical key |
|---|---|---|
| up | `KEY_UP` | ↑ arrow |
| down | `KEY_DOWN` | ↓ arrow |
| left | `KEY_LEFT` | ← arrow |
| right | `KEY_RIGHT` | → arrow |
| fire | `KEY_LCONTROL` | Left Ctrl |
| jump | `KEY_ALT` | Alt |
Also sets `flags=0`, `use_joy=0`.

#### `poll_control(c)` — sampled every tick (called at top of `update_player`)
```
flags = 0
if (use_joy):
    poll_joystick()
    joy[0].stick[0].axis[1].d1 -> K_UP
    joy[0].stick[0].axis[1].d2 -> K_DOWN
    joy[0].stick[0].axis[0].d1 -> K_LEFT
    joy[0].stick[0].axis[0].d2 -> K_RIGHT
    joy[0].button[1].b        -> K_FIRE
    joy[0].button[0].b        -> K_JUMP
// keyboard is ALWAYS also polled (OR-combined), regardless of use_joy:
if key[key_up]    flags |= K_UP
if key[key_down]  flags |= K_DOWN
if key[key_left]  flags |= K_LEFT
if key[key_right] flags |= K_RIGHT
if key[key_fire]  flags |= K_FIRE
if key[key_jump]  flags |= K_JUMP
```
`flags` reflects **current held state** (level, not edge). Edge detection is done by gameplay code via `jump_pressed`/`eat_pressed` latches.

#### Query helpers
`is_up/down/left/right/fire/jump(c)` return TRUE iff corresponding bit set. `is_any(c)` returns TRUE iff `flags != 0`. `check_control_key(c,key)` returns TRUE if `key` matches any bound key.

#### Persistence
`save_control`/`load_control` do raw `pack_fwrite/fread(c, sizeof(Tcontrol))`. **Browser note:** store bindings as JSON; map Allegro scancodes to DOM `event.code`.

---

### 5. Player initialization

`new_game(reset_player_data)` (`main.c`):
- If `reset_player_data`: `ammo=0; lives=2; score=0; health=1`.
- `player.actor = &actor[0]; eat_counter=0`.
- `actor[0].active=1; data=<datafile>`.
- Walk animation frames: `frames[0]=HERO000(65)`, `frames[1]=HERO001(66)`, `frames[2]=HERO002(67)`, `frames[3]=HERO003(68)`, `frames[4]=HERO_NORM(73)`. `num_frames=4`, `frame=0`, `anim_counter=0`, `anim_max=4`.

`init_player(p, m)` (called per level start):
- `actor[0].direction = 1` (right).
- `actor[0].x = m->start_x << 4` (start_x is tile col; ×16). **If negative**, `direction=0` and `x = -x` (negative start_x encodes "face left at this tile").
- `actor[0].dy = 0`.
- `actor[0].y = (m->start_y << 4) + 16` (tile row ×16, plus 16 so feet sit at bottom of start tile).
- `p->jumping=0; wounded=0; dy=0; ammo=0; eat_counter=0`.
- `p->actor->status = (ammo ? AC_FULL : AC_NORM)` → always `AC_NORM` here since ammo just zeroed.
- `p->health = MAX(p->health, 1)` (preserves health across levels, floor 1).

Camera initial offset: `if direction tox = clamp(x-60, 0, width*16-160) else clamp(x-85, ...)`, `map->offset_x = tox`.

Also at level start the engine counts `player.cherries`/`player.stars` by scanning every map cell `item == MAP_STAR(7)`/`MAP_CHERRY(8)`, and zeroes the `_taken` counters.

---

### 6. `update_player()` — full per-tick control flow (`main.c` ~1738)

Let `dir = actor->direction`. Compute collision probe x-offsets:
```
if dir==1 (right):  x1 = 2,  x2 = 10
else      (left):   x1 = 13, x2 = 6
```
Then `poll_control(&ctrl)`. Then `if (wounded) wounded--` (invulnerability decay; range 100→0).

#### Branch A: `status != AC_DEAD` (alive)

**A1. Eat animation:**
```
if status == AC_EAT:
    eat_counter++
    if eat_counter == 8:  status = AC_FULL; eat_counter = 0
```

**A2. Firing (spit egg):**
```
if is_fire && status == AC_FULL && !eat_pressed:
    status = AC_SPIT
    eat_pressed = 1
    if ammo:
        b = get_free_bullet()
        if b: set_bullet(b, x+7, y-14, dx=(dir? +4 : -4), dy=0, sprite=EGG2(29), bad=0)
              ammo--
              play_sound(SMPL_SPIT=5)
```
Egg bullet spawns at `(x+7, y-14)` moving horizontally ±4 px/tick.

**A3. Release fire / return to idle:**
```
if !is_fire:
    eat_pressed = 0
    if eat_counter == 0 && status != AC_BALL:
        status = (ammo ? AC_FULL : AC_NORM)
```

**A4. Horizontal movement (walk):** NO acceleration/friction model — fixed per-tick deltas with a turn bonus.
```
if is_left && status != AC_BALL:
    x -= 1
    if dir == 1 (was facing right): x -= 3   // extra 3px "turn step"
    direction = 0
    animate_actor(actor)
else if is_right && status != AC_BALL:
    x += 1
    if dir == 0 (was facing left):  x += 3
    direction = 1
    animate_actor(actor)
```
So walk speed = **1 px/tick (50 px/s)** straight; the first tick after a direction reversal moves **4 px** (the `±3` turn compensation aligning sprite). No max-speed accumulation; speed is constant while held.

`animate_actor` (`actor.c`): `anim_counter++; if anim_counter > anim_max(4): anim_counter=0; frame++; if frame>=num_frames(4) frame=0`. → walk cycles 4 frames, advancing every 5 ticks (100 ms).

**A5. Rolling (AC_BALL):**
```
if status == AC_BALL:
    if dir==1: angle += 8; x += 2
    else:      angle -= 8; x -= 2
```
Ball moves **2 px/tick** in facing direction (cannot be steered by left/right since A4 is gated on `status != AC_BALL`; direction was set when entering ball or by prior input). `angle` spins ±8 units/tick for sprite rotation.

**A6. Horizontal tile collision** (4 probes at feet-ish and head-ish heights). For each of the 4:
```
if is_ground(map, x+x1, y-1):  x = old_x; if status==AC_BALL play SMPL_HIT(7); status = (AC_BALL? AC_NORM : status)
if is_ground(map, x+x2, y-1):  ... same ...
if is_ground(map, x+x1, y-15): ... same ...
if is_ground(map, x+x2, y-15): ... same ...
```
`old_x` was captured at function entry. Hitting a wall fully reverts horizontal motion to `old_x` and (if rolling) stops the ball, plays hit sound. Probe heights: `y-1` (just above feet) and `y-15` (near head).

**A7. Gravity / grounding:**
```
if !is_ground(map, x+x1, y) && !is_ground(map, x+x2, y):
    dy++            // gravity: +1 quarter-px/tick to velocity
    jumping = 1
else:
    jumping = 0
    dy = 0
```
**Gravity = +1 per tick to `dy`** (dy units are quarter-pixels). Grounded when either foot probe (at `y`) is on ground.

**A8. Jump:**
```
if is_jump && !jumping && !jump_pressed:
    dy = -16            // jump initial velocity
    jumping = 1
    jump_pressed = 1
    play_sound(SMPL_JUMP=2)
if !is_jump:
    if dy < 0: dy >>= 1   // variable jump height: releasing jump halves upward velocity
    jump_pressed = 0
```
**Jump impulse: `dy = -16`** (= -4 px/tick after `>>2`). Variable-height: releasing jump while ascending **halves** remaining upward velocity each tick (`dy >>= 1`, arithmetic shift; for negative dy this rounds toward -∞, e.g. -16→-8→-4→-2→-1→-1...). `jump_pressed` latch prevents holding jump for auto-rejump.

**A9. Apply vertical velocity:**
```
y += dy >> 2          // quarter-pixel velocity -> pixels
```
(`>>2` is arithmetic; negative dy moves up.)

**A10. Floor resolution (after moving):**
```
while is_ground(map, x+x1, y-1): y--; jumping = 0
while is_ground(map, x+x2, y-1): y--; jumping = 0
```
Push player up out of floor (probes at `y-1`), clearing `jumping` (landed). Iterative, 1px at a time.

**A11. Ceiling resolution:**
```
while is_ground(map, x+x1, y-15): y++; dy = 0
while is_ground(map, x+x2, y-15): y++; dy = 0
```
Push down out of ceiling (probes at head `y-15`), zero `dy` (bonk).

**A12. Pickups / eat tiles.** Probe tile at:
```
tx = (x + (dir? 10 : 6)) >> 4
ty = (y - 10) >> 4
mp = get_mappos(map, tx, ty)
```
Then by `mp->item` (each sets `mp->item=0`, plays sound; if `status != AC_BALL` set `status=AC_EAT` and `eat_counter=0`):
| item | value | effect |
|---|---|---|
| `MAP_EGG` | 1 | `ammo++`; sound `SMPL_EAT(4)` |
| `MAP_HEART` | 9 | if `health>=2`: `score+=100` else `health++`; sound `SMPL_HEART(11)` |
| `MAP_STAR` | 7 | `score+=100; stars_taken++`; sound `SMPL_STAR(18)`; if all stars taken, spawn `ALL100` particle at `(tx<<4)+4, ty<<4`, vel (0,-0.5) life 50 |
| `MAP_CHERRY` | 8 | `score+=10; cherries_taken++`; sound `SMPL_CHERRY(14)`; if all cherries taken, spawn `ALL100` particle at `(tx<<4)+8, ty<<4` |
| `MAP_1UP` | 4 | `create_burst(...,(tx<<4)+7,(ty<<4)+7,4,32,0,-1); lives++`; sound `SMPL_XTRALIFE(13)` |

Note source quirk: `MAP_1UP` is in an `else if` chained off the cherry block; eggs/hearts/stars/cherries are independent `if`s.

**A13. Middle-tile checks (death tiles / exit).** Probe:
```
tx = (x+7) >> 4; ty = (y-7) >> 4; mp = get_mappos(...)
map->win_conditions_fullfilled &= ~MAP_WIN_EXIT   // cleared every tick
if mp:
    if mp->type == MAP_DEAD(2): kill_player(&player); play SMPL_A_DIE(6)
    if mp->type == MAP_EXIT(3): win_conditions_fullfilled |= (win_conditions & MAP_WIN_EXIT(1))
```

**A14. Breakable tiles (only while rolling).** Probe at leading edge:
```
tx = (x + (dir? 15 : 0)) >> 4; ty = (y-7) >> 4; mp = get_mappos(...)
if mp && mp->type == MAP_BRK(6) && status == AC_BALL:
    mp->tile = mp->type = mp->mask = 0      // destroy tile
    create_burst(...,(tx<<4)+7,(ty<<4)+7,16,64,0,-1)  x2
    play_sound(SMPL_CRUSH=8)
```

**A15. Spin tile → become ball.** Probe at feet:
```
tx = (x+7) >> 4; ty = (y+4) >> 4; mp = get_mappos(...)
if mp && mp->type == MAP_SPIN(5) && status != AC_BALL:
    m2 = get_mappos(map, tx + (dir? 1 : -1), ty-1)
    if m2 && !m2->mask:        // space ahead is open
        status = AC_BALL
        play_sound(SMPL_SPIN=17)
```

#### Branch B: `status == AC_DEAD` (dead ragdoll)
```
y += dy >> 2
dy++                       // gravity
x += (dir? 1 : -1)         // drift horizontally
```
No input, no collision — player falls off screen. Death music starts when `status==AC_DEAD` (`MOD_PLAYER_DIES` if lives remain else `MOD_GAME_OVER`). When `y > 160`, `game_status = GS_GAME_DIED`.

#### Post-update (in main loop, after `update_player`)
```
if player.actor->y > 160 (and not already dead):
    kill_player(&player); actor->y = 150; actor->dy = -20; play SMPL_A_DIE(6)   // fell in pit
calculate_camera_pos(&player, map)
... update actors/particles/bullets ...
if player.dy:                  // deferred velocity injection (from collisions)
    player.actor->dy = player.dy
    player.dy = 0
... collision checks (see §8) ...
```

---

### 7. Damage & Death

`wound_player(p)` (`player.c`):
```
if wounded: return                  // invulnerable, ignore
health--
wounded = 100                       // 100 ticks (=2.0 s) invulnerability + flashing
if health <= 0: kill_player(p)
```

`kill_player(p)` (`player.c`):
```
lives--
ammo = 0
wounded = 0
health = 0
actor->status = AC_DEAD
actor->dy = -15                     // death pop-up velocity
```

`wounded` also decremented once per tick at top of `update_player` (so 100 → 0 over 100 ticks). While `wounded && (game_count % 2)`, `draw_player` returns early (sprite blinks at 25 Hz on/off).

---

### 8. Player vs. Enemy collisions (`check_alex_with_enemies`, `main.c` ~2044)

Only runs if `actor[0].status != AC_DEAD`. For each active enemy with `ACF_HURTS(0x0004)`, `actor[e].is_hit` reset to 0 first.

**Stomp (jumping on enemy):** condition `actor[0].dy >= 0 && actor[e].status==AC_NORM && player.jumping && actor[0].status != AC_BALL && (actor[e].flags & ACF_JUMPABLE(0x0001))`, AABB: `box(actor0.x+2, actor0.y+12-16, w12,h8)` vs `box(actor_e.x, e.y-e.h, e.w, 4)`.
- Spawn `PARTICLE_BOPP` particle.
- If `ACF_FLATABLE(0x0002)`: enemy `status=AC_FLAT; counter=0`.
- Else if NOT `ACF_BOUNCEABLE`: `kill_actor(enemy)`; `map->num_enemies--`; set enemy direction.
- If `ACF_BOUNCEABLE(0x0010)`: bounce off — `player.actor->y = e.y - e.h - 6; player.dy = -15; player.jumping = TRUE; play SMPL_JUMP`; if enemy mode 0 → mode=4.
- Else (normal stomp): `player.dy = -5` (small hop), `play SMPL_MASH(3)`; **if jump held** (`is_jump`): `player.dy = -20` (high bounce), `jumping=TRUE`, `play SMPL_JUMP`.

(Note these set `player.dy`, the deferred velocity, applied post-loop in §6.)

**Side collision (gets hurt or rolls through):** when not a stomp, if enemy `AC_NORM` (or `AC_FLAT && player AC_BALL`), AABB `box(actor0.x + (dir?0:8), actor0.y-16, 8,16)` vs `box(e.x+e.ox, e.y-e.h, e.w, e.h)`:
- If player `AC_BALL`:
  - enemy `ACF_ROLLABLE(0x0020)` → kill enemy, play `SMPL_E_DIE`.
  - enemy `ACF_ROLLABLE_BACK(0x0040)` → if same direction: `enemy.energy--; enemy.is_hit=1; play SMPL_HIT`; else `wounded=1`.
  - else `wounded=1`.
- else (not ball) `wounded=1`.
- If `wounded` flag set this frame AND player not already invulnerable: `clear(swap_screen); wound_player(&player)`; if now dead set direction & play `SMPL_A_DIE(6)`, else play `SMPL_HURT(12)`.

**Eat flattened enemy:** if enemy `AC_FLAT && player not AC_BALL`, AABB `box(actor0.x+(dir?16:-8), actor0.y, 8,16)` vs `box(e.x+2, e.y+8, 12,8)`: `enemy.active=0; num_enemies--; status=AC_EAT; score+=50; eat_counter=0; play SMPL_EAT(4)`.

`check_bullets_with_alex` (~2019): for each existing `bad` bullet, AABB `box(b.x+1,b.y+1,b.w-1,b.h-1)` vs `box(actor0.x+4, actor0.y-16, 8,16)`; if `!wounded` → `wound_player`, play A_DIE/HURT, kill bullet, burst particles.

---

### 9. Deferred `player.dy` mechanism (browser-critical)

`player.dy` (struct field, distinct from `actor->dy`) is written by stomp/bounce code in `check_alex_with_enemies` (called AFTER `update_player` in the same tick). After all collision checks the loop does:
```
if (player.dy) { player.actor->dy = player.dy; player.dy = 0; }
```
This injects bounce velocity into the actor for the **next** tick's physics. Reproduce exactly: collision-generated vertical impulses do not take effect within the same `update_player` call; they override `actor->dy` at end-of-tick.

---

### 10. `is_ground(map, x, y)` collision primitive (`map.c` ~384)

Pixel `(x,y)` → tile `(x>>4, y>>4)`. **Tiles are 16×16 in world coords but masks use a 32-unit sub-grid** (note `<<5`):
```
if tile_x <0 or >=width: return 1      // off left/right = solid
if tile_y <0 or >=height: return 0     // above/below = empty
mask = dat[tile].mask
if mask < 2: return mask               // 0 empty, 1 full solid
ox = x - (tile_x<<5);  oy = y - (tile_y<<5)   // NOTE <<5 (32), not <<4
mask 2: if oy<16 return 0 else solid          // bottom-half block
mask 5: if oy > 31-ox     -> solid   // 45° slope  /
mask 6: if oy > ox        -> solid   // 45° slope  \
mask 3: if oy > 31-ox/2   -> solid   // 22° low  /
mask 4: if oy > 15-ox/2   -> solid   // 22° high /
mask 7: if oy > ox/2      -> solid   // 22° high \
mask 8: if oy > 16+ox/2   -> solid   // 22° low  \
else return 0
```
**Caution:** the `<<5` (×32) for `ox/oy` while tiles index by `>>4` (÷16) is a deliberate quirk — replicate verbatim; the slope math assumes a 0..31 range. Returns the mask id (nonzero = solid) or 0.

`get_mappos(m,tx,ty)`: bounds-checked pointer to `m->dat[tx + ty*width]`, NULL if `m==NULL` or out of range. `adjust_ypos(sm,x,y,ground,dy)`: walks `y += dy` while (ground? is_ground : !is_ground), returns delta.

---

### 11. Camera (`calculate_camera_pos`, `main.c` ~2151)

`static camera_type`: `2` if `status==AC_BALL` else `1`. (Type 0 centered camera exists but is never selected.) Camera = `map->offset_x`, clamped `[0, width*16-160]`.

**Type 1 (walk):** statics `side`, `d_step=0`, `count=0`. `x = actor->x - offset_x`. Dead-zone: if `side`: pan unless `40<x<60`; else pan unless `85<x<105`. If panning: `side = direction; count=0`. Else `d_step=0; if(++count>50) pan` (force pan after 50 ticks). When panning: target `tox = direction? clamp(x-60) : clamp(x-85)`; `d_tox = tox-offset_x`; `step = (|d_tox|>1?2 : |d_tox|>0?1 : 0)`; if not ball `step = min(step,3)`; `step *= sign(d_tox)`; ramp `d_step` toward `step` by ±1; `offset_x = clamp(offset_x + d_step)`.

**Type 2 (roll):** same structure, dead-zones `8<x<34` (side) / `111<x<136` (else); targets `direction? x-34 : x-112`.

---

### 12. Player rendering (`draw_player`, `player.c` ~29) — sprite indices

Datafile BMP indices: `HERO000=65, HERO001=66, HERO002=67, HERO003=68, HERO_BALL=69, HERO_EAT=70, HERO_FULL=71, HERO_JUMP=72, HERO_NORM=73, HERO_SPIT=74`, `EGG2=29`.

Player drawn as **two stacked sprites** (head + body), each 16px, at screen `(x, y-16)`:
- **Flashing:** if `wounded && (game_count%2)` → skip draw (blink).
- **AC_DEAD:** body=`HERO_JUMP` at `(x, y-32)` v-flipped; head=`HERO_NORM` at `(x, y-16)` v-flipped.
- **AC_BALL:** rotate `HERO_BALL` at `(x, y-16)` by `itofix(angle)` (dir 0) or `itofix(angle+128)` v-flipped (dir 1). `itofix` = Allegro fixed: 256 units = 360°, so `angle` (±8/tick) maps degrees = `angle*360/256`.
- **Else (not AC_EAT):** head = `HERO_FULL` if AC_FULL, `HERO_SPIT` if AC_SPIT, else `HERO_NORM`. body = `HERO_JUMP` if `jumping` else `actor->data[ frames[frame] ]` (walk frame). If `direction` h-flip both, drawn at `(x, y-16)`.
- **AC_EAT:** if not jumping: `HERO_EAT` at `(x, y-16)` (h-flip if dir; if dir==0 drawn at `x-16`). If jumping: head `HERO_SPIT`, body `HERO_JUMP` at `(x,y-16)`.

---

### 13. Constant Summary (quote-exact for TS)

| Quantity | Value | Notes |
|---|---|---|
| Tick rate | 50 Hz (20 ms) | `install_int(cycle_counter,20)` |
| Gravity | `dy += 1`/tick | dy in quarter-px; applied `y += dy>>2` |
| Walk speed | 1 px/tick (+3 on turn) | constant, no accel/friction |
| Ball roll speed | 2 px/tick | `angle += ±8`/tick |
| Jump initial velocity | `dy = -16` | = -4 px/tick after `>>2` |
| Variable jump cutoff | `dy >>= 1` when jump released & dy<0 | arithmetic shift |
| Stomp small hop | `player.dy = -5` | deferred |
| Stomp w/ jump held | `player.dy = -20` | deferred |
| Bounceable enemy bounce | `player.dy = -15`, y = e.y-e.h-6 | deferred |
| Death pop-up | `actor->dy = -15` (kill_player), `-20` (pit fall) | |
| Invulnerability after hit | `wounded = 100` ticks (2.0 s) | flash at game_count%2 |
| Eat anim duration | 8 ticks | `eat_counter==8` → AC_FULL |
| Starting lives / health / ammo | 2 / 1 / 0 | `new_game` |
| Player bbox | 16w × 16px tall, y = feet | sprites at y-16 |
| Egg bullet spawn | `(x+7, y-14)`, vel ±4 | `EGG2`=29 |
| H-collision probes (dir R) | x1=2, x2=10 | at y-1 and y-15 |
| H-collision probes (dir L) | x1=13, x2=6 | |
| Ground probe y | feet `y`, push at `y-1`, ceiling `y-15` | |

**Browser-relevant quirks:** (1) All physics is integer except particle velocities; preserve C arithmetic-shift rounding (`>>2`, `>>=1`) toward -∞ for negatives. (2) `is_ground` mixes `>>4` tile index with `<<5` sub-coordinates — replicate verbatim. (3) Input is level-triggered; edge behavior comes from `jump_pressed`/`eat_pressed` latches in game logic, not from the control layer. (4) `player.dy` is a one-tick-deferred velocity injection — keep the post-update copy step. (5) Keyboard is always polled even when joystick enabled (OR-combined).

---

# survey:bullet-particle

## Bullets & Particles

This spec covers the bullet pool (`bullet.c`/`bullet.h`) and particle pool (`particle.c`/`particle.h`) subsystems. Both are simple flat-array object pools with no allocation: an object is "alive" while a counter field is nonzero, and a linear scan finds the first free slot.

All physics runs at the fixed 50 Hz logic tick. There are two scalar global counters referenced from this code, both defined in `timer.c`/`timer.h`:
- `logic_count` — a free-running counter incremented once per logic tick (used for sprite animation phase). Treat as an integer that increments every tick.
- The framebuffer is the 160x120 8-bit paletted bitmap passed in as `bmp`.

---

### 1. Bullets

#### 1.1 Struct `Tbullet` (bullet.h:30-39)

```c
typedef struct {
    double x, y;        // world position (pixels, sub-pixel via double)
    double dx, dy;      // velocity (pixels per tick)
    int exist;          // lifetime/alive counter; >0 means alive
    BITMAP *bmp, *bmp2; // primary sprite, and 2nd frame for animation
    int w, h;           // declared but NEVER read or written anywhere in bullet.c
    int bad;            // ownership/damage flag: 1 = enemy bullet (hurts player), 0 = player bullet
    int animate;        // 0 = static sprite (flips by dx sign), nonzero = 2-frame animation
    int gravity;        // 0 = no gravity, nonzero = apply downward accel
} Tbullet;
```

Notes for TS:
- `w` and `h` are vestigial — they are never set by `set_bullet` (which leaves them uninitialized in C) and never read. The bullet's effective dimensions come from `bmp->w` / `bmp->h`. Do not implement `w`/`h`.
- `exist` doubles as both the "alive" predicate and a countdown timer. `bmp2`, `animate`, `gravity` are set to defaults by `set_bullet` and must be assigned by the caller afterward if non-default behavior is wanted (e.g. boss bullets that animate or fall).

#### 1.2 Pool (bullet.h:42-45)

- `#define MAX_BULLETS 64`
- Global array: `Tbullet bullet[MAX_BULLETS];` — the single shared bullet pool. (`set_bullet`/`update_bullet`/etc. take a `Tbullet*`, so in principle any array works, but the only pool in the game is this global `bullet[64]`.)

#### 1.3 Functions

**`reset_bullets(Tbullet *b, int max)`** (bullet.c:74-79)
Sets `b[i].exist = 0` for `i` in `[0, max)`. Marks all bullets dead. No other field cleared.

**`get_free_bullet(Tbullet *b, int max)`** (bullet.c:83-88)
```c
int i = 0;
while (b[i].exist && i < max) i++;
if (i == max) return NULL;
return &b[i];
```
Linear scan for the first slot with `exist == 0`. Returns pointer or `NULL` if the pool is full. (C order-of-eval note: `b[i].exist` is read before the `i < max` bound check; in practice `exist == 0` is hit before overflow, and the `i == max` guard catches the full case. In TS, scan `i` from 0 to `max`, return the first index where `exist === 0`, else null.)

**`set_bullet(Tbullet *b, int x, int y, double dx, double dy, BITMAP *bmp, int bad)`** (bullet.c:31-42)
Initializes a bullet:
| field | value |
|-------|-------|
| `x` | `x` (int param widened to double) |
| `y` | `y` |
| `dx` | `dx` |
| `dy` | `dy` |
| `exist` | **`160`** (initial lifetime in ticks = 3.2 s @ 50 Hz) |
| `bmp` | `bmp` |
| `bad` | `bad` |
| `animate` | `0` |
| `bmp2` | `NULL` |
| `gravity` | `0` |

After calling, the caller may override `animate`, `bmp2`, `gravity`, and `dy` for special bullets.

**`update_bullet(Tbullet *b)`** (bullet.c:66-71)
Per-tick integration:
```
b->x += b->dx;
b->y += b->dy;
if (b->gravity) b->dy += 0.1;   // gravity accel = +0.1 px/tick² when enabled
if (b->exist > 0) b->exist--;   // countdown; floors at 0
```
A bullet dies naturally when `exist` reaches 0 (after 160 ticks from spawn). Note gravity is applied *after* position integration, and `dy` starts at whatever `set_bullet` got (0 unless overridden).

**`update_bullet_with_map(Tbullet *b, Tmap *m)`** (bullet.c:92-99)
```
update_bullet(b);
if (is_ground(m, (int)b->x + b->bmp->w/2, (int)b->y + b->bmp->h/2)) {
    create_burst(particle, (int)b->x + b->bmp->w/2, (int)b->y + b->bmp->h/2, 4, 16, 0, -1);
    b->exist = 0;
}
```
Behavior: integrate, then test the bullet's *center pixel* (`x + bmp->w/2`, `y + bmp->h/2`) against solid map tiles via `is_ground` (defined in `map.c`). On hit: spawn a 16-particle pixel burst at the center (spread 4, default life, `bmp = -1` = colored pixels — see particles) into the global `particle` pool, and kill the bullet (`exist = 0`). Player bullets that hit terrain explode into sparks here. Bullets without map collision (e.g. some enemy projectiles) use plain `update_bullet` instead.

**`draw_bullet(BITMAP *bmp, Tbullet *b, int ox, int oy)`** (bullet.c:46-62)
`ox`/`oy` are the map scroll offsets (camera top-left in world px). Compute screen coords `x = b->x - ox`, `y = b->y - oy`.

Off-screen cull (skip draw) if:
```
x < -b->bmp->w  ||  x > bmp->w + b->bmp->w  ||  y < -b->bmp->h  ||  y > bmp->h + b->bmp->h
```
(i.e. one sprite-width/height margin around the 160x120 framebuffer.)

Draw logic:
- If `!animate`:
  - `dx < 0` → `draw_sprite(bmp, b->bmp, x, y)` (sprite as-authored, facing left)
  - `dx >= 0` → `draw_sprite_h_flip(bmp, b->bmp, x, y)` (horizontally mirrored, facing right)
- If `animate`: `draw_sprite(bmp, (logic_count & 4 ? b->bmp : b->bmp2), x, y)` — alternates between `bmp` and `bmp2` based on bit 2 of `logic_count`. The phase flips every time `logic_count` crosses a multiple of 4 → the displayed frame toggles every **4 ticks** (80 ms), i.e. period 8 ticks. No h-flip in animate mode.

`draw_sprite` blits with transparency (Allegro color 0 = transparent in the 8-bit palette). `draw_sprite_h_flip` is the horizontally-mirrored variant.

#### 1.4 Bullet sprite indices / spawning

`bullet.c` itself contains **no datafile object indices** and never calls `set_bullet` — sprites and spawn parameters are supplied entirely by callers (player.c, enemy/actor code). The pool array `bullet[]` and the `particle[]` global it bursts into are the cross-module contract. The only asset reference originating here is the terrain-hit burst (`bmp = -1`, colored pixels). For exact bullet sprite BMP datafile objects, see the player/enemy spec; this module is sprite-agnostic.

#### 1.5 Cross-module dependencies (bullets)

- `is_ground(Tmap *m, int x, int y)` — from `map.c`/`map.h`; solid-tile test at a world pixel.
- `create_burst(...)`, global `particle[]` — from `particle.c`/`particle.h`.
- `logic_count` — from `timer.h`; animation phase.
- Allegro: `BITMAP`, `draw_sprite`, `draw_sprite_h_flip`, `putpixel` (the latter via particles).

---

### 2. Particles

#### 2.1 Struct `Tparticle` (particle.h:34-41)

```c
typedef struct {
    double x, y;    // world position
    double dx, dy;  // velocity (px/tick)
    int color;      // palette color index, OR -1 = animated-sprite mode flag (see draw)
    int life;       // alive counter / countdown; >0 means alive
    int count;      // age in ticks (frames since spawn); also drives sprite-anim frame
    int bmp;        // -1 = single-pixel particle; >=0 = datafile sprite base index
} Tparticle;
```

`life` is the alive predicate AND the countdown timer. `count` increments every update and is used both as an animation frame selector (`count>>1`) and is read in draw.

#### 2.2 Pool (particle.h:30,45)

- `#define MAX_PARTICLES 256`
- Global array: `Tparticle particle[MAX_PARTICLES];` — the single shared particle pool.

#### 2.3 Datafile handle (particle.c:27-33)

- `DATAFILE *data;` — module-static pointer to the loaded Allegro datafile.
- `set_datafile(DATAFILE *d)` stores it. Must be called once at init before any sprite-mode particle is drawn. In draw, sprite particles index `data[...]` directly. In TS this is the loaded asset/sprite atlas.

#### 2.4 Functions

**`reset_particles(Tparticle *p, int max)`** (particle.c:79-84)
Sets `p[i].life = 0` for `i` in `[0,max)`. Marks all dead.

**`get_free_particle(Tparticle *p, int max)`** (particle.c:87-92)
Same scan pattern as bullets: first slot with `life == 0`, else `NULL`.
```c
int i = 0;
while (p[i].life && i < max) i++;
if (i == max) return NULL;
return &p[i];
```

**`set_particle(Tparticle *p, int x, int y, double dx, double dy, int color, int life, int bmp)`** (particle.c:37-46)
| field | value |
|-------|-------|
| `x,y` | params |
| `dx,dy` | params |
| `color` | `color` |
| `life` | `life` |
| `bmp` | `bmp` |
| `count` | `0` |

**`update_particle(Tparticle *p)`** (particle.c:66-76)
```
p->x += p->dx;
p->y += p->dy;
if (p->bmp == -1) p->dy += 0.1;   // gravity ONLY for pixel particles
p->life--;
p->count++;
```
Key rule: **gravity (+0.1 px/tick² downward) applies only to pixel particles (`bmp == -1`)**. Sprite particles (`bmp >= 0`) move in a straight line at constant velocity, no gravity. `life` counts down to 0 (dead); `count` counts up forever while alive.

**`update_particle_with_map(Tparticle *p, Tmap *m)`** (particle.c:95-107)
Just calls `update_particle(p)`. The bounce-off-ground block is commented out (dead code) — reproduced here for completeness, but **do NOT implement it**:
```c
/* bouncing algo removed
p->y -= p->dy;
p->x -= p->dx;
if (is_ground(m, (int)p->x, (int)p->y)) {
    p->dy = - 0.9 * p->dy;
}
*/
```
So map-aware particle update is functionally identical to plain update; no particle-vs-map collision exists in the shipped game.

**`draw_particle(BITMAP *bmp, Tparticle *p, int ox, int oy)`** (particle.c:49-63)
Screen coords `x = p->x - ox`, `y = p->y - oy`.

Off-screen cull (skip) if:
```
x < -16 || x > bmp->w + 16 || y < -16 || y > bmp->h + 16
```
(fixed 16-px margin around the 160x120 framebuffer.)

Two render modes:
- **Pixel mode** (`bmp == -1`): `putpixel(bmp, x, y, p->color)` — a single pixel of palette color `p->color`.
- **Sprite mode** (`bmp >= 0`):
  ```c
  BITMAP *b = data[p->bmp + (p->color == -1 ? p->count>>1 : 0)].dat;
  draw_sprite(bmp, b, x - b->w/2, y - b->h/2);
  ```
  - The sprite is drawn **centered** on `(x,y)` (offset by half its width/height).
  - **Animated sprite mode** is triggered when `color == -1`: the datafile index used is `p->bmp + (p->count >> 1)`, i.e. it advances one frame every **2 ticks** as the particle ages (`count` increments each update). The caller is responsible for ensuring the frames `[p->bmp .. p->bmp + maxframe]` are consecutive objects in the datafile AND that `life` is short enough not to overrun the frame range.
  - **Static sprite mode** when `color != -1`: always draws `data[p->bmp].dat` (single frame).

  Important interplay: for sprite particles, `color` is overloaded — it is NOT a palette color, it is the animate flag (`-1` = animate, anything else = static). This is the meaning when `bmp >= 0`. When `bmp == -1`, `color` is the actual pixel color.

**`create_burst(Tparticle *ps, int x, int y, int spread, int num, int life, int bmp)`** (particle.c:111-120)
Spawns `num` particles in a small explosion centered at `(x,y)`:
```c
for (i = 0; i < num; i++) {
    p = get_free_particle(ps, MAX_PARTICLES);
    if (p != NULL) {
        set_particle(p,
            x + rand()%spread - spread/2,                 // pos jitter in [x - spread/2, x + spread - spread/2 -1]
            y + rand()%spread - spread/2,
            ((double)(rand()%100))/100.0 - 0.5,           // dx in [-0.5, 0.49]
            ((double)(rand()%100))/100.0 - 0.5,           // dy in [-0.5, 0.49]
            rand()%4 + 1,                                 // color in {1,2,3,4}
            (life ? life : 70 - rand()%50),               // life: param if nonzero, else 21..70
            bmp);
    }
}
```
Exact per-particle randomization (`rand()` = C `stdlib` rand, must match a seeded PRNG sequence if frame-exact replay is needed):
- **Position**: `x + (rand()%spread) - spread/2`, same for y. For `spread=4`: offset ∈ `{-2,-1,0,1}` (integer). General range: `[-spread/2, spread - spread/2 - 1]`.
- **Velocity**: `dx = (rand()%100)/100.0 - 0.5` → range `[-0.5, +0.49]` in 0.01 steps. Same independent draw for `dy`. Pixel particles then accelerate downward via gravity each tick.
- **Color**: `rand()%4 + 1` → one of palette indices **1, 2, 3, 4** (4 spark colors). Only meaningful in pixel mode (`bmp == -1`); if `bmp >= 0`, this value becomes the animate flag and is almost never `-1`, so sprite bursts are static unless the caller passes a different path.
- **Life**: if the `life` arg is nonzero, use it verbatim; otherwise `70 - rand()%50` → range **21 to 70 ticks** (0.42 s to 1.4 s @ 50 Hz).
- If the pool is full (`get_free_particle` returns NULL), that particle is silently dropped; the loop continues.

The known in-engine call from this subsystem: bullet terrain-hit → `create_burst(particle, cx, cy, 4, 16, 0, -1)` = 16 colored pixel sparks, spread 4, default (random 21-70) life. Other callers (explosions, dust, splash, enemy deaths) live in actor/player/game modules and pass their own `spread/num/life/bmp` — e.g. sprite-based bursts pass a datafile base index for `bmp` and `-1` for the `color` slot to animate. This module does not enumerate those; see the actor/game spec for explosion/dust/splash spawn sites and their exact datafile indices.

#### 2.5 Cross-module dependencies (particles)

- `DATAFILE *data` set via `set_datafile` — the Allegro datafile; sprite particles index `data[bmp + frame].dat`.
- `is_ground` referenced only in the dead commented bounce code (`map.h` include) — not actually used.
- Allegro: `BITMAP`, `putpixel`, `draw_sprite`, `DATAFILE`.
- `rand()` — C stdlib PRNG; for deterministic browser replay, replicate the exact `rand()` sequence/seed the game uses (seeded elsewhere, likely via `srand` in main/init).

---

### 3. Constants quick-reference

| Constant | Value | Meaning |
|----------|-------|---------|
| `MAX_BULLETS` | `64` | bullet pool size |
| `MAX_PARTICLES` | `256` | particle pool size |
| bullet initial `exist` | `160` | bullet lifetime in ticks (3.2 s) |
| bullet gravity accel | `0.1` | `dy += 0.1` per tick when `gravity != 0` |
| bullet animate frame toggle | `logic_count & 4` | swap frame every 4 ticks |
| bullet draw cull margin | `±bmp->w / ±bmp->h` | one sprite dim around 160x120 |
| particle pixel gravity accel | `0.1` | `dy += 0.1` per tick, only when `bmp == -1` |
| particle sprite-anim frame | `count >> 1` | advance frame every 2 ticks (when `color == -1`) |
| particle draw cull margin | `±16` px | around 160x120 |
| burst velocity range | `[-0.5, +0.49]` | `rand()%100/100.0 - 0.5` per axis |
| burst color range | `1..4` | `rand()%4 + 1` (pixel mode) |
| burst default life range | `21..70` ticks | `70 - rand()%50` when life arg == 0 |
| burst pos jitter | `rand()%spread - spread/2` | per axis |
| bullet-hit-map burst | `create_burst(particle, cx, cy, 4, 16, 0, -1)` | 16 pixel sparks |

### 4. Browser-relevant notes

- No file I/O, no blocking waits in either module. Pure per-tick state updates + immediate-mode draws.
- `rand()` determinism: both bursts depend on C `rand()`. If you want frame-perfect parity, implement the platform's `rand()` (glibc/MSVC LCG depending on original build) with the same seed; otherwise any PRNG suffices for visual fidelity.
- The `&` test `logic_count & 4` and `count >> 1` are integer bit ops — use `Math.trunc`/integer-typed counters in TS to match.
- `draw_sprite` color 0 is transparent (palette-index convention); `putpixel` writes a raw palette index — both operate on the 8-bit paletted framebuffer, so colors are palette indices (1-4 for sparks), not RGB. Map them through the loaded palette.
- Pools are fixed arrays with O(n) first-free scan and an "alive = counter nonzero" convention; replicate exactly (including the "silently drop when full" behavior) to match overflow behavior under heavy particle load.

---

# survey:shooter

I have all the information needed. Let me write the spec.

## Shooter Bonus Stage

Self-contained vertical-feel horizontal shoot-'em-up bonus minigame. Source: `shooter.c` / `shooter.h`. Logic runs at the global fixed 50 Hz tick (driven by `cycle_count`/`game_count`/`logic_count` from `timer.c`). Renders into the shared 160×120, 8-bit paletted framebuffer `s_buffer`. Uses its own datafile `data/a45.dat` (indices from `a45.h`, password-protected via `get_init_string()`).

---

### 1. Datafile object indices (a45.dat / a45.h)

| Name | Index | Type |
|---|---|---|
| aaa_F1SHIP | 0 | BMP (unused placeholder) |
| BG1 | 1 | BMP (160-wide scrolling background) |
| BULLET01 | 2 | BMP |
| BULLET02 | 3 | BMP |
| BULLET03 | 4 | BMP |
| BULLET04 | 5 | BMP (enemy bullet) |
| BULLET05 | 6 | BMP |
| BULLET06 | 7 | BMP |
| BULLET07 | 8 | BMP |
| BULLET08 | 9 | BMP |
| BULLET_HIT | 10 | BMP |
| ENEMY01..ENEMY16 | 11..26 | BMP |
| POWERUP | 27 | BMP |
| SHIP | 28 | BMP (player) |
| SPACE_FONT | 29 | FONT |
| SPACEMOD | 30 | MOD (IT/XM module; DUMB) |
| ST_LIFE | 31 | BMP |
| ST_STAR_OFF | 32 | BMP |
| ST_STAR_ON | 33 | BMP |
| STATUSBAR | 34 | BMP (160×11) |

Signs `LETSGO` and `GAME_OVER` come from the MAIN datafile (`data[...]`), retrieved via `get_letsgo_sign()` / `get_gameover_sign()`. Sounds (`SMPL_*`) and `play_sound_id*`, `get_string`, fade functions, high score tables come from main modules.

All sprite dimensions (`->w`, `->h`) are read at runtime from the loaded bitmaps. A TS port must replicate exact pixel dimensions and the transparent (mask) color of each bitmap. Transparent index for 8-bit Allegro sprites = `bitmap_mask_color(bmp)`, which for an 8-bit bitmap is **palette index 0** (magic pink in palette; functionally index 0 is transparent).

---

### 2. Constants & enums

**Space object types (`Tspace_object.type`):**
```
SO_PLAYER         = 1
SO_POWERUP        = 2
SO_ENEMY          = 3
SO_PLAYER_BULLET  = 4
SO_ENEMY_BULLET   = 5
SO_EXPLOSION      = 6
SO_SIGN           = 7
```

**Bullet/enemy damage-class flags (bitfield, `flags`):**
```
SF_NORMAL = 0x01
SF_ION    = 0x02
SF_WAVE   = 0x04
```
A bullet damages an enemy only if `(enemy.flags & bullet.flags) != 0` (see collision).

**Movement types (`movement_type`):**
```
SM_STRAIGHT = 1
SM_GO_DELAY = 2
SM_SIN_WAVE = 3
SM_COS_WAVE = 4
SM_BOSS_1   = 5
```

---

### 3. Structs / globals

**`Tspace_object`** (all object instances):
```
int    type;            // SO_*
int    energy;          // HP for enemies; damage for bullets; frame countdown for explosions
int    image;           // datafile index of sprite (or explosion frame 0..31)
int    flags;           // SF_* bitmask
int    alive;           // 0/1
int    hit;             // momentary "just got hit" flag
int    fire_counter;    // -1 = never fires; >0 counts down; 0 = fire now
int    score;           // points awarded on kill
int    movement_type;   // SM_*
double x, y;            // top-left position (float)
double vx, vy;          // velocity
int    t;               // movement phase accumulator
int    d1, d2;          // movement params (meaning per movement type)
int    tx, ty;          // temp/anchor (boss)
int    bx, by, bw, bh;  // bounding-box offset + size (within sprite)
```

**`Tshooter_data s_var`** (global game state):
```
int level_offset;     // current "time" in level (advances ~ once per 80 ticks)
int level_counter;    // tick accumulator gating level_offset advance
int event_counter;    // index into s_level[]
int guardian_active;  // count of active bosses (>0 freezes level advance)
int difficulty;       // starts 1, +1 each level loop
unsigned long score;
unsigned long show_score;   // animated displayed score
int lives;            // start 3
int power_gauge;      // 0..5 stars collected toward next power level
int power_level;      // 1..7 weapon tier
int player_wait;      // respawn/death timer
Tcontrol *ctrl;
```

**`Tshooter_event`** (level script entry): `int when, enemy_type, movement_type, num, x, y; double vx, vy; int d1, d2;`

**`Tspace_star`**: `int x, y, dx, color;`

**Global arrays** (all size 32 except player/sign):
```
Tspace_object s_player;
Tspace_object s_powerup[32], s_enemy[32], s_p_bullet[32], s_e_bullet[32], s_explosion[32];
Tspace_object s_sign;
Tspace_star   s_star[64];
BITMAP       *s_expl_frame[32];   // generated explosion animation frames (32×32)
```

**Music globals:** `s_duh` = `s_data[SPACEMOD].dat`; `s_dp` (player), `s_sr` (sigrenderer), `s_music_vol` (float), `s_fade_music` (bool), `s_got_sound`.

---

### 4. Init (`s_init_shooter`)

1. `packfile_password(get_init_string())`; `s_data = load_datafile("data/a45.dat")`; `packfile_password(NULL)`.
2. Init 64 stars via `s_make_random_star`.
3. Generate 32 explosion frames (`s_generate_explosions`, §11).
4. `s_reset_all_objects()`; `s_sign.alive = 0`.
5. Init player: `image=SHIP; alive=1; type=SO_PLAYER; bx=0; by=6; bw = SHIP.w-1; bh = SHIP.h-10`.
6. `s_buffer = create_bitmap(160,120)`.
7. Reset `s_var`: `level_offset=0, level_counter=0, event_counter=0, lives=3, power_gauge=0, power_level=1, score=show_score=0, player_wait=0, guardian_active=0, difficulty=1`.
8. Build `s_blend_map` (5×5 used region, additive-ish clamp table for explosion translucency, §11).
9. `s_duh = s_data[SPACEMOD].dat`.

---

### 5. Music (DUMB)

- Module: datafile object **SPACEMOD (index 30)**, an IT/XM module.
- `s_start_music(startorder)`: stops any current, reads `music_volume` config (default 255→vol=val/255), calls `dumb_it_start_at_order(s_duh, 2 /*stereo*/, startorder)`, then `al_duh_encapsulate_sigrenderer(sr, vol, buffer_size[cfg,4096], sound_freq[cfg,44100])`.
- **`s_run_shooter` starts the music at order 0**: `s_start_music(0)`. The shooter only ever uses **start order 0** (there is no per-phase order change in this file). The boss music feel is part of the single module's later orders, reached by normal playback, not by a re-seek.
- Per logic tick (only when `s_got_sound`): if `s_fade_music`, `s_music_vol *= 0.98` then `al_duh_set_volume`; always `al_poll_duh(s_dp)`.
- `s_fade_music` set to 1 only on final game-over (last life lost).
- On ESC/pause: `al_pause_duh`/`al_resume_duh`. Browser: replace DUMB polling with WebAudio module playback; the 0.98/tick fade = exponential at 50 Hz.

---

### 6. Main loop (`s_run_shooter`)

Setup: `s_setup_player()` (player at x=-30,y=30,v=0,alive=1 — flies in from left); `s_start_music(0)`; `s_fade_music=0`; draw frame; `fade_in_pal(100)`; `cycle_count=0; game_count=0`; `s_activate_sign(0,-1)` (show "LETSGO" rising).

Loop condition: `while(playing || s_sign.alive)`. Inner `while(cycle_count > 0)` consumes accumulated logic ticks (50 Hz), each tick:

1. `logic_count++`.
2. Music poll/fade (§5).
3. **Move stars**: each of 64: `x += dx`; if `x < 0` re-randomize (`s_make_random_star`) then force `x=159`.
4. `if (s_player.alive) s_update_player()`.
5. Update all enemies, player bullets, enemy bullets, powerups, explosions (each via `s_update_object`), and `s_sign` if alive.
6. **Collisions** (order matters):
   - `s_check_collision(s_enemy,32, s_p_bullet,32)` (a=enemy, b=player bullet)
   - `s_check_collision(&s_player,1, s_powerup,32)`
   - `if (!key[KEY_SPACE]) s_check_collision(&s_player,1, s_e_bullet,32)` (SPACE = debug invuln to enemy bullets)
   - `s_check_collision(&s_player,1, s_enemy,32)`
7. **Level advance** (§7).
8. ESC → pause menu (`do_pause_menu`); if returns <0 → quit. F12 → screenshot. Both reset `cycle_count=0`.
9. **Animate displayed score** (per tick):
   ```
   if (score-show_score > 100000) show_score += 100000
   else if (>25000) += 25000
   else if (>10000) += 10000
   else if (>5000)  += 5000
   else if (show_score < score) += 1000
   ```
10. **Player respawn/death timing** (§8).
11. `cycle_count--`.

After ticks: `yield_timeslice()`; `frame_count++`; `s_draw_frame(s_buffer)`; `blit_to_screen`.

Exit: `s_stop_music()`; `fade_out_pal_black(100,...)`; if not quit, try high score (`qualify_hisc_table(get_space_hisc(), {level=0,name="",score})`; if qualifies → `s_get_player_name`, enter/sort, `show_scores(1,...)`); `clear(screen)`; `fade_in_pal_black(1,...)`.

---

### 7. Level system / wave spawning

`level_counter` increments each tick **only when `guardian_active == 0`** (bosses freeze progression). When `level_counter >= 80`:
- reset `level_counter = 0`;
- `while (s_level[event_counter].when == level_offset)`: if `enemy_type < 0` → restart marker: `event_counter=0; level_offset=0; difficulty++`; else `s_make_enemy_wave(&s_level[event_counter]); event_counter++`.
- `level_offset++`.

So `level_offset` ("time") advances ~once per 80 ticks (1.6 s) when not in boss fight. Events fire when their `when` equals current `level_offset`.

**Level table `s_level[]`** — fields `{when, enemy_type, movement_type, num, x, y, vx, vy, d1, d2}`. Full table (in order):

```
{   1, ENEMY03, SM_SIN_WAVE, 5, 160, 20, -0.5, 10,  2, 24}
{   4, ENEMY03, SM_COS_WAVE, 5, 160, 75, -0.5, 10,  2, 24}
{   6, ENEMY02, SM_STRAIGHT, 1, 160, 10, -0.5,  0,  0,  0}
{   7, ENEMY01, SM_STRAIGHT, 1, 160, 75, -0.5,  0,  0,  0}
{   8, ENEMY02, SM_STRAIGHT, 1, 160, 40, -0.5,  0,  0,  0}
{  12, ENEMY03, SM_SIN_WAVE, 6, 160, 40, -0.8, 10,  4, 20}
{  14, ENEMY07, SM_STRAIGHT, 1, 160, 40, -0.5,  0,  0,  0}
{  16, ENEMY02, SM_STRAIGHT, 1, 160, 86, -0.5,  0,  0,  0}
{  16, ENEMY05, SM_STRAIGHT, 1, 202, 92, -0.5,  0,  0,  0}
{  17, ENEMY06, SM_STRAIGHT, 1, 180,  0, -0.5,  0,  0,  0}
{  19, ENEMY03, SM_SIN_WAVE, 4, 160, 20, -0.5, 10,  2, 24}
{  19, ENEMY03, SM_SIN_WAVE, 4, 160, 75, -0.5, 10,  2, 24}
{  21, ENEMY05, SM_STRAIGHT, 1, 160, 92, -0.5,  0,  0,  0}
{  22, ENEMY07, SM_GO_DELAY, 1, 160, 80, -1,    0,100,100}
{  24, ENEMY03, SM_SIN_WAVE, 6, 160, 40, -0.5, 25,  4, 20}
{  27, ENEMY01, SM_STRAIGHT, 1, 160, 10, -0.5,  0,  0,  0}
{  28, ENEMY02, SM_STRAIGHT, 1, 160, 75, -0.5,  0,  0,  0}
{  29, ENEMY01, SM_STRAIGHT, 1, 160, 40, -0.5,  0,  0,  0}
{  30, ENEMY02, SM_STRAIGHT, 1, 160, 70, -0.5,  0,  0,  0}
{  31, ENEMY02, SM_STRAIGHT, 1, 160,  5, -0.5,  0,  0,  0}
{  32, ENEMY01, SM_STRAIGHT, 1, 160, 45, -0.5,  0,  0,  0}
{  33, ENEMY02, SM_STRAIGHT, 1, 200, 75, -0.5,  0,  0,  0}
{  36, ENEMY03, SM_SIN_WAVE, 8, 160, 50, -0.5, 40,  1, 32}
{  36, ENEMY03, SM_SIN_WAVE, 8, 176, 50, -0.5,-40,  1, 32}
{  45, ENEMY06, SM_STRAIGHT, 1, 160,  0, -0.5,  0,  0,  0}
{  45, ENEMY05, SM_STRAIGHT, 1, 160, 92, -0.5,  0,  0,  0}
{  47, ENEMY03, SM_SIN_WAVE, 8, 160, 50, -0.5,-40,  1, 32}
{  55, ENEMY06, SM_STRAIGHT, 1, 160,  0, -0.5,  0,  0,  0}
{  55, ENEMY05, SM_STRAIGHT, 1, 160, 92, -0.5,  0,  0,  0}
{  56, ENEMY06, SM_STRAIGHT, 1, 160,  0, -0.5,  0,  0,  0}
{  56, ENEMY05, SM_STRAIGHT, 1, 160, 92, -0.5,  0,  0,  0}
{  57, ENEMY06, SM_STRAIGHT, 1, 160,  0, -0.5,  0,  0,  0}
{  57, ENEMY05, SM_STRAIGHT, 1, 160, 92, -0.5,  0,  0,  0}
{  62, ENEMY07, SM_GO_DELAY, 1, 160, 40, -1,    0, 60,100}
{  63, ENEMY07, SM_GO_DELAY, 1, 160, 60, -1,    0,100,100}
{  64, ENEMY07, SM_GO_DELAY, 1, 160, 20, -1,    0, 80,100}
{  66, ENEMY14, SM_SIN_WAVE, 1, 160, 40, -0.5, 10,  4,  0}
{  68, ENEMY01, SM_STRAIGHT, 1, 160, 50, -0.5,  0,  0,  0}
{  69, ENEMY02, SM_STRAIGHT, 1, 160, 10, -0.5,  0,  0,  0}
{  70, ENEMY01, SM_STRAIGHT, 1, 160, 80, -0.5,  0,  0,  0}
{  70, ENEMY06, SM_STRAIGHT, 1, 160,  0, -0.5,  0,  0,  0}
{  71, ENEMY02, SM_STRAIGHT, 1, 160, 60, -0.5,  0,  0,  0}
{  72, ENEMY02, SM_STRAIGHT, 1, 160, -5, -0.5,  0,  0,  0}
{  73, ENEMY01, SM_STRAIGHT, 1, 190, 50, -0.5,  0,  0,  0}
{  73, ENEMY05, SM_STRAIGHT, 1, 160, 92, -0.5,  0,  0,  0}
{  77, ENEMY03, SM_SIN_WAVE, 8, 160, 50, -0.5, 30,  2, 32}
{  77, ENEMY03, SM_SIN_WAVE, 8, 176, 50, -0.5,-30,  2, 32}
{  84, ENEMY09, SM_STRAIGHT, 1,  60,150,  0,  -1,    0,0}   // 13× ENEMY09 swarm (when 84..86), x/y/vy vary:
{  84, ENEMY09, SM_STRAIGHT, 1,  80,140,  0, -0.5,   0,0}
{  84, ENEMY09, SM_STRAIGHT, 1, 100,170,  0,  -1,    0,0}
{  84, ENEMY09, SM_STRAIGHT, 1, 120,130,  0,  -1,    0,0}
{  84, ENEMY09, SM_STRAIGHT, 1,  70,120,  0,  -1,    0,0}
{  84, ENEMY09, SM_STRAIGHT, 1, 110,160,  0,  -1,    0,0}
{  85, ENEMY09, SM_STRAIGHT, 1,  65,150,  0, -0.5,   0,0}
{  85, ENEMY09, SM_STRAIGHT, 1,  85,170,  0,  -1,    0,0}
{  85, ENEMY09, SM_STRAIGHT, 1, 105,140,  0,  -1,    0,0}
{  85, ENEMY09, SM_STRAIGHT, 1, 125,120,  0,  -1,    0,0}
{  85, ENEMY09, SM_STRAIGHT, 1,  20,160,  0, -0.5,   0,0}
{  86, ENEMY09, SM_STRAIGHT, 1,  75,130,  0,  -1,    0,0}
{  86, ENEMY09, SM_STRAIGHT, 1, 115,160,  0,  -1,    0,0}
{  88, ENEMY07, SM_GO_DELAY, 1, 160, 40, -1,    0, 60,100}
{  89, ENEMY07, SM_GO_DELAY, 1, 160, 60, -1,    0,100,100}
{  90, ENEMY07, SM_GO_DELAY, 1, 160, 20, -1,    0, 80,100}
{  92, ENEMY07, SM_GO_DELAY, 1, 160, 20, -1,    0, 60,100}
{  93, ENEMY07, SM_GO_DELAY, 1, 160, 60, -1,    0,100,100}
{  94, ENEMY07, SM_GO_DELAY, 1, 160, 40, -1,    0, 80,100}
{  95, ENEMY07, SM_GO_DELAY, 1, 160, 55, -1,    0, 65,100}
{  96, ENEMY07, SM_GO_DELAY, 1, 160, 45, -1,    0,100,100}
{  97, ENEMY07, SM_GO_DELAY, 1, 160, 25, -1,    0, 80,100}
{  98, ENEMY07, SM_GO_DELAY, 1, 160, 50, -1,    0, 55,100}
{  99, ENEMY07, SM_GO_DELAY, 1, 160, 15, -1,    0,110,100}
{ 100, ENEMY07, SM_GO_DELAY, 1, 160, 70, -1,    0, 80,100}
{ 101, ENEMY04, SM_GO_DELAY, 1, 160, 20, -1,    0,100,150}
{ 105, ENEMY12, SM_STRAIGHT, 1, 160,-53, -0.5,  0,  0,  0}
{ 105, ENEMY11, SM_STRAIGHT, 1, 160, 73, -0.5,  0,  0,  0}
{ 105, ENEMY07, SM_GO_DELAY, 1, 200, 45, -1,    0, 80,100}
{ 107, ENEMY12, SM_STRAIGHT, 1, 162,-20, -0.5,  0,  0,  0}
{ 109, ENEMY11, SM_STRAIGHT, 1, 170, 30, -0.5,  0,  0,  0}
{ 111, ENEMY12, SM_STRAIGHT, 1, 162,-25, -0.5,  0,  0,  0}
{ 111, ENEMY14, SM_STRAIGHT, 1, 160, 80, -0.5,  0,  0,  0}
{ 113, ENEMY11, SM_STRAIGHT, 1, 160, 35, -0.5,  0,  0,  0}
{ 115, ENEMY12, SM_STRAIGHT, 1, 170,-15, -0.5,  0,  0,  0}
{ 117, ENEMY11, SM_STRAIGHT, 1, 162, 25, -0.5,  0,  0,  0}
{ 117, ENEMY14, SM_STRAIGHT, 1, 160,  8, -0.5,  0,  0,  0}
{ 119, ENEMY12, SM_SIN_WAVE, 1, 160,-60, -0.5, 20,  2,  0}
{ 119, ENEMY11, SM_SIN_WAVE, 1, 160, 80, -0.5, 20,  2,  0}
{ 121, ENEMY12, SM_SIN_WAVE, 1, 160,-40, -0.5, 20,  1,  0}
{ 121, ENEMY11, SM_SIN_WAVE, 1, 160,100, -0.5, 20,  1,  0}
{ 123, ENEMY12, SM_SIN_WAVE, 1, 160,-80, -0.5, 15,  2,  0}
{ 123, ENEMY11, SM_SIN_WAVE, 1, 160, 60, -0.5, 15,  2,  0}
{ 125, ENEMY12, SM_STRAIGHT, 1, 160,-53, -0.5,  0,  0,  0}
{ 125, ENEMY11, SM_STRAIGHT, 1, 160, 73, -0.5,  0,  0,  0}
{ 128, ENEMY13, SM_SIN_WAVE, 5, 160, 20, -0.8, 10,  2, 32}
{ 129, ENEMY13, SM_COS_WAVE, 5, 160, 75, -0.5, 10,  2, 32}
{ 131, ENEMY07, SM_GO_DELAY, 1, 200, 45, -1,    0, 80,100}
{ 133, ENEMY13, SM_COS_WAVE, 5, 160, 75, -0.5,  5,  3, 32}
{ 135, ENEMY13, SM_SIN_WAVE, 5, 160, 20, -0.8, 15,  1, 32}
{ 139, ENEMY08, SM_SIN_WAVE, 1, 160, 20, -0.5,  5,  1,  0}
{ 140, ENEMY08, SM_COS_WAVE, 1, 190, 60, -0.5,  4,  3,  0}
{ 140, ENEMY08, SM_SIN_WAVE, 1, 160, 40, -0.5,  6,  2,  0}
{ 142, ENEMY08, SM_COS_WAVE, 1, 160, 80, -0.5,  3,  4,  0}
{ 143, ENEMY08, SM_COS_WAVE, 1, 160, 70, -0.5,  5,  1,  0}
{ 143, ENEMY08, SM_COS_WAVE, 1, 190, 20, -0.5,  2,  4,  0}
{ 144, ENEMY08, SM_COS_WAVE, 1, 160, 60, -0.5,  3,  3,  0}
{ 144, ENEMY08, SM_SIN_WAVE, 1, 190, 30, -0.5,  4,  2,  0}
{ 146, ENEMY03, SM_SIN_WAVE, 4, 160, 20, -0.5, 10,  2, 24}
{ 146, ENEMY03, SM_SIN_WAVE, 4, 160, 75, -0.5, 10,  2, 24}
{ 149, ENEMY08, SM_SIN_WAVE, 1, 160, 60, -0.5,  5,  1,  0}
{ 150, ENEMY08, SM_COS_WAVE, 1, 190, 20, -0.5,  4,  3,  0}
{ 150, ENEMY08, SM_SIN_WAVE, 1, 160, 80, -0.5,  6,  2,  0}
{ 152, ENEMY08, SM_COS_WAVE, 1, 160, 40, -0.5,  3,  4,  0}
{ 153, ENEMY08, SM_COS_WAVE, 1, 160, 20, -0.5,  5,  1,  0}
{ 153, ENEMY08, SM_COS_WAVE, 1, 190, 70, -0.5,  2,  4,  0}
{ 154, ENEMY08, SM_COS_WAVE, 1, 160, 30, -0.5,  3,  3,  0}
{ 154, ENEMY08, SM_SIN_WAVE, 1, 190, 60, -0.5,  4,  2,  0}
{ 156, ENEMY12, SM_SIN_WAVE, 1, 160,-50, -0.5, 12,  2,  0}
{ 156, ENEMY11, SM_SIN_WAVE, 1, 160, 70, -0.5,-12,  2,  0}
{ 157, ENEMY12, SM_SIN_WAVE, 1, 190,-40, -0.5, 12,  2,  0}
{ 157, ENEMY11, SM_SIN_WAVE, 1, 190, 80, -0.5,-12,  2,  0}
{ 158, ENEMY12, SM_SIN_WAVE, 1, 210,-60, -0.5, 12,  3,  0}
{ 158, ENEMY11, SM_SIN_WAVE, 1, 210, 60, -0.5,-12,  3,  0}
{ 159, ENEMY12, SM_SIN_WAVE,10, 190,-60, -0.5, 20,  0, 24}
{ 159, ENEMY11, SM_SIN_WAVE,10, 190, 80, -0.5, 20,  0, 24}
{ 165, ENEMY12, SM_SIN_WAVE, 1, 210,-40, -0.5, 12,  3,  0}
{ 165, ENEMY11, SM_SIN_WAVE, 1, 210, 80, -0.5,-12,  3,  0}
{ 170, ENEMY09, ... }  // second ENEMY09 swarm, when 170..174, same 13-entry pattern as the 84..86 block
   (170: x60/y150/vy-1; 170: x80/y140/vy-0.5; 170: x100/y170/vy-1;
    171: x120/y130/vy-1; 171: x70/y120/vy-1; 171: x110/y160/vy-1;
    172: x65/y150/vy-0.5; 172: x85/y170/vy-1;
    173: x105/y140/vy-1; 173: x125/y120/vy-1; 173: x20/y160/vy-0.5;
    174: x75/y130/vy-1; 174: x115/y160/vy-1)  all SM_STRAIGHT,vx0,d1=0,d2=0
{ 176, ENEMY07, SM_GO_DELAY, 1, 160, 45, -1,    0,100,100}
{ 177, ENEMY07, SM_GO_DELAY, 1, 160, 25, -1,    0, 80,100}
{ 178, ENEMY07, SM_GO_DELAY, 1, 160, 50, -1,    0, 55,100}
{ 179, ENEMY07, SM_GO_DELAY, 1, 160, 15, -1,    0,110,100}
{ 180, ENEMY07, SM_GO_DELAY, 1, 160, 70, -1,    0, 80,100}
{ 181, ENEMY07, SM_GO_DELAY, 1, 160, 20, -1,    0,100, 80}
{ 182, ENEMY04, SM_GO_DELAY, 1, 160, 25, -1,    0,130,150}
// boss 1
{ 188, ENEMY15, SM_BOSS_1,   1, 160, 42, -0.5, 20, 90,  0}   // lower part
{ 188, ENEMY16, SM_BOSS_1,   1, 173, 20, -0.5, 20,103,  0}   // upper part
// restart marker
{ 189, -1, 0, 0, 0, 0, 0, 0, 0, 0}    // enemy_type<0 → loop level, difficulty++
{9999,  0, 0, 0, 0, 0, 0, 0, 0, 0}    // sentinel (never reached due to restart)
```

After the boss at offset 188, offset 189 holds the restart marker, so the level loops indefinitely with `difficulty++` each pass (enemy energy and score scale up).

---

### 8. Player death / respawn timing

`player_wait` drives the death/respawn cycle. On kill (`s_kill_player`): `player_wait = 100`, player explodes, `alive=0`. Each tick the loop checks:
- `if (player_wait == 50)`: `lives--; power_gauge = 0;`
  - if `lives == 0`: `s_activate_sign(1,-1)` (GAME_OVER rising), `s_fade_music=1`, `playing=0`, `player_wait = 999999` (never respawn).
  - else: `fade_out_pal_black(100)`; `show_score = score`; `s_reset_all_objects()`; `level_counter = -40`; `level_offset = MAX(level_offset-8, 0)`; rewind `event_counter` back to first event whose `when >= level_offset` (then nudge forward if it overshot), and set `level_offset = s_level[event_counter].when`; redraw; `fade_in_pal_black(100)`; `s_activate_sign(0,-1)` ("LETSGO").
- `if (player_wait == 1) s_setup_player();` (re-spawn flying in from x=-30).
- `if (player_wait) player_wait--;`

`s_kill_player`: sets alive=0, spawns explosion at player bbox center, `player_wait=100`, plays `play_sound_id_ex(SMPL_SHOOT, 100, 600, 0)` (pitch-bent shoot sound used as death).

---

### 9. Player ship (`s_update_player`)

Static `shoot_delay` (persists across calls). Movement bounds: `bx1=0, by1=-6, bx2=130, by2=85`.

Per tick:
- `poll_control(ctrl)`.
- `if up && y>by1: vy = -1`; `if down && y<by2: vy = 1`; `if left && x>bx1: vx = -1`; `if right && x<bx2: vx = 1`. (Velocities are SET, not accumulated; they decay below.)
- **Fire**: if `(is_fire || is_jump) && shoot_delay==0`: spawn bullets per `power_level` (see table), `shoot_delay=20`, `play_sound_id(SMPL_SPIT)`.
- `if (shoot_delay) shoot_delay--`.
- `if (!is_fire && !is_jump) shoot_delay = 0` (releasing the button cancels the cooldown — allows rapid tap fire).
- Position: `x += vx; y += vy`.
- Clamp: `if x<bx1: vx=1` (bounce-in); `if x>bx2: x=bx2; vx=0`; `if y<by1: y=by1; vy=0`; `if y>by2: y=by2; vy=0`.
- Velocity decay: `vx *= 0.8; vy *= 0.8`.

**Player weapon table** (`s_make_player_bullet` per shot, by power_level):
```
1: BULLET01
2: BULLET02
3: BULLET02 + BULLET06
4: BULLET02 + BULLET05 + BULLET06
5: BULLET03 + BULLET05 + BULLET06
6: BULLET03 + BULLET05 + BULLET08
7+: BULLET03 + BULLET07 + BULLET08   (default)
```

**Player bullet definitions** (`s_make_player_bullet`):
```
BULLET01: flags=SF_NORMAL, vx=3,  vy=0,    energy=1
BULLET05: flags=SF_NORMAL, vx=2,  vy=-1.5, energy=1
BULLET06: flags=SF_NORMAL, vx=2,  vy=1.5,  energy=1
BULLET02: flags=SF_ION,    vx=3,  vy=0,    energy=2
BULLET07: flags=SF_ION,    vx=2,  vy=-2,   energy=2
BULLET08: flags=SF_ION,    vx=2,  vy=2,    energy=2
BULLET03: flags=SF_WAVE,   vx=3,  vy=0,    energy=3
```
Each bullet: `bx=by=0; bw=img.w-1; bh=img.h-1; x = player.x+6; y = player.y+20 - bh/2`. type=SO_PLAYER_BULLET, alive=1. movement_type defaults to 0 → falls through `s_update_object` default (`x+=vx; y+=vy`).

Note `flags` is the **damage class**: SF_NORMAL bullets only hit enemies with SF_NORMAL set, etc. Higher tiers mix ION/WAVE to damage tougher foes (asteroids ENEMY01/02 are SF_WAVE-only, so only WAVE bullets harm them).

---

### 10. Enemy creation & per-type stats (`s_make_enemy`)

Common: type=SO_ENEMY, alive=1, vx=-0.5, vy=0, x=160, image=type, fire_counter=-1, bx=by=0, bw=img.w-1, bh=img.h-1. Then per-type overrides (energy is **base**, multiplied by difficulty below):

```
ENEMY01 small asteroid : energy=20, flags=SF_WAVE
ENEMY02 big asteroid   : energy=30, flags=SF_WAVE
ENEMY03 squid          : energy=3,  flags=SF_NORMAL|SF_ION|SF_WAVE
ENEMY04 space thug     : energy=16, flags=SF_ION|SF_WAVE, fire_counter=20, bx+=5,bw-=5
ENEMY05 up shooter     : energy=6,  flags=N|ION|WAVE, fire_counter=20
ENEMY06 down shooter   : energy=6,  flags=N|ION|WAVE, fire_counter=20
ENEMY07 single shooter : energy=10, flags=N|ION|WAVE, fire_counter=20, bx+=5,bw-=5
ENEMY08 mine           : energy=12, flags=ION|WAVE, bx+=3,bw-=6,by+=3,bh-=6
ENEMY09 up rocket (^)  : energy=4,  flags=N|ION|WAVE, bx+=2,bw-=4,by+=2,bh-=4
ENEMY10 down rocket(v) : energy=4,  flags=N|ION|WAVE, bx+=2,bw-=4,by+=2,bh-=4  (unused in table)
ENEMY11 up pillar (^)  : energy=4,  flags=0   (indestructible: 0 & anything = 0)
ENEMY12 down pillar(v) : energy=4,  flags=0   (indestructible)
ENEMY13 helmet squid   : energy=8,  flags=ION|WAVE
ENEMY14 star container : energy=4,  flags=N|ION|WAVE   (always drops powerup)
ENEMY15 saucer lower   : energy=100,flags=N|ION|WAVE, fire_counter=40   (boss)
ENEMY16 saucer upper   : energy=80, flags=ION|WAVE,  fire_counter=20    (boss)
```
Then: `energy = energy * difficulty;` `score = energy * energy * 1000;` `y = y` (passed in). ENEMY11/ENEMY12 have flags=0 → no bullet class matches → effectively invulnerable obstacles.

**`s_make_enemy_wave(e)`** spawns `e->num` enemies. For each `i` in 0..num-1: get free slot, call `s_make_enemy(e->enemy_type, e->y)` (note: this also grabs a slot internally, see below), then set `movement_type = e->movement_type` and per movement:
- SM_STRAIGHT: `x = e->x + i*e->d2; vx=e->vx; vy=e->vy`.
- SM_GO_DELAY: `x=e->x+i*e->d2; vx=e->vx; vy=e->vy; d1=e->d1; d2=e->d2`.
- SM_SIN_WAVE / SM_COS_WAVE: `x=e->x+i*e->d2; y=e->y; vx=e->vx; vy=e->vy; t = 2*i*img.w; d2=e->y; d1=e->d1`.
- SM_BOSS_1: `x=e->x; vx=e->vx; vy=e->vy; d1=e->d1; d2=e->d2; guardian_active++`.

(Implementation note: `s_make_enemy_wave` gets a free object `o`, but `s_make_enemy` ALSO calls `s_get_free_object` internally for the SAME slot since `o`'s `alive` was set; in practice both resolve to the same index because `s_get_free_object` returns the first non-alive slot and `s_make_enemy` sets it alive. A faithful port should: get slot, populate via make_enemy logic into that slot, then apply movement params. Net effect = one enemy per `i`.)

---

### 11. Movement (`s_update_object`)

Uses Allegro fixed-point trig. `fsin`/`fcos` take a fixed-point angle where a full circle = 256 (i.e. `itofix(angle)` with angle 0..255 = 0..360°). `fixtoi`/`ftofix`/`fmul`/`itofix`/`fixtof`. Reproduce: `sin(deg) = sin(angle/256 * 2π)`.

```
SM_STRAIGHT:  x += vx; y += vy
SM_GO_DELAY:  if (x > d1 || d2 == 0) { x += vx; y += vy } else { d2-- }
              // enemy moves left until x<=d1, then pauses for d2 ticks, then resumes
SM_SIN_WAVE:  x += vx; y = d2 + fixtoi(fmul(ftofix(vy), fsin(itofix(t)))); t += d1
              // y = d2 + vy*sin(2π*t/256)
SM_COS_WAVE:  x += vx; y = d2 + fixtoi(fmul(ftofix(vy), fcos(itofix(t)))); t += d1
SM_BOSS_1:    if (x > d1) { x += vx; t=0; ty=y; tx=x; }   // fly in to x=d1
              else {
                y = ty + fixtoi(fmul(ftofix(vy), fsin(itofix(t))));   // y = ty + vy*sin(2π*t/256)
                x = tx - fixtoi(10 * fsin(itofix(t>>1)));             // x = tx - 10*sin(2π*(t/2)/256)
                t++;
              }
default:      x += vx; y += vy
```

**Boundary culling** (after movement): `if x>160 && vx>0 → alive=0; else if y>120 && vy>0 → alive=0; else if x<-40 && vx<0 → alive=0; else if y<-40 && vy<0 → alive=0`. If the just-killed object was SM_BOSS_1, `guardian_active--`.

**Hit handling**: if `hit`: `hit=0`; if type==SO_PLAYER_BULLET → alive=0.

**Firing** (any object with fire_counter≥0): if `fire_counter>0` → decrement; if `==0` → reset `fire_counter = 100 + rand()%50` and fire based on `image`:
```
ENEMY07: 1 bullet  at (x, y+bh/2+2)  vx=-1.8, vy=0
ENEMY04: 3 bullets at y+bh/2 area:   (-1.5,-0.3),(-1.8,0),(-1.5,0.3)  [y offsets +0,+2,+4]
ENEMY05: 1 bullet at (x+bw/2, y)     vx=-0.5, vy=-1.8   (fires up)
ENEMY06: 1 bullet at (x+bw/2, y+bh)  vx=-0.5, vy=1.8    (fires down)
ENEMY16: 3 bullets at (x-3, y+bh-16): (-0.9,-0.5),(-1.2,0),(-0.9,0.5)
ENEMY15: radial burst — for i=0..255 step 32 (8 bullets):
           vx = cos((i-6)/256*2π), vy = sin((i-6)/256*2π)  [unit speed]
           origin (x+bw/2, y+bh); then fire_counter = 200 + rand()%50
```

**Enemy bullet** (`s_make_enemy_bullet(x,y,vx,vy)`): type=SO_ENEMY_BULLET, image=BULLET04, flags=SF_NORMAL, energy=1, bx=by=2, bw=img.w-5, bh=img.h-5, positioned so center at (x,y): `x = x - bw/2; y = y - bh/2`. movement_type=0 → default straight.

**Explosion update**: if type==SO_EXPLOSION: `image++; energy--; if (energy<=0) alive=0`. Explosion lifetime = 32 ticks (energy starts 32, image walks 0→31 selecting `s_expl_frame[image]`).

---

### 12. Collision (`s_check_collision` + `s_check_pp_collision`)

`s_check_collision(array_a, num_a, array_b, num_b)`: a = target object, b = projectile/other. Double loop: for each alive `a`, for each alive `b` with `!b.hit`, run pixel-perfect test on the two **full sprites** (`s_data[a.image].dat`, `s_data[b.image].dat`) at their integer positions `(a.x,a.y)`,`(b.x,b.y)`. Note: it tests the full sprite bitmaps, NOT the `bx/by/bw/bh` boxes — those boxes are only used for spawn positioning/centering, not collision.

**Pixel-perfect routine `s_check_pp_collision(spr1, spr2, x1, y1, x2, y2)`** (Ivan Baldo's PPCOL), exact algorithm:

1. **Bounding-box prelim**: `pp_check_bb_collision_general(x1,y1,w1,h1,x2,y2,w2,h2)` = NOT( x1≥x2+w2 OR x2≥x1+w1 OR y1≥y2+h2 OR y2≥y1+h1 ), with w/h = each sprite's full `->w`/`->h`. If no bbox overlap → return 0.
2. Compute shift deltas so the two sprites' overlap region aligns:
   - if x1>x2: dx1=0, dx2=x1-x2; else dx1=x2-x1, dx2=0.
   - if y1>y2: dy1=0, dy2=y1-y2; else dy1=y2-y1, dy2=0.
3. Overlap extent: `maxw = min(spr1.w-dx1, spr2.w-dx2)`; `maxh = min(spr1.h-dy1, spr2.h-dy2)`; then `maxw--; maxh--`.
4. `fy=dy1; fx=dx1; dy1+=maxh; dy2+=maxh; sx1=dx1+maxw; sx2=dx2+maxw`.
5. `depth = bitmap_color_depth(spr1)`. Only 8-bit path implemented.
6. `CHARVAR = bitmap_mask_color(spr1)` (= transparent index, **0** for 8-bit).
7. Scan from bottom-right of overlap up/left:
   ```
   for (; dy1>=fy; dy1--, dy2--)
     for (dx1=sx1, dx2=sx2; dx1>=fx; dx1--, dx2--)
       if (spr1->line[dy1][dx1] != CHARVAR && spr2->line[dy2][dx2] != CHARVAR)
         return 1;   // both pixels opaque → collision
   ```
   `line[row][col]` = direct pixel array (row-major). Return 0 if no overlapping opaque pixel found.

**TS reproduction**: keep each sprite's raw paletted pixel buffer; a pixel is opaque iff index ≠ 0. Use spr1's mask color (index 0) as the transparent test for BOTH sprites.

**Collision reactions** (in the a/b match block):

- **a=SO_ENEMY, b=SO_PLAYER_BULLET**:
  - Transform bullet to hit state: `b.image = BULLET_HIT; b.hit = 1; b.y += -5 + b.bh/2; b.x += 3`.
  - If `(a.flags & b.flags)` (bullet can harm enemy):
    - `a.energy -= b.energy; a.hit = 1`.
    - If `a.energy <= 0`: compute center `cx=a.x+a.bx+a.bw/2, cy=a.y+a.by+a.bh/2`; `a.alive=0`; if SM_BOSS_1 → `guardian_active--`, `play_sound_id(SMPL_E_DIE)`; `play_sound_id_ex(SMPL_SHOOT,100,600,0)`; `s_make_explosion(cx,cy)`; **powerup drop** if `rand()%100 > 85` (≈14%) OR image==ENEMY14 (always); `score += a.score`; **mine special** (image==ENEMY08): spawn 4 enemy bullets from (cx,cy): `(vx-1,-0.5),(vx-0.5,1),(vx+0.5,-1),(vx+1,0.5)` where vx=a.vx.
  - Else (bullet doesn't harm): `play_sound_id(SMPL_HIT)`.
- **a=SO_PLAYER, b=SO_ENEMY**: `s_kill_player()`.
- **a=SO_PLAYER, b=SO_ENEMY_BULLET**: `s_kill_player()`.
- **a=SO_PLAYER, b=SO_POWERUP**: `power_gauge++`; if `power_gauge >= 6`: `power_gauge=0`; if `power_level==7` (already max) → `score += 1000000`; else `power_level = MIN(power_level++, 7)` (increments); `play_sound_id(SMPL_HEART)`; else (`<6`) `play_sound_id(SMPL_STAR)`; remove powerup (`b.alive=0`).

Note: the status-bar gauge draws 5 stars (`power_gauge` shown 0..5), but power level advances when gauge reaches 6 — so the 6th pickup (gauge wraps) triggers the level-up. `power_level` runs 1..7 (7 = max, gives 1,000,000 pts per extra full gauge).

---

### 13. Powerups & explosions

**`s_make_powerup(x,y)`**: type=SO_POWERUP, alive=1, vx=-0.5, vy=0, x=x-8, y=y-8, image=POWERUP, bx=by=3, bw=img.w-7, bh=img.h-7. Drifts left, culled off-screen. movement_type=0 (default straight).

**`s_make_explosion(x,y)`**: type=SO_EXPLOSION, alive=1, vx=-0.5, vy=0, x=x-16, y=y-16, image=0, energy=32, bx=by=0, bw=img.w-1 (uses datafile index 0 = aaa_F1SHIP for the dummy w/h — image 0). Rendered specially (see §15), animates `s_expl_frame[0..31]`.

---

### 14. Stars / background scroll

**`s_make_random_star(s)`**: `x=rand()%160; y=rand()%120; color = rand()%2 + 2` (palette index 2 or 3); `dx = (color==2 ? -2 : -3)`. 64 stars; each tick `x += dx`; when `x<0`, re-randomize then set `x=159` (so a fresh star re-enters from right at a new y/color/speed).

**Background** (`s_draw_frame`): two blits of `BG1` (160-wide) for seamless horizontal scroll using `game_count`:
```
blit(BG1, bmp, 0,0, -(game_count % 160), 0, 160,120)
blit(BG1, bmp, 0,0, 160 - (game_count % 160), 0, 160,120)
```
`game_count` advances with the global timer (real-time, 50 Hz-ish). For TS: scroll offset = `game_count mod 160`, draw BG1 at `x = -off` and `x = 160-off`.

---

### 15. Rendering (`s_draw_frame`, `s_draw_object`, `s_draw_status_bar`)

`s_draw_frame` order: BG (2 blits) → 64 stars (`_putpixel` with star color) → powerups → enemies → player → player bullets → enemy bullets → sign (drawn directly: `LETSGO` or `GAME_OVER` bitmap at sign.x,y) → **explosions** drawn in DRAW_MODE_TRANS using `color_map=&s_blend_map` → status bar.

**`s_draw_object`**:
- Non-explosion: if `!hit || type==SO_PLAYER_BULLET` → `draw_sprite` (normal). Else (hit, non-bullet) → `draw_character(..., color 4)` (solid silhouette flash in palette index 4 — the "just got hit" white flash on enemies).
- Explosion: `c = (energy+8) >> 3`; draw up to three expanding rings (`circle` at center (x+15,y+15)): if c>1 radius `image+9` color c; if c>2 radius `image+8` color c-1; if c>3 radius `image+7` color c-2; then `draw_trans_sprite(s_expl_frame[image], x, y)` (translucent via blend map).

**`s_draw_status_bar(bmp, x=0, y=109)`**:
- Blit `STATUSBAR` to bmp region (0,109,160,11).
- Lives: for i<lives → `ST_LIFE` at (x+3+i*8, y+3).
- Stars gauge: for i in 0..4 → `ST_STAR_ON` if `i < power_gauge` else `ST_STAR_OFF`, at (x+36+i*8, y+3).
- Score: `show_score` printed right-aligned at (x+160,y+2) zero-padded to 11 digits (`SPACE_FONT`, color 3); if `score!=0` overprint `score` (non-padded) in color 4. (Padding loop builds "0...0" then concatenates the number; gives the layered shadow effect.)

**Explosion frame generation (`s_generate_explosions`)**: builds `s_expl_frame[0..31]` (32×32). Start: clear `tmp`, `circlefill(tmp,15,15,10,31)`. For each frame i: alloc bitmap; if `i<10 && (i&1)` add a random circle: `x=10+rand()%12, y=10+rand()%12, c=rand()%7+3`, `circlefill(tmp,x,y,c,44)` + `circle(tmp,x,y,c,3)`; then `s_blend_frame(tmp)` (3×3 box blur: each interior pixel = sum of 3×3 neighborhood /9); copy reduced into frame: `c = MIN(getpixel>>3, 4)`, `if c>1 putpixel(frame, c)`. So explosion frames are 5-color (indices 2..4) blurred blobs that dissipate over 32 frames.

**`s_blend_map`** (5×5 used, the translucency lookup `data[src][dst]` for `draw_trans_sprite`):
```
        dst:0 1 2 3 4
src 0:      0 1 2 3 4
src 1:      1 1 2 3 4
src 2:      2 2 3 4 4
src 3:      3 3 4 4 4
src 4:      4 4 4 4 4
```
This is the additive-clamp blend (max-ish toward 4) for layering explosion pixels over the background.

---

### 16. Signs (`s_activate_sign`)

`s_activate_sign(game_over, vy)`: sign.alive=1, type=SO_SIGN, d1=game_over (0=LETSGO,1=GAME_OVER). `b = letsgo/gameover bitmap`; `x = 80 - b.w/2; y = 120; vx=0; vy=vy`. Called with vy=-1 (rises up from bottom). Updated by `s_update_object` (default straight: y+=vy each tick) → drifts up; culled when y<-40 (top) since vy<0. Used at start ("LETSGO"), after each non-final death ("LETSGO"), and on game over ("GAME_OVER").

---

### 17. Transitions in/out (main game)

Entry: from `main.c` level-select, choosing the hidden "shooter" option (`level == -101`): `stop_music(); start_shooter(&ctrl, got_sound); ... start_music(MOD_MENU_SONG);`. `start_shooter(Tcontrol *c, int with_sound)`: sets `s_got_sound`, runs `s_init_shooter` (returns -1 on failure → uninit, return -1), `s_var.ctrl = c`, `s_run_shooter()`, then `s_uninit_shooter()`.

Exit: after main loop, high-score qualification against the **space** high-score table (`get_space_hisc()`): builds `Thisc{level=0, name="", score}`; if `qualify_hisc_table` → name entry screen (`s_get_player_name`: draws BG1 + "Congratulations…/Enter your name:", `fade_in_pal_black`, `get_string(...,10 chars max, SPACE_FONT, x=50,y=80,color=4, ctrl)`) → `enter_hisc_table`, `sort_hisc_table`, `show_scores(1, table)`. Then `clear(screen)`, `fade_in_pal_black(1,...)`. Control returns to main, which restarts menu music.

---

### 18. Browser-relevant notes

- **Blocking/file I/O**: `load_datafile("data/a45.dat")` with packfile password — must be pre-extracted/decoded for the browser; index map per §1. `log2file` (file writes) — drop/no-op.
- **Fades** (`fade_in_pal`, `fade_out_pal_black`, etc.) are blocking palette animations that also poll DUMB; replicate as async palette transitions.
- **Timer model**: relies on global `cycle_count` (accumulated 50 Hz logic ticks), `game_count`/`frame_count`/`logic_count`. The `while(cycle_count>0)` catch-up loop and `cycle_count=0` resets after pause/screenshot must be reproduced (fixed-step accumulator, clamp on long stalls).
- **`key[KEY_SPACE]`** = debug: disables player vs enemy-bullet collision while held. `key[KEY_ESC]` = pause menu, `key[KEY_F12]` = screenshot. Decide whether to keep.
- **Fixed-point trig**: full circle = 256 units; convert all `fsin(itofix(t))`/`fcos` to `Math.sin(t/256*2π)` etc. Movement uses doubles for x/y/v; keep float precision (e.g. `*0.8` velocity decay, `vx=-0.5`).
- **`rand()`** is C `rand()` (mod-based). For exact replay parity a seeded PRNG matching glibc/MSVC `rand` would be needed; otherwise visually-equivalent randomness is acceptable (star fields, powerup-drop 14% chance, fire-counter reload `100+rand()%50`, etc.).
- **Sounds**: `SMPL_SHOOT` (player fire/death, with pitch args 100,600,0 via `play_sound_id_ex`), `SMPL_SPIT` (player shoot), `SMPL_HIT` (bullet bounced off armor), `SMPL_E_DIE` (boss death), `SMPL_STAR` (star pickup), `SMPL_HEART` (power-level up). All from the main game's sample set.
- **Music**: single module SPACEMOD started at **order 0**; no mid-stage re-seek; volume fade = `*0.98`/tick on final game over.

---

# survey:script-scroller-token

## Scripting, Cutscenes, Text Scroller, Tokenizer

This subsystem covers three source modules: `token.c/.h` (a generic whitespace/quote tokenizer), `script.c/.h` (the cutscene/script interpreter with its own object/sprite system), and `scroller.c/.h` (the story/credits scrolling-text widget). All three are pure logic + Allegro drawing; they have no persistent state across cutscenes other than module-level globals reset on each `run_script`.

---

## 1. Tokenizer (`token.c` / `token.h`)

### 1.1 `Ttoken` struct
```c
typedef struct {
    char *word;            // heap-allocated copy of the token text (strdup)
    struct Ttoken *next;   // next token in singly-linked list (NULL-terminated)
} Ttoken;
```
A token list is a singly-linked list. The list returned by `tokenize` does NOT include the temporary "head" sentinel node (it is destroyed before return). Each `word` is an independently `malloc`'d (via `strdup`) C string.

### 1.2 API functions

- **`Ttoken *create_token(char *word)`**
  `malloc(sizeof(Ttoken))`. If non-NULL, sets `word = strdup(word)` (heap copy) and `next = NULL`. Returns the new token (or NULL on alloc failure).

- **`void destroy_token(Ttoken *t)`**
  `free(t->word); free(t);`. Frees one node. No NULL check.

- **`void flush_tokens(Ttoken *head)`**
  Recursively frees the whole list. If `head == NULL` returns. If `head->next != NULL` recurse into `head->next` first, then `destroy_token(head)`. (Post-order free.) TS port: iterative free / just drop references; GC handles it.

- **`void insert_token(Ttoken *list, Ttoken *t)`**
  Recursively walks to the tail and appends `t` (sets the last node's `next` to `t`). O(n) per insert → tokenize is O(n²) over token count, but token counts are tiny. TS: just push onto an array / keep a tail pointer.

- **`char *get_next_word(Ttoken *t)`**
  Returns `t->next->word`. If `t->next == NULL`, pops a `msg_box("<%s> has no next", t->word)` (a blocking modal error dialog) and then **still dereferences NULL** (would crash). In a faithful port, treat "no next word" as a fatal/authoring error; in practice well-formed scripts never hit this. Used by the interpreter to fetch the single argument of `load_map`, `show_bmp`, `wait`.

- **`void print_token(Ttoken *t)`** (debug only)
  Prints each `word` separated by spaces to stdout. Not used by game logic.

### 1.3 `tokenize(char *str)` — grammar & algorithm

Splits a single line `str` into a token list. Algorithm (exact):

1. Create sentinel `tok_list = create_token("head")`.
2. Loop while `str[i] != '\0'`:
   a. **Skip leading whitespace**: while `str[i]` is `' '` or `'\t'`, `i++`.
   b. **Quoted token**: if `str[i] == '"'`: `i++`; mark start `a = i`; advance `i` until `str[i] == '"'`; mark end `b = i`; then `i++` (skip closing quote). The token text is the substring between the quotes (quotes excluded). NOTE: no `'\0'` guard inside the inner loop — an unterminated quote runs off the end of the buffer (authoring bug; never happens with valid scripts).
   c. **Bare word**: else mark `a = i`; advance `i` until `str[i]` is `' '`, `'\t'`, or `'\0'`; mark `b = i`.
   d. Copy `word = str[a .. b-1]`, NUL-terminate.
   e. `create_token(word)` and `insert_token(tok_list, …)`.
3. After the loop: `tok_tmp->word[strlen(tok_tmp->word) - 1] = '\0';` — **strips the last character of the LAST token**. This exists because lines arrive with a trailing `\r`/`\n` still attached as part of the last bare word (see `get_line`, §2.5). This is a deliberate hack to drop the trailing line-ending character. CAUTION for the TS port: if the last token is a quoted string with no trailing whitespace/newline, this still chops its final character — but the script format always has the line terminator as part of the final token, and `get_line` keeps the terminator in `buf`, so the last token always carries it. Reproduce by: strip exactly one trailing char from the final token (equivalently, ensure each source line's terminator becomes part of the last token and remove it).
4. `tok_tmp = tok_list->next` (first real token); `destroy_token(tok_list)`; return `tok_tmp` (head of real list, or whatever — if line was empty, behavior is to still attempt step 3 on the sentinel; in practice the interpreter pre-filters empty/comment lines so tokenize is only called on non-empty lines).

**Grammar summary (EBNF-ish):**
```
line     := token (WS+ token)*
token    := quoted | bare
quoted   := '"' (any char except '"')* '"'
bare     := (any char except WS)+
WS       := ' ' | '\t'
```
Tokens are split on spaces/tabs only. Double-quoted spans allow embedded spaces and are kept verbatim (quotes removed). There is no escape mechanism. The trailing-char strip (step 3) removes the line terminator.

---

## 2. Script / Cutscene Engine (`script.c` / `script.h`)

### 2.1 Storage & data source
Scripts are passed to `run_script(char *script, DATAFILE *d)` as a single **plain-text string** (the whole script, multi-line, lines separated by `\n`/`\r`). The caller supplies the string and the Allegro `DATAFILE *d` to draw from. (In the original game these script texts come from datafile objects loaded elsewhere; this module just consumes the text + datafile pointer.) The module stores the datafile in the global `DATAFILE *data = d;`.

### 2.2 Module globals
```c
#define NO_CHANGE  -3249587      // sentinel "do not change this coordinate/dir"
DATAFILE *data;                  // active datafile (set from run_script arg)
BITMAP *buffer;                  // 160x120 saved background buffer
BITMAP *swap_buffer;             // 160x120 working/compose buffer
int script_done = 0;             // 0=running, 1=ended normally, -1=ESC aborted
Tscript_object *objects = NULL;  // head of live object linked list

#define MAX_SCRIPT_SOUNDS 16
int active_sounds[MAX_SCRIPT_SOUNDS];  // ids of sounds started by script (-1 = empty slot)
```
Both buffers are exactly **160×120** (the game's framebuffer size).

### 2.3 `Tscript_object` struct (a moving/animated sprite OR a line)
```c
typedef struct {
    char name[16];                  // object identifier (lookup key, case-insensitive)
    int x, y, vx, vy;               // position and velocity (integer px / px-per-tick)
    BITMAP *bmp[4];                 // up to 4 animation frames
    int frames;                     // number of animation frames (0 => single static frame)
    int dir;                        // 0=normal, 1=h-flip, 2=rotate
    int line;                       // 1 => this is a "line" object, not a sprite
    struct Tscript_object *line_from; // line endpoint source object
    struct Tscript_object *line_to;   // line endpoint dest object
    struct Tscript_object *next;      // next in list
} Tscript_object;
```
For a **line object**, `x,y` = start offset added to `line_from`'s position, and `vx,vy` = end offset added to `line_to`'s position (the names vx/vy are reused as the destination offset, NOT velocity). Line objects are never moved in the update step.

### 2.4 Object management functions

- **`Tscript_object *get_object(char *name)`** — linear search of `objects` by `stricmp` (case-insensitive) name match; returns node or NULL.
- **`Tscript_object *get_prev_object(char *name)`** — returns the node *before* the named node (NULL if it's the head or not found).
- **`int set_object(char *name, int x, int y, int dir)`** — find-or-create a sprite object:
  - If not found, `malloc`, mark `new_object`, init `x=0,y=0,line=0,frames=0`.
  - `x = (x==NO_CHANGE ? o->x : x)`; same for `y` and `dir`. (NO_CHANGE preserves previous value.)
  - `vx = vy = 0` (creating/setting an object zeroes its velocity).
  - `strcpy(o->name, name)`.
  - **Bitmap assignment by name** (case-insensitive `stricmp`, except `drumcan*` uses `strncmp(name,"drumcan",7)`):
    | name | frames | bmp[0..] (datafile objects) |
    |------|--------|------------------------------|
    | `helicopter` | 4 | CHOPPER1, CHOPPER2, CHOPPER3, CHOPPER4 |
    | `cage1` | (0) | CAGE_SML1 |
    | `cage2` | (0) | CAGE_BIG |
    | `cage3` | (0) | CAGE_SML2 |
    | `chain` | (0) | CHAIN |
    | `lola` | (0) | LOLA |
    | `alex` | (0) | ALEX |
    | `ufo` | (0) | UFO_BIG |
    | `ufo0` | (0) | UFO0 |
    | `ufo1` | (0) | UFO1 |
    | `beam` | (0) | UFOBEAM |
    | `ship0` | (0) | SHIP0 |
    | `ship1` | (0) | SHIP1 |
    | `ball` | (0) | HERO_BALL |
    | `drumcan*` (prefix) | (0) | DRUMCAN |
    | anything else | (0) | bmp[0]=NULL (invisible object, e.g. used as a line anchor / camera point) |
    Only `helicopter` sets `frames=4`; all others leave `frames` as whatever it was (0 on creation), so they render a single static frame `bmp[0]`.
  - If new, prepend to `objects` list. Returns 1 (0 on malloc failure).
- **`int set_line(char *name, src, sx, sy, dst, dx, dy)`** — find-or-create a line object:
  - If not found, malloc, mark new, set `line=1`.
  - `x=sx, y=sy, vx=dx, vy=dy`; `strcpy name`; all 4 bmp = NULL; `line_from=src`, `line_to=dst`. Prepend if new. Returns 1.
- **`int move_object(char *name, int vx, int vy)`** — set velocity of an existing object; returns 0 if not found.
- **`void delete_object(char *name)`** — unlink and `free` the named node (fixing head or prev->next). No-op if not found.
- **`void delete_all_objects()`** — free entire list, set `objects=NULL`. (Called at end of `run_script`.)

### 2.5 `get_line(char *dst, char *src)` — line splitter
Copies characters from `src` to `dst` until (and **including**) a terminator `\n`, `\r`, or `\0`, then writes a trailing `'\0'` to `dst`. Returns the pointer to the char *after* the terminator (the loop copies the terminator then stops, advancing src one past it). So `buf` contains the line **with its terminator char still in it** — which is exactly why `tokenize` strips one trailing char (§1.3 step 3). At end-of-script the terminator is `\0`; the returned `src` then points at the byte after the `\0`, and the main loop terminates via `script_done`, so reading past end is governed by `end_script`/`script_done`.

### 2.6 Main interpreter loop — `run_script(char *script, DATAFILE *d)`
Returns **-1 if ESC was pressed during the script, 0 otherwise**.

Setup:
1. `data = d`.
2. `clear_keybuf()`.
3. Init `active_sounds[i] = -1` for all 16 slots.
4. `swap_buffer = create_bitmap(160,120)`; `buffer = create_bitmap(160,120)`.
5. `script_done = FALSE (0)`.

Loop `while(!script_done)`:
1. `script = get_line(buf, script)` — pull next line into `buf[512]`.
2. **Skip line** if `buf[0]` is one of `'#'`, `'\n'`, `'\r'`, `'-'` (comment `#`, blank line, or a line starting with `-`, used as a separator/comment). Otherwise:
3. `token = tokenize(buf)`. If non-NULL, dispatch on `token->word` (case-insensitive `stricmp`):

#### 2.7 Command reference (opcode set)
The first token is the command; remaining tokens are arguments. `token->next` is the first argument. `get_next_word(token)` returns the single argument right after the command.

| Command | Args | Handler | Effect |
|---|---|---|---|
| `load_map` | `<fname>` | `cmd_loadmap` | `new_game(0); new_level(fname, -2, 0);` — loads a level/map (entry params: start position code `-2`, flag `0`). Cross-module: `main.c` game/level system. |
| `draw_map` | — | `cmd_drawmap` | `draw_frame(swap_buffer, 0)` — render the loaded map frame into swap_buffer. |
| `set` | see below | `cmd_set(token->next)` | Create/update an object or a line. |
| `move` | `<name> <vx> <vy>` | `cmd_move` | Set velocity of existing object: `vx=atoi(arg2), vy=atoi(arg3)`. |
| `delete` | `<name>` | `cmd_del` | `delete_object(name)`. |
| `run` | `<loops>` | `cmd_run` | Run the simulation/animation for `loops` logic ticks (see §2.9). |
| `speak` | see speak fmt | `cmd_speak(token->next, arrow=1)` | Draw a speech bubble WITH pointer arrow. |
| `text` | see speak fmt | `cmd_speak(token->next, arrow=0)` | Draw a bubble WITHOUT arrow. |
| `save_buffer` | — | `cmd_savebmp` | `blit(swap_buffer → buffer)` — snapshot current swap_buffer as the persistent background. |
| `show_bmp` | `<which>` | `cmd_showbmp(arg)` | Load a backdrop into swap_buffer (see §2.8). |
| `blit` | — | `cmd_blit` | `blit_to_screen(swap_buffer)` — present swap_buffer to the physical screen (scaled). |
| `fade_in` | — | `cmd_fadein` | `fade_in_pal(100)` — palette fade-in, speed 100. |
| `fade_out` | — | `cmd_fadeout` | `fade_out_pal(100)` — palette fade-out, speed 100. |
| `wait` | `<msec>` | `cmd_wait(atoi(arg))` | `esc_rest(msec)` — block ~msec, ESC-abortable (see §2.10). |
| `play_sample` | `<id> [vol] [freq] [loop]` | `cmd_play_sample` | Play sound id (see §2.11). |
| `stop_sample` | `<id>` | `cmd_stop_sample` | Stop sound id, forget it. |
| `end_script` | — | `cmd_end` | `script_done = 1` (normal end). |
| (unknown) | — | — | `msg_box("unknown: <word>")` blocking modal. |

After dispatch, `flush_tokens(token)` frees the token list.

Teardown after loop: `delete_all_objects()`; `destroy_bitmap(buffer)`; `destroy_bitmap(swap_buffer)`; stop & forget every still-active sound in `active_sounds`. Return `script_done == -1 ? -1 : 0`.

#### 2.8 `cmd_showbmp(name)` backdrops
- `"buffer"` → `blit(buffer → swap_buffer)` (restore saved background).
- `"treetops"` → `blit(data[INTRO_BG].dat → swap_buffer)` (datafile object **INTRO_BG**).
- `"darkness"` → `clear_to_color(swap_buffer, 2)` (fill with palette index **2**).
- (any other) → no effect.

#### 2.9 `cmd_set` argument grammar
`set <name> ...`
- **If `name` starts with `"line"`** (`strncmp(name,"line",4)==0`): line form
  `set <linename> <srcObjName> <sx> <sy> <dstObjName> <dx> <dy>`
  - Looks up `src = get_object(srcName)` and `dst = get_object(dstName)`; if either missing → return (no-op). Each missing intermediate token → return.
  - `sx,sy,dx,dy = atoi(...)`. Calls `set_line(name, src, sx, sy, dst, dx, dy)`.
  - Render: a `line()` from `(line_from.x+x, line_from.y+y)` to `(line_to.x+vx, line_to.y+vy)` in color **1**.
- **Else** sprite form: `set <name> <x> <y> [dir]`
  - `x`: if first char is `'*'` → `NO_CHANGE`, else `atoi`. Same for `y` (`'*'` keeps old value).
  - `dir` (optional 4th arg): `"right"` → `1` (h-flip), `"rotate"` → `2`, anything else → `0` (normal). If no 4th arg, `dir` stays `NO_CHANGE` → preserves previous dir.
  - Calls `set_object(name, x, y, dir)`.

#### 2.10 `cmd_run` simulation loop — `cmd_run(token->next)`
`loops = atoi(arg)`. A `static int i = 0` persists across all `run` commands (used for rotation phase). Sets `cycle_count = 0` (the 50 Hz tick counter, incremented by the timer ISR).

Outer loop `while(loops && !script_done)`:
- **Logic sub-loop** `while(cycle_count > 0 && loops && !script_done)` (catch-up: runs one logic step per elapsed tick):
  - `logic_count++` (global animation/frame counter).
  - `poll_music()` (keep music streaming — DUMB).
  - For each object: if **not** a line, `o->x += o->vx; o->y += o->vy;` (integrate position by velocity, one px-step per tick).
  - If `key[KEY_ESC]` → `script_done = -1`.
  - `i++; loops--; cycle_count--;`
- `yield_timeslice()`.
- **Compose frame**: `blit(buffer → swap_buffer)` (start from saved background).
- **Draw each object** in list order:
  - If `bmp[0] != NULL` (sprite): `frame = (frames ? logic_count % frames : 0)`.
    - `dir==1` → `draw_sprite_h_flip(swap_buffer, bmp[frame], x, y)`.
    - `dir==0` → `draw_sprite(swap_buffer, bmp[frame], x, y)`.
    - else (`dir==2`, rotate) → `rotate_sprite(swap_buffer, bmp[frame], x, y, itofix(-8*i))`. The rotation angle is Allegro fixed-point `itofix(-8*i)` where `i` is the global step counter. Allegro angles are 0–255 = full circle (binary angle), so the sprite rotates `-8` binary-angle units per simulation step (i.e. one full revolution every 32 steps, counter-clockwise sign).
  - Else if `line`: draw `line(swap_buffer, from.x + o->x, from.y + o->y, to.x + o->vx, to.y + o->vy, 1)` (color 1).
- `blit_to_screen(swap_buffer)`.

So `run N` advances all objects by their velocities for N ticks, animating helicopter frames and rotating any rotate-dir sprites, presenting to screen each rendered batch. Timing is locked to the global 50 Hz `cycle_count`/`logic_count` timers. Frame selection uses `logic_count % frames` (global counter), NOT a per-object counter.

#### 2.11 Sound handling
- **`int remember_sound(int id)`** — find first `active_sounds[i] == -1` slot (loop guarded by `i < MAX_SCRIPT_SOUNDS`); if full (`i == 16`) return 0; else store id, return 1. (Note: loop tests `active_sounds[i]!=-1 && i<16`; when full, `i==16` and it reads `active_sounds[16]` out of bounds before the `&&` short-circuits on the next iteration — but since the `!=-1` is evaluated first at i=16 it's a 1-element OOB read; benign in practice. TS port: just check `i < 16` first.)
- **`void forget_sound(int id)`** — find slot with that id, set to `-1`.
- **`cmd_play_sample(t)`**: args `id [vol] [freq] [loop]`. Defaults `vol=100, freq=1000, loop=0`. Parsing walks `t->next` chain: arg after id = vol, then freq, then loop (each via `atoi`, only if the token exists). `id = atoi(t->word)`. If `remember_sound(id)` succeeds → `play_sound_id_ex(id, vol, freq, loop)`; else `log2file("*** cannot play sample %d, buffer full", id)`. The arg order in the script is `play_sample <id> <vol> <freq> <loop>`.
- **`cmd_stop_sample(t)`**: `id = atoi(t->word)`; `stop_sound_id(id)`; `forget_sound(id)`.

#### 2.12 `esc_rest(int millis)` — ESC-abortable wait
```
clicks = millis / 20;        // 20 ms per click → 50 Hz units
count = 0;
while(count < clicks && !key[KEY_ESC]) {
    cycle_count = 0;
    poll_music();
    count++;
    while(!cycle_count);      // BLOCKING spin until the 50Hz timer ISR sets cycle_count
    yield_timeslice();
}
if (key[KEY_ESC]) script_done = -1;
```
So `wait msec` waits `floor(msec/20)` ticks of 20 ms each, polling music, abortable by ESC (which also sets `script_done=-1` to abort the whole script). **Browser note:** the `while(!cycle_count);` busy-wait and the blocking model must be reimplemented as an async/`requestAnimationFrame`-driven tick loop. The whole script engine is written assuming a blocking synchronous main loop with a 50 Hz timer ISR (`cycle_count`, `logic_count`) — in the TS port the entire `run_script` becomes a coroutine/state machine that yields one tick at a time.

### 2.13 `draw_speak_bulb(...)` — speech-bubble renderer
Signature: `draw_speak_bulb(BITMAP *bmp, DATAFILE *d, int src_x, int src_y, int up, int left, int lines, char **rows, int arrow)`. Also exported in `script.h`; called by `cmd_speak` and presumably elsewhere.

`cmd_speak(t, arrow)` parses tokens into the call:
`speak <sx> <sy> <orientation> <numlines> "<line0>" "<line1>" ...`
- `sx = atoi`, `sy = atoi`.
- orientation word: default `up=0, left=1`. `"right"` → `left=0`; `"up"` → `up=1`; `"upright"` or `"rightup"` → `up=0,left=0`. (Note: there is no token combination yielding `up=1,left=0` or `up=1,left=1` other than plain `up`; `up` keeps `left=1`.)
- `lines = MIN(atoi, 8)` (max 8 rows; `rows[8]` array).
- Then read `lines` tokens as the text rows (each a quoted string from the script).
- Calls `draw_speak_bulb(swap_buffer, data, sx, sy, up, left, lines, rows, arrow)`.

Rendering math (font = datafile object **THE_FONT**):
1. `max_w = max over rows of text_length(THE_FONT, row)`.
2. Bubble box coords:
   - `x1 = MAX(src_x - max_w/2 - 8, 4)`
   - `x2 = x1 + max_w + 8`
   - if `x2 > 156`: `x2 = 156; x1 = x2 - max_w - 16` (clamp to right edge; screen width 160).
   - `y2 = src_y - 10`
   - `y1 = src_y - 10 - lines*9 - 8` (each line is 9 px tall, +8 padding).
   - arrow anchor: `xa = src_x - 4`; `ya = (up ? y1 - 10 : src_y - 10)`.
3. Fill: rounded-rect look via two `rectfill`s in color **4**:
   - `rectfill(x1, y1+4, x2, y2-4, 4)`
   - `rectfill(x1+4, y1, x2-4, y2, 4)`
4. Border lines (color **1**): left `(x1,y1+4)-(x1,y2-4)`, top `(x1+4,y1)-(x2-4,y1)`, right `(x2,y1+4)-(x2,y2-4)`, bottom `(x1+4,y2)-(x2-4,y2)`, plus a second right line at `x2+1` and a second bottom at `y2+1` (1px thicker on right/bottom).
5. Corner sprites (datafile): `BULB_TL` at `(x1,y1)`, `BULB_BL` at `(x1,y2-5)`, `BULB_TR` at `(x2-5,y1)`, `BULB_BR` at `(x2-5,y2-5)`.
6. If `arrow`: draw the pointer sprite at `(xa,ya)`, selected by `(left,up)`:
   - `left && up` → `BULBA_TL`; `left && !up` → `BULBA_BL`; `!left && up` → `BULBA_TR`; `!left && !up` → `BULBA_BR`.
7. Text: for each row `i`, `textout(bmp, THE_FONT, rows[i], x1+4, y1+5 + i*9, 1)` (color **1**, line pitch 9 px).

**Datafile objects referenced by this subsystem** (indices into the DATAFILE; defined in `../data/data.h`): `THE_FONT`, `BULB_TL`, `BULB_TR`, `BULB_BL`, `BULB_BR`, `BULBA_TL`, `BULBA_TR`, `BULBA_BL`, `BULBA_BR`, `INTRO_BG`, `CHOPPER1..4`, `CAGE_SML1`, `CAGE_BIG`, `CAGE_SML2`, `CHAIN`, `LOLA`, `ALEX`, `UFO_BIG`, `UFO0`, `UFO1`, `UFOBEAM`, `SHIP0`, `SHIP1`, `HERO_BALL`, `DRUMCAN`. (Numeric values are in the generated `data.h`, not in these files; resolve there.)

### 2.14 Cross-module dependencies
- `timer.h`: globals `cycle_count` (per-tick, reset/decremented manually, 50 Hz), `logic_count` (global frame counter).
- `main.h`: `new_game(int)`, `new_level(char*,int,int)`, `draw_frame(BITMAP*,int)`, `fade_in_pal(int)`, `fade_out_pal(int)`, `blit_to_screen(BITMAP*)`, `play_sound_id_ex(id,vol,freq,loop)`, `stop_sound_id(id)`, `poll_music()`, `log2file(...)`, `msg_box(char*)`.
- Allegro: `key[]`, `KEY_ESC`, bitmap/blit/draw_sprite/draw_sprite_h_flip/rotate_sprite/rectfill/line/textout/text_length/clear_to_color/itofix, `clear_keybuf`, `yield_timeslice`.
- `token.h`: `tokenize`, `get_next_word`, `flush_tokens`, `Ttoken`.

---

## 3. Story / Credits Scroller (`scroller.c` / `scroller.h`)

A self-contained text-scroll widget supporting two modes: **horizontal** (single-line marquee, e.g. a title scroller) and **vertical** (multi-line credits/story crawl).

### 3.1 `Tscroller` struct
```c
#define MAX_LINES_IN_SCROLLER 512   // max lines for vertical mode

typedef struct {
    int horizontal;      // TRUE = horizontal marquee, FALSE = vertical crawl
    char *text;          // pointer to the text (MODIFIED IN PLACE in vertical mode)
    FONT *fnt;           // Allegro font
    int font_height;     // = text_height(fnt)
    int width, height;   // window size (clip rect)
    int offset;          // current scroll offset (px); decremented to scroll up/left
    int rows;            // number of lines (vertical mode)
    int length;          // pixel length of the text (horizontal mode)
    char *lines[512];    // per-line pointers into `text` (vertical mode)
} Tscroller;
```

### 3.2 `init_scroller(sc, FONT *f, char *t, int w, int h, int horiz)`
- `fnt=f`, `font_height = text_height(f)`, `height=h`, `horizontal=horiz`, `text=t`, `width=w`.
- **Horizontal**: `length = text_length(fnt, text)`; `offset = width` (start fully off the right edge).
- **Vertical** (DESTRUCTIVE to `t`): splits `text` on `'\n'` in place:
  - `lines[0] = text`, `rows = 1`.
  - For each char i in `[0,strlen)`: if `text[i]=='\n'` and `rows < 512`: `lines[rows] = &text[i+1]`; `rows++`; `text[i] = '\0'` (replace newline with NUL → each `lines[k]` is now a C string).
  - `offset = height` (start below the window).
  **Browser note:** because it mutates the input buffer, the caller's string is consumed; in TS, split into an array of lines instead (don't mutate shared source). The comment in source explicitly warns "the input text (t) will be messed up if horiz = 0".

### 3.3 `draw_scroller(sc, BITMAP *bmp, int x, int y)`
Clips drawing to the window rect `(x,y)-(x+width, y+height)` then restores full-bitmap clip after.
- **Horizontal**:
  - Cull: if `offset < -length` return; if `offset > width` return.
  - `set_clip(bmp, x, y, x+width, y+height)`.
  - Draw drop-shadow: `textout(bmp, fnt, text, x+offset+1, y+1, 1)` (color **1**, offset +1,+1).
  - Draw main: `textout(bmp, fnt, text, x+offset, y, 3)` (color **3**).
  - Restore clip `(0,0)-(w-1,h-1)`.
- **Vertical**:
  - Cull: if `offset < -rows*font_height` return; if `offset > height` return.
  - `set_clip` to window.
  - For each row i in `[0,rows)`:
    - if `i*font_height + offset <= height` AND `(i+1)*font_height + offset >= 0` (i.e. the line intersects the window vertically), draw it:
      `textout_centre(bmp, fnt, lines[i], x + (width>>1), i*font_height + y + offset, -1)`.
      Color `-1` means use the font's own embedded color (color-font / pre-colored bitmap font). Horizontal centering at window mid-x (`width>>1` = `width/2`).
  - Restore clip.

Line vertical pitch = `font_height` (no extra padding in vertical mode; contrast with the speak-bulb's fixed 9 px).

### 3.4 `scroll_scroller(sc, int step)`
`offset += step`. To scroll a vertical crawl upward or a horizontal marquee leftward, pass a **negative** step each tick. Scroll speed is entirely caller-controlled (px per call); these files define no fixed speed constant.

### 3.5 `scroller_is_visible(sc)` — returns FALSE when scrolled fully out
- Horizontal: FALSE if `offset < -length` or `offset > width`.
- Vertical: FALSE if `offset < -rows*font_height` or `offset > height`.
- Else TRUE. Used by callers to detect when a scroller has finished (e.g. loop credits or end the screen).

### 3.6 `restart_scroller(sc)`
Resets `offset`: horizontal → `width`; vertical → `height` (back to the start-off-screen position).

### 3.7 Cross-module notes
- Pure Allegro: `text_height`, `text_length`, `textout`, `textout_centre`, `set_clip`, `FONT`, `BITMAP`, `TRUE/FALSE`.
- No timing inside the scroller — the host loop calls `scroll_scroller` once per tick with a chosen step and `draw_scroller` once per frame. Speed/fonts/data source (which datafile font, which text object) are decided by the caller, not by these files.
- Colors used: horizontal shadow=1, horizontal main=3; vertical uses the font's intrinsic color (`-1`).

---

## 4. Browser-port summary / quirks
- **Blocking model**: `run_script`, `cmd_run`, `esc_rest` all assume a synchronous main thread with a hardware 50 Hz timer ISR driving `cycle_count`/`logic_count`, and use `while(!cycle_count);` spin-waits and `yield_timeslice()`. Reimplement the entire interpreter as a tick-driven coroutine/generator: each `wait`/`run` becomes "advance N ticks" and yields to the rAF loop. ESC handling sets `script_done=-1` and unwinds.
- **Modal blocking dialogs**: `msg_box(...)` (unknown command, `get_next_word` missing-next) is a blocking native dialog; in the browser replace with a console error/log and continue (these only fire on malformed scripts).
- **In-place string mutation**: `tokenize`'s last-token-trim and the vertical scroller's `\n`→`\0` splitting mutate buffers; in TS use arrays/`split('\n')` instead.
- **Out-of-bounds reads** in `remember_sound` (i==16) are benign; guard `i<16` first in the port.
- **Coordinate space**: everything is in the native 160×120 framebuffer; all magic numbers (4, 156, 160, 120, 9, 10, 8) are in that space. Color indices (1,2,3,4) are palette indices in the 8-bit paletted framebuffer.
- **Rotation**: `rotate_sprite(... itofix(-8*i))` uses Allegro binary angles (256 = 360°); reproduce as `angle_deg = -(8*i) * 360/256 = -11.25°*i`, rotating about the sprite's top-left placement at `(x,y)` per Allegro's `rotate_sprite` pivot semantics (pivot = sprite center, drawn so center lands appropriately — match Allegro 4 `rotate_sprite` exactly: it rotates around the sprite's center and positions the sprite's top-left at x,y before rotation).

---

# survey:hud-hisc-options-edit

I now have complete coverage. Here is the spec.

## High Scores, Options, and Level Editor

This spec covers three subsystems: the high-score table (`hisc.c`/`.h`), the persistent options struct (`options.c`/`.h`), and the level editor (`edit.c`/`.h`). It also documents the `main.c` glue that drives them (persistence files, name entry, score qualification flow, editor invocation), because that glue defines the on-disk formats and integration points a TS port must reproduce.

---

### 1. High Score Table (`hisc.c` / `hisc.h`)

#### 1.1 Constants
- `MAX_SCORES = 5` — table length (every table is exactly 5 entries).

#### 1.2 Struct `Thisc` (a single score post)
```c
typedef struct {
   char name[10];      // C string, NUL-terminated, max 9 visible chars
   unsigned int score; // 32-bit unsigned
   unsigned int level; // 32-bit unsigned (1-based level reached)
} Thisc;
```
On a 32-bit build `sizeof(Thisc)` = **18 bytes** (10 + 4 + 4) — but note alignment: most compilers pad to a 4-byte boundary, so `sizeof(Thisc)` is actually **20 bytes** (10-byte char array + 2 padding bytes + two 4-byte ints). This matters for the on-disk format (see 1.9). For the TS port, store as `{ name: string, score: number, level: number }`; the byte layout only matters if you parse legacy `.hi` files (not recommended — use localStorage instead).

#### 1.3 Two live tables (from `main.c`)
- `hisc_table` — the normal game high scores. Drawn with color **1**, `show_level = 1` (true).
- `hisc_table_space` — the "space" bonus high scores, shown only when `options.one_hundred` is set (player got 100%). Drawn with color **4**, `show_level = 0` (false). Uses a special background.

Both are allocated via `make_hisc_table()` (a `malloc(5 * sizeof(Thisc))`; returns NULL on failure → fatal error in `init_game`).

#### 1.4 `qualify_hisc_table(table, post) → int`
Returns 1 (qualifies) if BOTH:
- `post.score != 0`, AND
- `post.score >= table[i].score` for **any** `i` in `[0,5)`.

Exact:
```
if (post.score == 0) return 0;
for i in 0..4: if (post.score >= table[i].score) return 1;
return 0;
```
So a score equal to the lowest existing entry still qualifies.

#### 1.5 `sort_hisc_table(table)`
In-place **insertion sort, descending by score** (highest first). Equal scores keep stable-ish order (the `>` test means an inserted equal element does not displace earlier equals).
```
for i in 1..4:
   tmp = table[i]; j = i
   while (j != 0 && tmp.score > table[j-1].score):
      table[j] = table[j-1]; j--
   table[j] = tmp
```

#### 1.6 `enter_hisc_table(table, post)`
Replaces the entry with the **lowest** score by `post`. Finds lowest using `<=` (so on ties it picks the **last/highest index** with that minimum). After this, the caller always re-sorts.
```
lo = table[0].score; loID = 0
for i in 0..4: if (table[i].score <= lo) { loID = i; lo = table[i].score }
table[loID] = post
```

#### 1.7 `reset_hisc_table(table, name, hi, lo)` — default seeding
Fills all 5 entries evenly spaced from `lo` to `hi`, with names set to `name` and synthetic levels.
```
d   = (hi - lo) / (MAX_SCORES - 1)   // integer division, /4
acc = lo
for i in 0..4:
   table[i].name  = name
   table[i].level = i*2 + 2          // → 2, 4, 6, 8, 10
   table[i].score = acc
   acc += d
```
Note this produces ascending scores; `main.c` calls `sort_hisc_table` immediately after to flip to descending.

**Default seed values (from `main.c` `init_game`, used when `alex4.hi` is missing/unreadable):**
- Normal table: `reset_hisc_table(hisc_table, "alex", 25000, 5000)` → `d = (25000-5000)/4 = 5000`; scores `5000, 10000, 15000, 20000, 25000`; levels `2,4,6,8,10`; all names `"alex"`. After sort: scores descending `25000,20000,15000,10000,5000`.
- Space table: `reset_hisc_table(hisc_table_space, "Lola", 3000000, 600000)` → `d = (3000000-600000)/4 = 600000`; scores `600000,1200000,1800000,2400000,3000000`; all names `"Lola"`. After sort: descending.

#### 1.8 Checksum (`generate_checksum`)
Anti-tamper hash used in the on-disk format:
```
i = entry->score * 37            // unsigned int * 37, wraps mod 2^32
for each char c in entry->name (until NUL):
   i = 131 * i + c               // c is signed char promoted to int
return i                         // returned as int
```
Note: `level` is NOT included in the checksum, and arithmetic overflows are intentional (mod 2^32). The name loop stops at the first NUL.

#### 1.9 On-disk format — file `alex4.hi`
Written/read via Allegro `PACKFILE` (LZSS-compressed by default — opened with mode `"rp"`/`"wp"`, the `p` = packed). The logical (uncompressed) stream is:

For each table (TWO tables written back-to-back: `hisc_table` then `hisc_table_space`), for each of 5 entries in array order:
1. `sizeof(Thisc)` bytes = the raw struct (name[10] + padding + score(4) + level(4)).
2. 4 bytes = `int checksum` (native little-endian on x86).

So total logical layout: `(struct + 4-byte checksum) × 5 entries × 2 tables`. `load_hisc_table` reads one table (5×(struct+checksum)); `main.c` calls it twice. If any checksum mismatches, `load_hisc_table` returns 0 (`ok = 0`) but **the data is still kept/used** — the return value is ignored by `main.c`. Save order in `cleanup`: `save_hisc_table(hisc_table)` then `save_hisc_table(hisc_table_space)`.

**Browser/port note:** Do NOT attempt to read the legacy packed `.hi` file. Replace persistence with `localStorage` (e.g. key `alex4.hi`) storing both tables as JSON. The checksum is pure anti-cheat and can be dropped, or reimplemented in JS if you want to preserve "tampered" detection (it has no gameplay effect since the result is ignored). All reads/writes are blocking file I/O in C; in the browser they become synchronous `localStorage` calls — fine.

#### 1.10 Rendering
- `draw_hisc_post(post, bmp, fnt, x, y, color, show_level)`:
  - name left-aligned at `(x, y)`.
  - if `show_level`: level printed **right-aligned** at `x+80`, format `"%2d"`.
  - score printed **right-aligned** at `x+140`, format `"%d"`.
- `draw_hisc_table(...)`: draws 5 posts at `y + 11*i` (11px row pitch), same x/color/show_level.

`show_scores(space, table)` in `main.c` draws the table at `(10, 30)`, color `1` (normal) or `4` (space), `show_level = !space`. Header `"High scores"` outlined-centered at `(80,8)`, footer `"Press any key"` at `(80,100)`. Space mode loads background object `"BG1"` from `data/a45.dat` (encrypted datafile, password = `init_string`); otherwise uses `data[INTRO_BG]`. Waits for jump button or any key, plays `sfx[SMPL_MENU]`, fades out.

#### 1.11 Name entry flow (`main.c` `get_player_name` + `get_string`)
Triggered at game over / game complete when `qualify_hisc_table(hisc_table, post)` is true. Post is built as:
```
post.level = level + 1;     // level is 0-based internally
post.score = player.score;
```
`get_player_name`: draws intro bg + transform effect, prints "Congratulations, / You've got / a high score! / Enter your name:", fades in, then calls `get_string(swap_screen, name, 10, font, 50, 80, color 4, &ctrl)`.

`get_string(bmp, string, max_size, f, x, y, colour, pad)` — dual input (keyboard + gamepad on-screen letter picker), runs at fixed tick via `cycle_count`:
- Letter ribbon: `letters = "_abcdefghijklmnopqrstuvwxyz {}"` (index 0 = `_`, then a–z, then space, `{`, `}`). `max_letter = strlen-1`. `{` = backspace, `}` = done/enter.
- `max_size = 10` passed → effective max characters is `max_size - 2 = 8` (guard `i < max_size - 2`), leaving room for NUL.
- Keyboard: BACKSPACE decrements `i` (clamped ≥0); ENTER terminates (writes NUL, returns 0); any printable char (`isprint(c & 0xff)`) is stored, `i++`, resets `current_letter` to 0.
- Gamepad: up/right = next letter, down/left = previous letter (with `print_delay = 8` repeat throttle). jump/fire commits current letter (`print_delay = 50`); `{` backspaces, `}` finishes, else appends.
- After name entered: `enter_hisc_table(hisc_table, post)` then `sort_hisc_table(hisc_table)`. Then `status = GS_SCORES` to show the table.

**Browser note:** `get_string` blocks in a `while(1)` loop spinning on `cycle_count`/`keypressed`. In TS this must be an async/state-machine input mode (no busy-wait). The on-screen letter picker is the gamepad path; keyboard typing is the direct path. Reproduce the 8-char cap and the `_`-default first letter.

---

### 2. Options (`options.c` / `options.h`)

#### 2.1 Constants
- `MAX_LEVELS = 64` — size of the per-level cherry/star tracking arrays.

#### 2.2 Struct `Toptions`
```c
typedef struct {
   int max_levels;          // highest level unlocked (progress); 0 = only level 1
   int cherries[MAX_LEVELS];// per-level cherry-collected flags/counts
   int stars[MAX_LEVELS];   // per-level star-collected flags/counts
   int use_vsync;           // vsync enabled (mirror of [graphics]vsync ini key)
   int one_hundred;         // player achieved 100% completion (unlocks space scores + bonus)
} Toptions;
```
`sizeof(Toptions)` (32-bit ints) = `4 + 64*4 + 64*4 + 4 + 4 = 524 bytes`. This is the exact size written to/read from disk.

This is the **save/progress file**, NOT a settings menu. There is **no in-game options menu** in this codebase — there is no UI to change sound/music volume, fullscreen, controls, etc. All such settings live exclusively in `alex4.ini` (see 2.5) and are read at startup with `get_config_*`. The "options" struct only persists gameplay progress + the derived vsync flag.

#### 2.3 Functions
- `save_options(o, fp)` → `pack_fwrite(o, sizeof(Toptions), fp)` — writes the whole 524-byte struct raw.
- `load_options(o, fp)` → `pack_fread(o, sizeof(Toptions), fp)` — reads it raw.
- `reset_options(o)` → `use_vsync = 0; max_levels = 0;` and zeroes all 64 `cherries[]` and 64 `stars[]`. (`one_hundred` is NOT explicitly reset here — it is left whatever it was; after a fresh `malloc`/static init in practice it starts 0. A faithful port should set `one_hundred = 0` on reset too, matching the "fresh save" intent.)

#### 2.4 On-disk format — file `alex4.sav`
Single raw `Toptions` struct (524 bytes) in an Allegro `PACKFILE` (packed mode). Loaded in `init_game`: `pack_fopen("alex4.sav", "rp")`; on success `load_options`, else `reset_options`. Saved in `cleanup` (only if `init_ok`): `pack_fopen("alex4.sav", "wp")` then `save_options`. Also saved mid-game (line ~2880) when a new highest level is reached.

**Where the fields are used (cross-module, from `main.c`):**
- `options.use_vsync` — set at init from `get_config_int("graphics","vsync",0)` (overwrites whatever was loaded). Used in render: `if (options.use_vsync) vsync();`.
- `options.max_levels` — level-select upper bound: `draw_select_starting_level(..., 1, options.max_levels + 1)`; right arrow limited to `< options.max_levels + 1`. Updated when `level > options.max_levels` after completing a level (`options.max_levels = level`), then `save_options` is called immediately.
- `options.one_hundred` — set to 1 when the player aces the game (`if (ace) options.one_hundred = 1`). Gates: the space high-score table display, an F1 bonus in level select (`scancode == KEY_F1 && options.one_hundred`), and `if (options.one_hundred) { ... }` bonus content.
- `cherries[]` / `stars[]` — per-level collectible tracking (indexed by level id, 0..63). Used elsewhere (not in these files) to award the 100% / space bonus.

**Browser note:** Replace with `localStorage` key `alex4.sav` holding JSON `{ maxLevels, cherries:[64], stars:[64], useVsync, oneHundred }`. `vsync` and `fullscreen` are meaningless in Canvas/WebAudio — drop `use_vsync` (or no-op it). The 524-byte raw layout only matters if importing a legacy save; don't bother for a from-scratch port.

#### 2.5 `alex4.ini` (Allegro config file) — the real "options"
Set via `set_config_file("alex4.ini")`. All settings are read with defaults via `get_config_int`/`get_config_string`. These are the actual configurable options (there is no menu; the user edits the INI). Keys observed:

| Section | Key | Default | Meaning |
|---|---|---|---|
| `graphics` | `fullscreen` | 0 | fullscreen vs windowed |
| `graphics` | `f_width` | 640 | fullscreen width |
| `graphics` | `f_height` | 480 | fullscreen height |
| `graphics` | `w_width` | 640 | windowed width |
| `graphics` | `w_height` | 480 | windowed height |
| `graphics` | `vsync` | 0 | vsync (→ `options.use_vsync`) |
| `sound` | `sample_volume` | 100 | SFX volume 0–100 (% scaled per-play) |
| `sound` | `music_volume` | 255 | music volume 0–255 (→ `/255.0` gain) |
| `sound` | `sound_device` | 0 | Allegro sound driver selector |
| `sound` | `use_sound_datafile` | 1 | load `sfx_44.dat`/`sfx_22.dat` vs loose files |
| `sound` | `sfx_path` | `"sfx"` | path for loose SFX |
| `dumb` | `buffer_size` | 4096 | DUMB mixer buffer |
| `dumb` | `sound_freq` | 44100 | mixer sample rate |
| `dumb` | `dumb_resampling_quality` | 4 | DUMB resampler quality |
| `dumb` | `dumb_it_max_to_mix` | 128 | DUMB max channels |

Volume math (for parity in WebAudio):
- SFX play volume: `v = sample_volume * vol / 100.0` (then passed as Allegro volume 0–255-ish; per-voice scaling). Default play volume `get_config_int("sound","sample_volume",100)` directly as the 0–255 Allegro arg when `vol` not scaled.
- Music gain: `music_volume / 255.0` (0.0–1.0).

**Browser note:** Map `alex4.ini` → a settings object in `localStorage`. Keep `sample_volume` (0–100) and `music_volume` (0–255) for faithful mixing gains; `fullscreen`/resolution/vsync/`sound_device`/`dumb.*` are platform-specific and mostly irrelevant (canvas scales itself; WebAudio sample rate is fixed by `AudioContext`). You may expose volume sliders as the browser "options menu" the original lacked.

---

### 3. Level Editor (`edit.c` / `edit.h`)

A built-in tile/map editor, only reachable when **not** `playing_original_game` (i.e., when launched with a custom map path as `argv[1]`) and toggled with **F1** during play (`main.c` line ~2330: sets `editing = 1`, stops music, `set_edit_mode(EDIT_MODE_DRAW)`). Also entered via the "create empty map" menu path (`create_map(50, 7)`, `set_edit_path_and_file("new.map")`). It operates on the live `Tmap *map`. Mouse coords are derived in `main.c` as `mx = mouse_x/(SCREEN_W/160)`, `my = mouse_y/(SCREEN_H/120)` and passed in; `mb = mouse_b`.

#### 3.1 Module state (globals in `edit.c`)
- `int edit_tile = 0;` — currently selected tile id (0 = empty/none; 1..96 are placeable tiles; see palette below).
- `char edit_path_and_file[1024];` — current map filename/path.
- `DATAFILE *data;` — reference to the main datafile (set by linking to the global `data`; used for tile sprites `TILE000+...` and `THE_FONT`).
- `int edit_mode;` — one of the three modes.

#### 3.2 Modes (`edit.h`)
- `EDIT_MODE_DRAW = 1` — paint tiles, place items/types/enemies, set start pos, resize, save/load.
- `EDIT_MODE_SELECT = 2` — tile-palette picker.
- `EDIT_MODE_STATS = 3` — map properties (win conditions, boss flag, name).

`set_edit_mode(mode)`, `set_edit_path_and_file(str)` (strcpy + log), `get_edit_path_and_file()` (returns pointer).

#### 3.3 Tile palette geometry
Tiles come from datafile objects `TILE000 + index`. Drawn tile for the cursor is `data[TILE000 + edit_tile - 1]` (so `edit_tile` is 1-based into the tile set; 0 = no tile). Palette grid is **12 columns × 8 rows = 96 tiles**.

`edit_tile` cycle range: `x` advances, wraps `>96 → 0`; `z` retreats, wraps `<0 → 96`. So valid placeable values are 0..96 (0 = erase).

#### 3.4 `draw_edit_mode(bmp, map, mx, my)`
**DRAW mode:**
- `tx = (mx + map->offset_x) >> 4`, `ty = my >> 4` (16px tiles).
- If `tx < width && ty < height`: draw the selected tile sprite at `(tx<<4 - offset_x, ty<<4)` (if `edit_tile`); draw a 16×16 rect cursor outline in `gui_bg_color`.
- HUD text (font `data[THE_FONT]`, color 0): `"TILE: tx,ty"` at (1,1); `"SIZE: width,height"` at (1,11).
- Start-pos marker: `x = (ABS(start_x)<<4) - offset_x`, `y = (start_y<<4) - offset_y`; a 5×5 rect at `(x+5,y+5)` and a horizontal line of length 6 in the facing direction `SGN(start_x)` (negative start_x = facing left).
- Status bar: `rectfill(0,110,159,119, color 1)`; `"EDITING: <basename>"` at (1,111) color 4, basename via `get_filename`.

**SELECT mode (palette):**
- Scroll offsets follow mouse: `ox = (32.0*mx)/160.0`, `oy = (8.0*my)/120.0`. Selected cell: `tx = (mx+ox)/16`, `ty = (my+oy)/16`.
- Clears to `gui_bg_color`; draws 8 rows × 12 cols of `data[TILE000 + x + y*12]` at `(x*16-ox, y*16-oy)`.
- If cell in range (0..11, 0..7) draws a blinking selector rect: color toggles `gui_bg_color`/`gui_fg_color` on `(logic_count & 4)`.

**STATS mode (properties):**
- Clears to color 3. Title `"<basename> (props)"`; separator line at y=10. Then property lines (color 1) at y stepping +10 from 26:
  - `"Win by:"`
  - `"  1) reach exit (X/ )"` — bit `MAP_WIN_EXIT (1)`
  - `"  2) kill boss  (X/ )"` — bit `MAP_WIN_KILL_GUARDIAN (2)`
  - `"  3) kill all   (X/ )"` — bit `MAP_WIN_KILL_ALL (4)`
  - `"4) Boss level:  (X/ )"` — `map->boss_level`
  - `"5) Name: <name>"`
  - `"F1: back to editor"` at y=110.

Mouse crosshair (two 9px lines centered at `(mx,my)`, `gui_fg_color`) drawn in DRAW and SELECT modes (not STATS).

#### 3.5 `update_edit_mode(map, bmp, mx, my, mb)`
**DRAW mode:** `tx = (mx+offset_x)>>4`, `ty = my>>4`, `pos = tx + ty*width`.
- `mb == 1` (left): `set_tile(map,tx,ty,edit_tile)`; on success, set collision mask: `dat[pos].mask = 1` if `edit_tile` in `1..48`, else `0`. (So tiles 1–48 are solid; 49–96 are decorative/non-colliding.)
- `mb == 2` (right): pick tile under cursor → `edit_tile = get_tile(map,tx,ty)`.
- Keyboard (`readkey() & 0xff`):
  - `x` next tile (wrap >96→0), `z` prev (wrap <0→96).
  - `S` (shift-s): **save** — `file_select_ex("select map to save", buf, "MAP", ...)`; if file exists, `alert(...)` overwrite YES/NO; on confirm `save_map(map, buf)`, `msg_box("map saved")`, update `edit_path_and_file`. Blocking GUI dialogs.
  - `L`: **load** — `file_select_ex(...)`; `load_map(buf)`; on success destroy old map, swap in new, `set_map`, set `map->data = data`, compute initial `offset_x = clamp((ABS(start_x)<<4)-80, 0, (width<<4)-160)`, update path.
  - Item placement (toggle on/off, only if `ty < 7`): `1`=`MAP_1UP(4)`, `2`=`MAP_STAR(7)`, `3`=`MAP_CHERRY(8)`, `4`=`MAP_EGG(1)`, `5`=`MAP_HEART(9)`, `6`=`MAP_LOLA(10)` → written to `dat[pos].item`.
  - Type placement (toggle, `ty<7`): `q`=`MAP_DEAD(2)`, `w`=`MAP_EXIT(3)`, `e`=`MAP_SPIN(5)`, `r`=`MAP_BRK(6)`, `t`=`MAP_WATER(201)`, `y`=`MAP_SURFACE(202)` → `dat[pos].type`.
  - Enemy placement (toggle, `ty<7`): `Q`=`MAP_ENEMY1(101)`, `W`=`102`, `E`=`103`, `R`=`104`, `T`=`105`, `Y`=`106`, `U`=`MAP_GUARD1(151)`, `I`=`MAP_GUARD2(152)` → `dat[pos].type`.
  - Start pos (`ty<7`): `a` = `start_x=tx, start_y=ty` (face right); `A` = `start_x=-tx, start_y=ty` (negative = face left).
  - `p` → enter SELECT mode.
  - Arrows: LEFT/RIGHT scroll map `offset_x` by ±4, clamped `[0, (width<<4)-160]`.
  - Resize: `INSERT+RIGHT` → `change_map_size(+1,0,SM_RIGHT)`; `DEL+RIGHT` (width>10) → `-1,SM_RIGHT`; `INSERT+LEFT` → grow left (`SM_LEFT`) and bump `start_x` outward by 1; `DEL+LEFT` (width>10) → shrink left and pull `start_x` in by 1.
  - `F1` → STATS mode (clears keybuf, waits for F1 release).

  *Bug note preserved for fidelity:* the `ty < 7` guard on all item/type/enemy/start commands exists because clicks can land outside the 7-row-tall playfield; the placement keys only affect rows 0–6.

**SELECT mode:** same `ox/oy/tx/ty` math as draw. On any mouse button: `edit_tile = tx + ty*12 + 1`, return to DRAW mode, wait for mouse release, clear keybuf.

**STATS mode:** `readkey()&0xff`: `1` toggles `MAP_WIN_EXIT`, `2` toggles `MAP_WIN_KILL_GUARDIAN`, `3` toggles `MAP_WIN_KILL_ALL` (XOR into `win_conditions`); `4` toggles `boss_level`; `5` → `get_string(bmp, map->name, 32, font, 8, 90, gui_fg_color, NULL)` to edit the 32-char map name (keyboard only, pad=NULL). `F1` → back to DRAW (wait for release).

#### 3.6 Map file format it saves (`save_map`/`load_map`, declared in `map.h`)
The editor delegates persistence to `map.c` (`save_map(map, "*.MAP")`). The map structs (relevant to the editor) are:
- `Tmappos { unsigned char tile, mask, type, item; }` — 4 bytes/cell.
- `Tmap` header: `char name[32]; char dummy[27]; char map_data_needs_to_be_destroyed; char win_conditions_fullfilled; char num_enemies; char boss_level; char win_conditions; int width, height; Tmappos *dat; int offset_x, offset_y; DATAFILE *data; int start_x, start_y;`

Files use extension `.MAP` and are chosen via Allegro `file_select_ex`. The exact byte serialization is in `map.c` (out of scope for this subsystem — see the map spec); the editor only calls `save_map`/`load_map`. For the TS port, custom maps would be loaded from URLs/uploads or bundled JSON.

#### 3.7 Cross-module dependencies
- `map.h`: all `MAP_*` item/type/enemy/win/SM constants, `Tmap`/`Tmappos`, `set_tile`/`get_tile`/`save_map`/`load_map`/`create_map`/`destroy_map`/`change_map_size`.
- `main.h`/`main.c`: `gui_bg_color`, `gui_fg_color`, `logic_count`, `data[]` (`TILE000`, `THE_FONT`), `msg_box`, `log2file`, `get_string`, `set_map`. Datafile object indices used: `TILE000` (tile-set base, 96 tiles), `THE_FONT`.
- Allegro: `file_select_ex`, `alert`, `exists`, `get_filename`, `readkey`/`key[]`/`keypressed`/`clear_keybuf`, `mouse_b`, drawing primitives.

---

### 4. Editor porting recommendation

**Recommendation: do NOT port the level editor in the initial faithful rewrite — treat it as optional / out of scope.** Rationale:

1. **It is not part of the shipped game experience.** It is only reachable when launching with a custom map path (`!playing_original_game`) and toggling F1, or via a "new map" path. Normal players never touch it. Porting it has zero impact on faithful single-player parity.
2. **Heavy platform coupling.** It relies on blocking Allegro desktop GUI dialogs (`file_select_ex`, `alert`, `msg_box`), local filesystem read/write of `.MAP` files, and a hardware mouse. None of these map cleanly to a browser; each would need a bespoke replacement (file picker → upload/download, alerts → custom modals), which is substantial work for a tool few will use.
3. **It mutates the live map and depends on `save_map`/`load_map` byte format.** Reproducing that format is only worthwhile if you also want users to author/share maps in the browser — a separate feature, not core parity.

**If/when you do add it later:** implement it as a standalone browser tool (separate route/component) on top of the same `Tmap` data model, using:
- localStorage / IndexedDB or JSON export-download for "save", a file `<input>` for "load" (replacing `file_select_ex`).
- HTML modals for `alert`/`msg_box`.
- Canvas mouse events for paint/pick; replicate the keybindings table in §3.5 verbatim, the 12×8/96-tile palette, the 16px grid, the `ty<7` placement guard, the solid-mask rule (`mask=1` for tiles 1–48), and the three modes/state machine.

Everything else in this spec (high scores + options/progress persistence) **must** be ported, since both feed the core loop (qualification on game over, name entry, score display, level unlocking via `max_levels`, 100%/space bonus via `one_hundred`). Replace both `alex4.hi` and `alex4.sav` packfiles with `localStorage` JSON; keep the exact qualification, sort, enter, and seed logic and the 8-char name cap.

---

# survey:data-assets

I now have a complete, verified picture of the asset catalog and all cross-references. Tiles are referenced as `TILE000 + index`, the player uses HERO frames, the SPIN bonus tile uses `SPIN1 + n`, the music is a single multi-song module, and the password is `no_ripping_please`. I have everything needed for the spec.

## Asset Inventory (Datafile Object Catalog)

This subsystem documents every Allegro datafile object across the four shipped `.dat` files, grouped by category, with the exact object index, datafile, Allegro object type, and how each is referenced by the rest of the engine. A TS engineer can use this as the authoritative asset enum for the extractor and the runtime asset table.

### 0. Datafile format, packing, and password (browser-critical)

- **All four `.dat` files are Allegro PACKED datafiles.** First 4 bytes of every file are `6B 7D 75 6B`. This is the encrypted/packed Allegro datafile magic. (Allegro's plain magics are `F_PACK_MAGIC = 0x736C6821` "slh!" and `F_NOPACK_MAGIC = 0x736C682E" "slh.". The on-disk magic here is XOR-obfuscated because a packfile password is set before loading.) Object names are NOT stored in plaintext; `strings` on the `.dat` files yields only LZSS-compressed gibberish. The header files (`data.h`, `a45.h`) are the only source of object names/indices.
- **File sizes (bytes):** `data.dat` = 53896, `a45.dat` = 20652, `maps.dat` = 8443, `sfx_22.dat` = 502103. (There is also a higher-quality `sfx_44.dat` preferred at runtime if present — not shipped here.)
- **Packfile password (MANDATORY to decompress).** Before each `load_datafile*` call, the engine sets `packfile_password(init_string)` and clears it afterward with `packfile_password(NULL)`. The password is derived at startup:
  - Source obfuscated literal: `char init_string[] = "[YhJPJKUSY\`0-'\"7 ";` (17 chars).
  - At init, `garble_string(init_string, 53)` is applied once. `garble_string(str, key)` does, for each index `i`: `str[i] ^= (key + i)` (key increments per character, key starts at 53).
  - **Decrypted password = `no_ripping_please`** (bytes: 110 111 95 114 105 112 112 105 110 103 95 112 108 101 97 115 101). This exact string must be passed to the Allegro depacker (or reimplemented LZSS+password) to extract every object from all four datafiles. `maps.dat` is loaded with the same password (`load_datafile_callback("data/maps.dat", ...)` between `packfile_password(init_string)` / `packfile_password(NULL)`), as is `sfx_22.dat`/`sfx_44.dat`.
- **Allegro datafile object structure (per object):** a header `{ type (4-byte big-endian char code), size (long), data pointer, properties }`. Object array is terminated by a `DAT_END` sentinel. Relevant type codes: `PAL` = palette (256×RGB), `BMP` = bitmap, `FONT` = Allegro font, `MOD`/`DUH` = music module (loaded by DUMB), `SAMP`/`SAMPLE` = audio sample, `DATA` = raw binary blob, `SCR` = custom (script text) blob. Allegro 8-bit palette RGB components are 0–63 (6-bit), not 0–255.
- **Browser notes:** All four files are loaded synchronously (`load_datafile` blocks). For the TS port, decompress offline in the extractor (apply the `no_ripping_please` password + Allegro LZSS), and convert: PAL → 256-entry RGBA palette (scale 6-bit→8-bit via `c*255/63` or `(c<<2)|(c>>4)`), BMP → indexed PNG or raw paletted buffer, FONT → glyph atlas, MOD → keep raw module bytes for a JS tracker/DUMB-equivalent, SAMPLE → PCM/WAV.

---

### 1. `data.dat` — main game datafile (207 objects, indices 0–206)

Loaded once at startup: `data = load_datafile("data/data.dat")`. Header: `data/data.h`. Global accessed everywhere as `data[INDEX].dat`.

#### 1.1 Palette (the only PAL object)
| Index | Name | Type | Role |
|---|---|---|---|
| **0** | `AAAPAL` | PAL | **THE master 256-color palette.** Passed directly to `set_palette(data[0].dat)` (main.c:762, 2511) and cast to `(RGB *)data[0].dat[i]` for all fades. This is the single palette for the entire game (the framebuffer is 8-bit paletted 160×120). |

Runtime palette mutations the extractor/engine must replicate after loading:
- `data[0]` index **0** forced to RGB(0,0,0) (main.c:758–760) — color 0 is transparent/black.
- `data[0]` index **255** forced to RGB(0,0,0) (main.c:605–607).
- `data[0]` index **254** forced to RGB(63,63,63) (main.c:608–610) — pure white, used for outlines/HUD.
- `org_pal[0..255]` is a saved copy of `data[0]` (main.c:817–819) used for fades; indices 1–4 of `org_pal` are the base text ramp manipulated by the scroller color cycling (set_color sequences in main.c:333–398).

#### 1.2 Font (the only FONT object)
| Index | Name | Type | Role |
|---|---|---|---|
| **104** | `THE_FONT` | FONT | The single in-game proportional font. Used by `textout`/`textprintf`/`text_length` everywhere (`data[THE_FONT].dat`), the scroller (`init_scroller(... data[THE_FONT].dat ...)`), the script renderer (script.c:58,92), HUD, hi-score table, and editor. This is the engine-wide UI font for the platformer mode. |

#### 1.3 Music module (the only MOD object)
| Index | Name | Type | Role |
|---|---|---|---|
| **79** | `MSC_GAME` | MOD | **The single music module for the whole platformer.** Loaded as `duh = (DUH *)data[MSC_GAME].dat` (main.c:868) and played via DUMB. NOT multiple songs — it is one tracker module; different "songs" are different start orders. `start_music(startorder)` calls `dumb_it_start_at_order(duh, 2 /*stereo*/, startorder)`. Order constants (these are pattern-order positions into MSC_GAME, NOT object indices): `MOD_INTRO_SONG=0x00`, `MOD_MENU_SONG=0x08`, `MOD_BOSS_SONG=0x0c`, `MOD_OUTRO_SONG=0x11`, `MOD_PLAYER_DIES=0x1a`, `MOD_LEVEL_DONE=0x1b`, `MOD_GAME_OVER=0x1c`, `MOD_LEVEL_SONG=0x1d`. Music volume = `config["sound"]["music_volume"]/255.0` (default 255). DUMB buffer_size default 4096, sound_freq default 44100. Must be polled (`al_poll_duh(dp)`) every frame. |

#### 1.4 Script / data blobs (non-bitmap DATA/SCR)
| Index | Name | Type | Role |
|---|---|---|---|
| **84** | `SCR_INTRO` | SCR | Intro cutscene script text. `run_script((char *)data[SCR_INTRO].dat, data)` (main.c:3008). |
| **85** | `SCR_OUTRO` | SCR | Outro cutscene script text. `run_script((char *)data[SCR_OUTRO].dat, data)` (main.c:2897). |
| **86** | `SCRIPTMAP0` | DATA | Embedded cutscene map 0. `load_map_from_memory(data[SCRIPTMAP0 + atoi(fname)].dat)` (main.c:1689). |
| **87** | `SCRIPTMAP1` | DATA | Embedded cutscene map 1 (`SCRIPTMAP0 + 1`). Same loader. |

#### 1.5 Bitmaps — Player (Alex) sprites
| Index | Name | Role |
|---|---|---|
| 1 | `ALEX` | Full Alex sprite (title/intro/script "alex" actor; drawn h-flipped at 60,40). |
| 65 | `HERO000` | Player walk/anim frame 0. `actor[0].frames[0]=HERO000`. |
| 66 | `HERO001` | Player anim frame 1. `frames[1]`. |
| 67 | `HERO002` | Player anim frame 2. `frames[2]`. |
| 68 | `HERO003` | Player anim frame 3. `frames[3]`. |
| 69 | `HERO_BALL` | Rolling/ball form (rotated via `rotate_sprite`, player.c:43–45). |
| 70 | `HERO_EAT` | Eating pose (player.c:69,72). |
| 71 | `HERO_FULL` | Head when status `AC_FULL` (mouth full, player.c:48). |
| 72 | `HERO_JUMP` | Jump body (player.c:37,53). |
| 73 | `HERO_NORM` | Normal head/idle (player.c:36,50; lives icon main.c:499; `frames[4]=HERO_NORM`). |
| 74 | `HERO_SPIT` | Spitting head when status `AC_SPIT` (player.c:49). |

Player is drawn as composited head+body (head = HERO_NORM/FULL/SPIT, body = HERO_JUMP/walk frame). `frames[0..4]` array = {65,66,67,68,73}.

#### 1.6 Bitmaps — Enemies, bosses, hazards
| Index | Name | Group/Role |
|---|---|---|
| 30–34 | `ENEMY1_01`…`ENEMY1_05` | Enemy type 1, 5 anim frames (contiguous). |
| 35–39 | `ENEMY2_01`…`ENEMY2_05` | Enemy type 2, 5 frames. |
| 40 | `ENEMY3` | Enemy type 3 (single frame). |
| 41 | `ENEMY4` | Enemy type 4 (single frame). |
| 42–43 | `ENEMY5_01`,`ENEMY5_02` | Enemy type 5, 2 frames. |
| 44 | `ENEMY6` | Enemy type 6 (single frame). |
| 48–55 | `GUARD1_1`…`GUARD1_8` | Boss/guardian 1, 8 frames. |
| 56–62 | `GUARD2_1a`,`GUARD2_1b`,`GUARD2_2`…`GUARD2_6` | Boss/guardian 2, 7 frames (note 1a/1b variant pair). |
| 23–26 | `CHOPPER1`…`CHOPPER4` | Chopper/helicopter hazard, 4 frames (script.c:165–168 maps to o->bmp[0..3]). |
| 27 | `DRUMCAN` | Drum/barrel hazard. |
| 16 | `BULLET_1` | Bullet/projectile frame 1. |
| 17 | `BULLET_2` | Bullet/projectile frame 2. |
| 99–102 | `SPIN1`…`SPIN4` | Spinning bonus/turn tile, animated `SPIN1 + ((|game_count|>>2)%4)` (map.c:253). |

#### 1.7 Bitmaps — Tiles (the level tileset)
| Indices | Names | Role |
|---|---|---|
| **105–200** | `TILE000`…`TILE095` | **96-tile tileset (16×16).** Referenced as `data[TILE000 + tileId - 1]` for map tiles (map.c:225: `sm->dat[pos].tile + TILE000 - 1`; edit.c:67,96). Tile value 0 = empty; tile value N>0 → object index `104 + N`. Editor palette is laid out 12 columns wide (`TILE000 + x + y*12`, edit.c:96). |

#### 1.8 Bitmaps — Collectibles, HUD, items
| Index | Name | Role |
|---|---|---|
| 22 | `CHERRY` | Cherry collectible. |
| 28 | `EGG` | Egg item/collectible. |
| 29 | `EGG2` | Egg variant. |
| 63 | `HEART` | Heart pickup (drawn in map.c:240 for heart tiles). |
| 64 | `HEART2` | Heart HUD/life icon (main.c:503, lives display). |
| 80 | `ONEUP` | 1-up pickup (map.c:234). |
| 103 | `STAR` | Star pickup/bonus (map.c:237; intro main.c:1408). |
| 4 | `ALL100` | "100"/score popup particle (set_particle ... ALL100, main.c:1901,1917; intro 1409,1414). |
| 90 | `SHIP100` | Ship "100" bonus sprite (intro flash, main.c:1404). |
| 83 | `POINTER` | Menu cursor/pointer (main.c:2488, wobbles via fcos). |

#### 1.9 Bitmaps — Backgrounds, parallax, logos, full-screen overlays
| Index | Name | Role |
|---|---|---|
| 2 | `ALEX_BG` | Title/menu background (blit 160×112; main.c:1391,2462). |
| 3 | `ALEX_LOGO` | Game logo (centered on menu, main.c:2465–2467). |
| 5 | `BG0` | Parallax background layer 0 (scrolls at x0; tiled ×2, full 160×120, main.c:524–525). |
| 6 | `BG1` | Parallax layer 1 (bottom-aligned, scrolls at x1, main.c:526–527). NOTE: name collides with a45.dat `BG1` but different file/object. |
| 7 | `BG2` | Parallax layer 2 (bottom-aligned, scrolls at x2, main.c:528–529). |
| 75 | `INTRO_BG` | Generic intro/menu/hi-score backdrop (blit 160×120; main.c:1159,1356,2615,2949; script.c:292). |
| 45 | `FLD_HEAD` | "FunnyLand/Free Lunch Design" head image (main.c:1157). |
| 46 | `FLD_LOGO` | Publisher logo shown at boot (`bmp = data[FLD_LOGO].dat`, main.c:767). |
| 47 | `GAME_OVER` | "Game Over" full-screen image (main.c:135 getter, 1115). |
| 76 | `LETSGO` | "Let's go" image (main.c:140 getter, 1067). |
| 77 | `LEVELCOMPLETE` | "Level Complete" image (main.c:1232). |
| 78 | `LOLA` | Lola character sprite (script actor "lola", script.c:175). |

#### 1.10 Bitmaps — Particles & effects
| Index | Name | Role |
|---|---|---|
| 81 | `PARTICLE_BOPP` | "Bopp" hit particle. |
| 82 | `PARTICLE_DUST` | Dust particle. |
| 91–98 | `SMOKE1`…`SMOKE8` | Smoke animation, 8 frames (contiguous). |

#### 1.11 Bitmaps — Cutscene props (script.c actor name → object)
| Index | Name | script name | Role |
|---|---|---|---|
| 18 | `CAGE_BIG` | "cage2" | Big cage (script.c:172). |
| 19 | `CAGE_SML1` | "cage1" | Small cage 1 (script.c:171). |
| 20 | `CAGE_SML2` | "cage3" | Small cage 2 (script.c:173). |
| 21 | `CHAIN` | "chain" | Chain (script.c:174). |
| 8 | `BULB_BL` | — | Speech bubble corner bottom-left (script.c:84). |
| 9 | `BULB_BR` | — | Bubble corner bottom-right (script.c:85). |
| 10 | `BULB_TL` | — | Bubble corner top-left (script.c:83). |
| 11 | `BULB_TR` | — | Bubble corner top-right (script.c:86). |
| 12 | `BULBA_BL` | — | Bubble tail bottom-left (down+left, script.c:88). |
| 13 | `BULBA_BR` | — | Bubble tail bottom-right (down+right). |
| 14 | `BULBA_TL` | — | Bubble tail top-left (up+left). |
| 15 | `BULBA_TR` | — | Bubble tail top-right (up+right). |

#### 1.12 Bitmaps — Space/UFO scene (used in platformer outro/scenes)
| Index | Name | Role |
|---|---|---|
| 88 | `SHIP0` | Spaceship frame 0. |
| 89 | `SHIP1` | Spaceship frame 1. |
| 201 | `UFO0` | UFO frame 0. |
| 202 | `UFO1` | UFO frame 1. |
| 203 | `UFO_BIG` | Large UFO. |
| 204 | `UFOBEAM` | UFO tractor beam. |
| 205 | `WATER` | Water body tile/overlay. |
| 206 | `WATER_SURFACE` | Water surface line. |

(Indices 1–206 fully enumerated above; every index 0–206 is accounted for.)

---

### 2. `a45.dat` — shooter mini-game datafile (35 objects, indices 0–34)

Loaded by the shooter sub-game: `s_data = load_datafile("data/a45.dat")` (shooter.c:1375). Header: `data/a45.h`. Also one object (`BG1`) is loaded standalone from main.c for the space hi-score screen via `load_datafile_object("data/a45.dat", "BG1")` (requires the same `no_ripping_please` password). Referenced as `s_data[INDEX].dat`.

#### 2.1 Font
| Index | Name | Type | Role |
|---|---|---|---|
| **29** | `SPACE_FONT` | FONT | The shooter-mode font. `textprintf_right(bmp, s_data[SPACE_FONT].dat, ...)` for score (shooter.c:382–383), and `get_string(... s_data[SPACE_FONT].dat ...)` for name entry (shooter.c:1107). Distinct from `THE_FONT`. |

#### 2.2 Music module
| Index | Name | Type | Role |
|---|---|---|---|
| **30** | `SPACEMOD` | MOD | Shooter background music module. `s_duh = (DUH *)s_data[SPACEMOD].dat` (shooter.c:1465). Single module, played via DUMB like MSC_GAME. |

#### 2.3 Bitmaps — player ship, enemies, bullets, powerup
| Index | Name | Role |
|---|---|---|
| 0 | `aaa_F1SHIP` | (Sorted-first BMP; ship art variant — note "aaa_" prefix forces it to index 0.) |
| 28 | `SHIP` | Player ship sprite (`s_player.image`; bbox = w−1 × h−10, shooter.c:1407–1408). |
| 11–26 | `ENEMY01`…`ENEMY16` | 16 enemy sprites (contiguous), indexed by spawn type. |
| 2–9 | `BULLET01`…`BULLET08` | 8 bullet/projectile sprites (contiguous). |
| 10 | `BULLET_HIT` | Bullet impact/explosion sprite. |
| 27 | `POWERUP` | Power-up pickup (`o->image = POWERUP`; bbox = w−7 × h−7, shooter.c:603,607–608). |

#### 2.4 Bitmaps — background & HUD/status bar
| Index | Name | Role |
|---|---|---|
| 1 | `BG1` | Scrolling space background. Tiled horizontally: `blit(s_data[BG1].dat, bmp, 0,0, -(game_count%160), 0, 160,120)` + second blit at `160-(game_count%160)` (shooter.c:391–392, 1100). Also loaded standalone for the space hi-score backdrop (main.c:1346). |
| 34 | `STATUSBAR` | Bottom HUD bar, blitted at y=109, region 160×11 (shooter.c:365). |
| 31 | `ST_LIFE` | Life icon in HUD, drawn per life at x=3+i*8 (shooter.c:369). |
| 32 | `ST_STAR_OFF` | Power-gauge star, empty state (shooter.c:373). |
| 33 | `ST_STAR_ON` | Power-gauge star, filled state (`i < power_gauge` → ON), at x=36+i*8 (shooter.c:373). |

(All indices 0–34 enumerated; no PAL object in a45.dat — the shooter reuses the global `data[AAAPAL]` palette, clearing to color index 1 for its background fill, e.g. `clear_to_color(swap_screen, 1)`.)

---

### 3. `maps.dat` — level maps datafile (variable object count)

Loaded with a counting callback: `maps = load_datafile_callback("data/maps.dat", count_maps_callback)` (main.c:779) under the `no_ripping_please` password. No header file exists for it; it is an array of `DATA` blobs (one per level map) consumed by `load_map_from_memory(maps[n].dat)`. The map binary format itself is out of scope for this asset-catalog subsystem (covered by the map/level subsystem). For the extractor: depack with the password, then split into N objects (count discovered by the callback at load time). Size 8443 bytes. Each object is type `DATA`.

---

### 4. `sfx_22.dat` / `sfx_44.dat` — sound sample datafiles (25 SAMPLE objects, indices 0–24)

No header file. Loaded with the password: the engine tries `load_datafile("data/sfx_44.dat")` first (44 kHz, not shipped), falling back to `load_datafile("data/sfx_22.dat")` (22 kHz, the shipped file, 502103 bytes). Both have identical object layout (only sample rate differs). All 25 objects are type `SAMPLE`. Indices are hardcoded in main.c:892–916 — **there is a remap between the logical sound enum `SMPL_*` and the datafile index `sfx_data[N]`.**

#### 4.1 Logical sound enum (`SMPL_*`, from `main.h`) — the runtime `sfx[]` slots
`MAX_SOUNDS = 32` (array size). `SMPL_*` values (note index 9 is unused/gap):
```
SMPL_STARTUP   = 0    SMPL_E_DIE     = 10   SMPL_SPIN      = 17
SMPL_POINT     = 1    SMPL_HEART     = 11   SMPL_STAR      = 18
SMPL_JUMP      = 2    SMPL_HURT      = 12   SMPL_CRUSH_LAND= 19
SMPL_MASH      = 3    SMPL_XTRALIFE  = 13   SMPL_PAUSE     = 20
SMPL_EAT       = 4    SMPL_CHERRY    = 14   SMPL_ENGINE    = 21
SMPL_SPIT      = 5    SMPL_MENU      = 15   SMPL_CHOPPER   = 22
SMPL_A_DIE     = 6    SMPL_SHOOT     = 16   SMPL_SHIP      = 23
SMPL_HIT       = 7                          SMPL_TALK      = 24
SMPL_CRUSH     = 8                          SMPL_BEAM      = 25
                      (no SMPL_*=9)
```

#### 4.2 Datafile-index → logical-slot mapping (the extraction order)
This is the **canonical extraction order of `sfx_22.dat`** (object 0 = first sample in the file, etc.). Use this table to name the extracted samples and to build the TS sample table. Left column is the `.dat` object index; right column is the `SMPL_*` slot it is assigned to and the disk-fallback `.wav` filename (filenames reveal intent):

| sfx_data[N] | assigned slot | SMPL_ id | disk fallback .wav | meaning |
|---|---|---|---|---|
| 0 | `sfx[SMPL_CHERRY]` | 14 | cherry.wav | cherry pickup |
| 1 | `sfx[SMPL_CHOPPER]` | 22 | chopper.wav | chopper loop |
| 2 | `sfx[SMPL_CRUSH]` | 8 | crush.wav | crush |
| 3 | `sfx[SMPL_A_DIE]` | 6 | die.wav | Alex dies |
| 4 | `sfx[SMPL_EAT]` | 4 | eat.wav | eat enemy |
| 5 | `sfx[SMPL_BEAM]` | 25 | energy.wav | UFO/energy beam |
| 6 | `sfx[SMPL_ENGINE]` | 21 | engine.wav | engine |
| 7 | `sfx[SMPL_HEART]` | 11 | heart.wav | heart pickup |
| 8 | `sfx[SMPL_HIT]` | 7 | hit.wav | hit |
| 9 | `sfx[SMPL_HURT]` | 12 | hurt.wav | hurt |
| 10 | `sfx[SMPL_CRUSH_LAND]` | 19 | impact.wav | crusher landing |
| 11 | `sfx[SMPL_JUMP]` | 2 | jump.wav | jump |
| 12 | `sfx[SMPL_E_DIE]` | 10 | kill.wav | enemy dies |
| 13 | `sfx[SMPL_MENU]` | 15 | menu.wav | menu move/confirm |
| 14 | `sfx[SMPL_PAUSE]` | 20 | pause.wav | pause |
| 15 | `sfx[SMPL_POINT]` | 1 | point.wav | score point |
| 16 | `sfx[SMPL_SHIP]` | 23 | ship.wav | ship |
| 17 | `sfx[SMPL_SHOOT]` | 16 | shoot.wav | shoot |
| 18 | `sfx[SMPL_SPIT]` | 5 | spit.wav | spit |
| 19 | `sfx[SMPL_STAR]` | 18 | star.wav | star pickup |
| 20 | `sfx[SMPL_STARTUP]` | 0 | startup.wav | boot/startup chime |
| 21 | `sfx[SMPL_MASH]` | 3 | stomp.wav | stomp/mash |
| 22 | `sfx[SMPL_TALK]` | 24 | alex.wav | Alex talk/voice |
| 23 | `sfx[SMPL_SPIN]` | 17 | turn.wav | spin/turn |
| 24 | `sfx[SMPL_XTRALIFE]` | 13 | xtralife.wav | extra life |

So `sfx_22.dat` contains exactly **25 SAMPLE objects (indices 0–24)**. Sample-rate variants: `sfx_22.dat` = 22050 Hz, `sfx_44.dat` = 44100 Hz (preferred but absent here). For the TS port, decode each to PCM and key them by the `SMPL_*` logical id using the mapping above.

#### 4.3 Sample playback parameters (for completeness)
- `play_sound(s)`: `play_sample(s, config["sound"]["sample_volume"] (default 100), pan=128, freq=1000, loop=0)`. Note Allegro `play_sample` freq is a relative pitch multiplier where 1000 = normal playback rate.
- `play_sound_ex(s, vol, freq, loop)`: `play_sample(s, v, 128, freq, loop)` with `v` scaled by config volume.

---

### 5. Cross-module dependency summary (for the asset extractor & TS asset enum)

- **Password `no_ripping_please`** must be applied to depack ALL four datafiles (data.dat, a45.dat, maps.dat, sfx_*.dat). It is derived at runtime from `init_string` via `garble_string(init_string, 53)` (`str[i] ^= 53+i`).
- **Single global palette:** `data[0]` (`AAAPAL`). Used by both platformer and shooter modes. Apply post-load patches to entries 0 (black), 254 (white 63,63,63), 255 (black). 6-bit components.
- **Two fonts:** `data[104]` (`THE_FONT`, platformer/UI), `a45[29]` (`SPACE_FONT`, shooter).
- **Two music modules:** `data[79]` (`MSC_GAME`, multi-song via start-orders) and `a45[30]` (`SPACEMOD`). Both are tracker modules played by DUMB; keep raw bytes.
- **25 samples** in `sfx_22.dat` (indices 0–24) with the remap table in §4.2.
- **Tiles** are `data[105..200]` (`TILE000..TILE095`), addressed as `TILE000 + (tileId-1)`; tileId 0 = empty.
- **maps.dat** holds N level-map DATA blobs (count determined at load by callback) consumed by the map subsystem.
- Name collision to watch: `BG1` exists as both `data[6]` (parallax in platformer) and `a45[1]` (space scroll). They are different bitmaps in different files — the TS asset enum must namespace by datafile.
- No object index in either header is unused/skipped: data.dat is fully populated 0–206 (207 objects), a45.dat 0–34 (35 objects).

---

# survey:asset-format

Everything is fully verified end-to-end. The bitmap dimensions, sample (none in data.dat — they're in sfx_22.dat), the MOD module ("Once I was an egg" — a ProTracker MOD title), palette (256×4), and font all decode correctly. Note BMP objects store a 2-byte `bits` (here 8), then w/h, then raw pixel rows. The `SCR `/`DATA`/`info` are game-custom/binary objects.

I have all the information needed. Here is the spec.

## Allegro 4 Datafile Format & Decode Plan

### 1. Computed packfile password

The C literal `init_string[] = "[YhJPJKUSY`0-'\"7 ";` (17 bytes; note `` ` `` is a literal backtick, `\"` is one double-quote byte, and the final char is a space). Applying `str[i] ^= (53 + i)` (`garble_string(init_string, 53)`):

| i | literal | byte | `^(53+i)` | result | ascii |
|---|---------|------|-----------|--------|-------|
|0|`[`|0x5b|^0x35|0x6e|`n`|
|1|`Y`|0x59|^0x36|0x6f|`o`|
|2|`h`|0x68|^0x37|0x5f|`_`|
|3|`J`|0x4a|^0x38|0x72|`r`|
|4|`P`|0x50|^0x39|0x69|`i`|
|5|`J`|0x4a|^0x3a|0x70|`p`|
|6|`K`|0x4b|^0x3b|0x70|`p`|
|7|`U`|0x55|^0x3c|0x69|`i`|
|8|`S`|0x53|^0x3d|0x6e|`n`|
|9|`Y`|0x59|^0x3e|0x67|`g`|
|10|`` ` ``|0x60|^0x3f|0x5f|`_`|
|11|`0`|0x30|^0x40|0x70|`p`|
|12|`-`|0x2d|^0x41|0x6c|`l`|
|13|`'`|0x27|^0x42|0x65|`e`|
|14|`"`|0x22|^0x43|0x61|`a`|
|15|`7`|0x37|^0x44|0x73|`s`|
|16|`(space)`|0x20|^0x45|0x65|`e`|

**Password bytes (hex):** `6e 6f 5f 72 69 70 70 69 6e 67 5f 70 6c 65 61 73 65`
**Password (ASCII):** `no_ripping_please` (17 bytes, no NUL).

This single password is used (via `packfile_password(init_string)`) for all four datafiles: `data.dat`, `a45.dat`, `maps.dat`, `sfx_22.dat`.

### 2. Packfile magic & encryption scheme (from Allegro 4.4 `src/file.c`)

Constants (`include/allegro/file.h`):
- `F_PACK_MAGIC = 0x736C6821` = ASCII `"slh!"` (LZSS-compressed packfile)
- `F_NOPACK_MAGIC = 0x736C682E` = ASCII `"slh."` (uncompressed, autodetect)
- All multi-byte integers in packfiles/datafiles are **big-endian** (`pack_mgetw`=u16 BE, `pack_mgetl`=32-bit BE).

**Encryption (verified against `data.dat`):** When a password is set, the *entire raw file byte stream* is decrypted with a repeating XOR over the password, starting at file offset 0 and cycling: `plain[i] = raw[i] ^ password[i % 17]`. This applies to every byte including the 4-byte magic. (This is the "new format" path — not `PACKFILE_FLAG_OLD_CRYPT`, so the alternate per-LZSS-token XOR in `lzss_read` does **not** apply.)

**Magic is also obfuscated by `encrypt_id`.** After XOR-decrypting the stream, the first 4 bytes (read BE) are NOT `slh!` — they equal `encrypt_id(F_PACK_MAGIC, new_format=TRUE)`. `encrypt_id(x, new_format)`:
```
mask = 0
for i in 0..len(pw)-1:  mask ^= pw[i] << ((i & 3) * 8)
pos = 0
for i in 0..3:
    mask ^= pw[pos] << (24 - i*8); pos += 1
    if pos>=len(pw) or pw[pos]==0: pos = 0
if new_format: mask ^= 42
return (x ^ mask) & 0xFFFFFFFF
```
For this password, `encrypt_id(F_PACK_MAGIC, TRUE) = 0x05122A19`. **Verified:** XOR-decrypting `data.dat` (raw begins `6b 7d 75 6b…`) yields first 4 bytes `05 12 2a 19` = exactly this value. A decoder does **not** need to reverse `encrypt_id`; it only needs to (a) XOR-decrypt the stream and (b) compare the recovered 4-byte header against the two precomputed sentinels `encrypt_id(F_PACK_MAGIC,TRUE)` and `encrypt_id(F_NOPACK_MAGIC,TRUE)` to know whether the rest is LZSS-packed. For these files it is the PACK sentinel → LZSS-compressed.

### 3. LZSS decompression (from `src/lzss.c`, `lzss_read`)

Parameters: ring buffer `N = 4096`, max match `F = 18`, `THRESHOLD = 2`. Ring buffer initialized to all zeros; write cursor `r` starts at `N - F = 4078`. Algorithm to fully decompress an input byte stream `src` into `out`:
```
r = N - F; flags = 0; text = zeros(N + F - 1)   // bytes
loop:
    flags >>= 1
    if (flags & 0x100) == 0:        // need 8 fresh flag bits
        c = next_byte()             // EOF -> stop
        flags = c | 0xFF00          // high byte counts the 8 uses
    if (flags & 1):                 // literal
        c = next_byte()             // EOF -> stop
        text[r] = c; r = (r+1) & (N-1); out.push(c)
    else:                           // back-reference: 2 bytes
        i = next_byte(); j = next_byte()   // either EOF -> stop
        i |= (j & 0xF0) << 4        // 12-bit ring offset
        len = (j & 0x0F) + THRESHOLD// copy len+1 bytes total
        for k in 0..len:
            c = text[(i + k) & (N-1)]
            text[r] = c; r = (r+1) & (N-1); out.push(c)
```
Flag bit set = literal, clear = match. Offset is 12 bits (absolute index into the ring buffer, masked by N-1), length nibble + THRESHOLD, and the loop copies `len+1` bytes (k = 0..len inclusive).

### 4. Datafile container format (from `src/datafile.c`)

After XOR-decrypt + outer-LZSS-decompress, you get the V2 datafile image (verified: `data.dat` body = 274638 bytes beginning `41 4c 4c 2e`):

- **Magic** `int32 BE` = `DAT_MAGIC = 'ALL.' = 0x414C4C2E`. (`'AL'`... actually `A L L .`.) If it were `0x616C6C2E` (`'all.'` / `V1_DAT_MAGIC`) it's the old format — not used here.
- **Object count** `int32 BE` (verified = 208).
- Then a flat sequence. At each step read a `int32 BE` FOURCC `type`:
  - If `type == DAT_PROPERTY = 'prop' (0x70726F70)`: read `int32 BE prop_type` (a FOURCC, e.g. `NAME`,`DATE`,`ORIG`), `int32 BE size`, then `size` bytes of UTF-8 property data. Properties attach to the **next** object; they do **not** advance the object counter. (`NAME` gives the object's symbolic name used by the game, e.g. `ALEX`, `MSC_GAME`, `THE_FONT`.)
  - Otherwise `type` is an object FOURCC, followed by a **sub-chunk** (see below). This advances the counter.

**Sub-chunk framing** (`pack_fopen_chunk` read side): each object chunk header is two `int32 BE`:
- `orig_size` (uncompressed size, informational) — beware it is the value `_packfile_filesize`; do not rely on it for framing.
- `data_size`: **if `data_size < 0`, the chunk payload is itself LZSS-compressed**; the on-disk compressed payload length is `-data_size` and is preceded by a 4-byte `encrypt_id(F_PACK_MAGIC,TRUE)` sub-header that must be skipped before LZSS-decompressing. If `data_size >= 0`, the next `data_size` bytes are the raw (already-decompressed) object payload. In `data.dat` all objects are stored unpacked (`data_size >= 0`), but the maps/other datafiles may use packed chunks, so implement both branches. The object's logical payload is then parsed by the per-type loader below. After the payload, continue with the next FOURCC.

Note: the parent stream is already a single LZSS stream, so to walk it you can simply fully decompress the whole body once and then index into the resulting buffer with the offsets above (the approach verified here). The nested per-chunk LZSS only matters when `data_size < 0`.

**Object type FOURCCs and per-type payload loaders** (all ints BE):

- **PALETTE `'PAL ' (0x50414C20)`** — has *no* registered loader in Allegro, so it falls through to the generic binary loader: the payload is a raw block of `data_size` bytes. Allegro datafiles store palettes as **256 entries × 4 bytes** = 1024 bytes (verified: object 0, name `AAAPAL`, 1024 bytes). Each entry is `R,G,B,pad`, with R/G/B in the 0–255 range as written by the tool; Allegro's runtime `read_palette` would do `value >> 2` to get 0–63, but since this is loaded as raw DATA, the decoder should read 1024 bytes as 256×(R,G,B,_) and (for VGA-accurate output) divide each channel by 4 to get the 0–63 hardware palette, or keep 0–255 for direct RGB rendering. The game later overrides indices 254/255 (white/black).

- **BITMAP `'BMP ' (0x424D5020)`** (`load_bitmap_object` → `read_bitmap`): payload = `int16 BE bits` (color depth; here always 8), then `uint16 BE w`, `uint16 BE h`, then pixel data. For 8-bit: exactly `w*h` palette-index bytes, row-major, top to bottom, no padding. (Verified: `ALEX` = 16×16, `BG0` = 160×112, etc.) For 15/16-bit each pixel is `pack_igetw` (little-endian u16, 5/6/5); 24-bit = 3 bytes R,G,B per pixel; 32-bit = 4 bytes. If `bits` is negative it indicates RGBA (alpha byte present). This game is 8-bit only.

- **FONT `'FONT' (0x464F4E54)`** (`load_font_object` → `read_font`): payload = `int16 BE height`. If `height>0`: legacy fixed font. If `height<0`: legacy proportional. **If `height==0`: modern font** → `uint16 BE num_ranges`, then for each range `int16 BE mono_flag` (mono if !=0 / legacy 0 means color), `int32 BE begin`, `int32 BE end` (inclusive end = stored end+1), then per glyph. Color range glyphs are stored as bitmaps via `read_bitmap(depth)`; mono glyphs as `uint16 w`, `uint16 h`, then packed 1-bpp rows. (data.dat `THE_FONT`, 1199 bytes.) For an 8-bit game the simplest path is to decode each glyph bitmap and render via palette.

- **SAMPLE `'SAMP' (0x53414D50)`** (`load_sample_object` → `read_sample`): payload = `int16 BE bits` (if negative → stereo, real bits = `-bits`), `uint16 BE freq`, `int32 BE len` (in sample frames). Then PCM: for 8-bit, `len * (stereo?2:1)` **unsigned** bytes; for 16-bit, `len * (stereo?2:1)` samples each read via `pack_igetw` (**little-endian** u16, stored unsigned/offset-binary, i.e. centered at 0x8000). The sfx are in `sfx_22.dat`/`sfx_44.dat`, not `data.dat`.

- **MUSIC MOD `'MOD ' (0x4D4F4420)`** — custom type registered by the game at startup: `dumb_register_packfiles(); dumb_register_dat_mod(DUMB_DAT_MOD);` where `DUMB_DAT_MOD = DAT_ID('M','O','D',' ') = 0x4D4F4420`. The chunk payload is the **raw, unmodified ProTracker `.mod` module file** (verified: object `MSC_GAME`, 41768 bytes, begins with the 20-byte module title `"Once I was an egg"`). A TS decoder should simply write these bytes out as a `.mod` file; play it with any MOD/DUMB-compatible player. (DUMB FOURCCs also include `'IT  '`,`'XM  '`,`'S3M '`,`'DUH '` for other module formats, but Alex 4 uses `MOD `.)

- **RLE_SPRITE `'RLE ' (0x524C4520)`** (`read_rle_sprite`): `int16 BE bits`, `uint16 BE w`, `uint16 BE h`, `int32 BE size`, then `size` bytes of RLE data. 8-bit RLE encoding: a stream of signed bytes — a positive count `c` means `c` literal pixel bytes follow; a negative count means a run of `-c` zero (transparent) pixels; `0` terminates a row. (Not present in data.dat, but implement if other files use it.)

- **COMPILED/XCOMPILED SPRITE `'CMP '`/`'XCMP'`**: starts with `int16 BE bits` then a normal bitmap (`read_bitmap`); the "compiled" part is runtime codegen and is irrelevant — treat as a bitmap.

- **Generic/binary `'DATA' (0x44415441)`, plus any unregistered FOURCC** (e.g. the game's `'SCR '` map/screen objects and `'info'`): loaded by `load_data_object` = raw block of `data_size` bytes. The game parses these itself (e.g. `Tmap` map structures, screen data). Extract as opaque binary and decode per the game's own struct layout.

### 5. Step-by-step decode algorithm (for the TS implementation)

For each `.dat` file:

1. Read the whole file into a `Buffer`/`Uint8Array` `raw`.
2. Set `pw = Uint8Array.from("no_ripping_please")` (17 bytes). Produce `plain[i] = raw[i] ^ pw[i % 17]` for all bytes.
3. Read `header = readUInt32BE(plain, 0)`. Precompute `PACK = encrypt_id(0x736C6821, true)` and `NOPACK = encrypt_id(0x736C682E, true)` using the password (formula in §2). Assert `header === PACK` (it is `0x05122A19` for this password). If it equals `NOPACK`, the remaining bytes are the datafile image uncompressed (skip step 4). Otherwise (PACK) continue.
4. LZSS-decompress `plain.slice(4)` to the full datafile image `body` (algorithm in §3).
5. Assert `readUInt32BE(body,0) === 0x414C4C2E` (`'ALL.'`). Read `count = readInt32BE(body,4)`. Set `off = 8`.
6. Maintain `pendingProps = []`. Loop while objects parsed `< count`:
   a. `type = readUInt32BE(body, off); off += 4`.
   b. If `type === 0x70726F70` (`'prop'`): read `ptype = readUInt32BE(off+0)`, `psize = readUInt32BE(off+4)`, `pdata = body[off+8 .. off+8+psize)`; `off += 8 + psize`; push `{ptype, pdata}` onto `pendingProps` (decode `NAME` as the object's id). Do not increment object count.
   c. Else it's an object: read chunk header `origSize = readInt32BE(off)`, `dataSize = readInt32BE(off+4)`; `off += 8`. If `dataSize < 0`: `comp = body[off .. off + (-dataSize))`; `off += -dataSize`; skip `comp`'s first 4 bytes and LZSS-decompress the rest → `payload`. Else `payload = body[off .. off+dataSize)`; `off += dataSize`. Attach `pendingProps` to this object; clear `pendingProps`; increment object count.
   d. Dispatch on `type` FOURCC to the per-type parser in §4 (`PAL `, `BMP `, `FONT`, `SAMP`, `MOD `, `RLE `, `CMP `/`XCMP`, else raw `DATA`).
7. Emit assets keyed by their `NAME` property (palette → `RGB[256]`; bitmaps → `{w,h,indices}` to be colored with the palette; samples → PCM; `MOD ` → raw module file; map/`SCR ` → raw binary for the game-logic port).

All offsets/sizes above were validated by fully decoding `data.dat`: 208 objects, type histogram `{PAL:1, BMP:200, MOD:1, SCR:2, DATA:2, FONT:1, info:1}`, with correct bitmap dimensions, a 1024-byte palette, a 41768-byte ProTracker MOD titled "Once I was an egg", and a 1199-byte font.

Relevant source files used (fetched from the liballeg/allegro5 `4.4` branch): `/tmp/file.c`, `/tmp/datafile.c`, `/tmp/allegro_src/src/lzss.c`, `/tmp/allegro_src/include/allegro/file.h`, `/tmp/allegro_src/include/allegro/datafile.h`. Game source confirming password/registration: `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/main.c` (lines 119, 200-207, 627, 713-714, 720-721).