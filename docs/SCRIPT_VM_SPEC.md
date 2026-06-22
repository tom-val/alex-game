# Alex 4 — Script VM analysis (M9)

# analyze:script-vm

I have read both files completely. Here is the exhaustive spec.

# Alex 4 — Script/Cutscene VM Specification

Reverse-engineered from `script.c` (652 lines) and `script.h`. This is the complete cutscene interpreter used for intros/outros and story sequences.

---

## 1. Overview & Execution Model

A "script" is a **plain-text blob** stored as a string in a datafile object (passed as `char *script` to `run_script`). It is a list of **lines**, one command per line. The interpreter is a **synchronous, blocking, line-by-line executor** — NOT a per-tick coroutine.

- `run_script` reads the script line by line. Each line is parsed into tokens, dispatched to one command handler, then the next line is read **immediately**.
- **There is no program counter that survives across frames, and there are no gotos/loops/labels in the script language.** Control flow is strictly top-to-bottom.
- **Blocking / timing comes from two commands only:**
  - `run N` — advances the simulation N logic ticks (50 Hz), animating/moving objects and rendering every frame.
  - `wait MSEC` — idles for MSEC milliseconds (rendering nothing new).
- Everything else (`set`, `move`, `speak`, `show_bmp`, `blit`, `fade_*`, `play_sample`, etc.) executes **instantly** within a single iteration of the parse loop and does not consume game time by itself.
- The script ends when it hits `end_script` (`script_done = 1`) or when ESC is pressed during a blocking command (`script_done = -1`).

### Return value (signals "skipped" vs "done")
```c
return (script_done == -1 ? -1 : 0);
```
- **-1** → ESC pressed → cutscene **skipped**.
- **0** → ran to completion (or `end_script`) → **done**.

`script_done` tri-state global:
- `0` (FALSE) = running.
- `1` = ended normally (`end_script`).
- `-1` = ESC pressed (skip).

---

## 2. Data Structures

### `Tscript_object` (script.h, the only struct)
```c
typedef struct {
    char name[16];                    // object identity key (case-insensitive lookup)
    int x, y, vx, vy;                 // position and velocity (px, px/tick)
    BITMAP *bmp[4];                   // up to 4 animation frames
    int frames;                       // frame count (0 => static, no animation)
    int dir;                          // 0=normal, 1=h-flip, 2=rotate; for lines this field is unused
    int line;                         // 1 if this object is a LINE, 0 if a sprite
    struct Tscript_object *line_from; // line: source object (start anchor)
    struct Tscript_object *line_to;   // line: destination object (end anchor)
    struct Tscript_object *next;      // singly linked list
} Tscript_object;
```

**Field reuse for lines** (created via `set_line`): for a line object, `x,y` hold the **source offset** (sx,sy) and `vx,vy` hold the **destination offset** (dx,dy). `line=1`. `bmp[0..3]=NULL`.

**Field meaning for sprites** (created via `set_object`): `x,y`=position, `vx,vy`=velocity (set by `move`, applied each `run` tick), `dir` chooses draw mode, `bmp[]`/`frames` from name lookup.

### Global / static state (script.c)
```c
#define NO_CHANGE -3249587            // sentinel meaning "leave field unchanged"
DATAFILE *data;                       // datafile pointer (set from run_script arg `d`)
BITMAP *buffer;                       // 160x120 persistent background buffer
BITMAP *swap_buffer;                  // 160x120 working/compositing buffer
int script_done = 0;                  // 0 running, 1 ended, -1 esc
Tscript_object *objects = NULL;       // head of object linked list
```
### From script.h
```c
#define MAX_SCRIPT_SOUNDS 16
int active_sounds[MAX_SCRIPT_SOUNDS]; // sound ids currently playing (-1 = empty slot)
```
### Static local in `cmd_run`
```c
static int i = 0;   // persistent across run calls; drives rotation angle (itofix(-8*i))
```
This `i` is **never reset** — it accumulates over the entire program lifetime and feeds the rotate-sprite angle.

### Two framebuffers — the compositing convention
- `buffer` = the **saved background** (the static base layer).
- `swap_buffer` = the **per-frame working canvas**. Each rendered frame: `blit(buffer -> swap_buffer)`, then draw dynamic objects on top, then `blit_to_screen(swap_buffer)`.
- Both are created `create_bitmap(160,120)` at start of `run_script` and destroyed at end.

---

## 3. Parse Loop (`run_script`) — Step by Step

```c
int run_script(char *script, DATAFILE *d)
```
1. `data = d;`
2. `clear_keybuf();`
3. Init sound memory: `active_sounds[i] = -1` for all 16.
4. Create `swap_buffer` and `buffer` (both 160x120).
5. `script_done = FALSE;`
6. **Loop while `!script_done`:**
   - `script = get_line(buf, script);` — copies one line into `buf` (512-byte stack buffer), advances `script` past the terminator.
   - **Skip line** if first char is `#`, `\n`, `\r`, or `-` (comments / blanks / separator lines).
   - Else `token = tokenize(buf);` (from token.c). If non-NULL, dispatch on `token->word` (the first token = command keyword), then `flush_tokens(token)`.
7. After loop: `delete_all_objects();` `destroy_bitmap(buffer);` `destroy_bitmap(swap_buffer);`
8. Stop all remembered sounds: for each `active_sounds[i] != -1`: `stop_sound_id(id); forget_sound(id);`
9. Return `script_done == -1 ? -1 : 0`.

### `get_line(char *dst, char *src)`
Copies chars from `src` to `dst` until `\n`, `\r`, or `\0`. **Note: the terminator char itself is copied into `dst`** (the loop writes `*dst=*src` then checks afterward via the `go` flag pattern), then `*dst='\0'` overwrites the position after. Returns pointer just past the terminator. A standalone `\r\n` will produce an empty/`\r`-prefixed line on the next call (handled by the `\r` skip filter).

### Comment / blank handling
Lines beginning with `#`, `-`, `\n`, or `\r` are ignored. (`#` = comment, `-` = visual separator/divider used in source scripts.)

---

## 4. Complete Command / Opcode Reference

Dispatch is case-insensitive (`stricmp`). The keyword is `token->word`; arguments follow as subsequent tokens. `get_next_word(token)` returns the second token's word. `(Ttoken*)token->next` passes the argument list to handlers that walk it manually.

| Keyword | Handler | Args | Effect |
|---|---|---|---|
| `load_map` | `cmd_loadmap(get_next_word)` | `fname` (string) | `new_game(0); new_level(fname, -2, 0);` — loads a map for use as a backdrop. |
| `draw_map` | `cmd_drawmap()` | none | `draw_frame(swap_buffer, 0);` — renders the loaded map/level frame into swap_buffer. |
| `set` | `cmd_set(token->next)` | varies (see below) | Create/update a sprite object or a line. |
| `move` | `cmd_move(token->next)` | `name vx vy` | Set object velocity (applied per tick in `run`). |
| `delete` | `cmd_del(token->next)` | `name` | Remove object from list (`delete_object`). |
| `run` | `cmd_run(token->next)` | `N` (int) | Advance simulation N logic ticks; animate+move+draw each frame. **Blocking.** |
| `speak` | `cmd_speak(token->next, 1)` | `sx sy dir lines row1..rowN` | Draw speech bulb **with arrow**. |
| `text` | `cmd_speak(token->next, 0)` | same as speak | Draw speech bulb **without arrow**. |
| `save_buffer` | `cmd_savebmp()` | none | `blit(swap_buffer -> buffer)` — commit current frame as new background. |
| `show_bmp` | `cmd_showbmp(get_next_word)` | `name` | Blit a named full-screen image into swap_buffer. |
| `blit` | `cmd_blit()` | none | `blit_to_screen(swap_buffer)` — present current swap_buffer immediately. |
| `fade_in` | `cmd_fadein()` | none | `fade_in_pal(100)` — palette fade in (speed 100). **Blocking on palette fade.** |
| `fade_out` | `cmd_fadeout()` | none | `fade_out_pal(100)` — palette fade out (speed 100). **Blocking.** |
| `wait` | `cmd_wait(atoi(get_next_word))` | `msec` (int) | `esc_rest(msec)` — idle msec ms or until ESC. **Blocking.** |
| `play_sample` | `cmd_play_sample(token->next)` | `id [vol] [freq] [loop]` | Play a sound id; remember it. |
| `stop_sample` | `cmd_stop_sample(token->next)` | `id` | Stop and forget a sound id. |
| `end_script` | `cmd_end()` | none | `script_done = 1;` — end the cutscene. |
| *(any other)* | — | — | `msg_box("unknown: <word>")` — error dialog. |

### 4.1 `set` — `cmd_set(Ttoken *t)`
First token is `name`. **Two forms, chosen by whether name starts with `"line"` (`strncmp(name,"line",4)==0`):**

**(A) Line form** — `set lineNAME src sx sy dst dx dy`:
- `src` = name of source object (looked up; return if NULL).
- `sx sy` = ints, source offset.
- `dst` = name of destination object (looked up; return if NULL).
- `dx dy` = ints, destination offset.
- Calls `set_line(name, src, sx, sy, dst, dx, dy)`. Every arg is validated for NULL token; missing token → silent return.

**(B) Sprite form** — `set NAME x y [dir]`:
- `x`: if first char is `'*'` → `NO_CHANGE`, else `atoi`.
- `y`: same `'*'`/`NO_CHANGE` rule.
- `dir` (optional 4th token): `"right"`→`1`, `"rotate"`→`2`, anything else→`0`. If absent, `dir = NO_CHANGE` (keep existing).
- Calls `set_object(name, x, y, dir)`.

### 4.2 `set_object(name, x, y, dir)` — sprite creation/update + bitmap binding
- Lookup by name; if not found, `malloc` new, set `x=y=line=frames=0`, mark `new_object`.
- Apply `x,y,dir` respecting `NO_CHANGE`. Reset `vx=vy=0`. `strcpy(name)`.
- **Bitmap binding by name (case-insensitive `stricmp`):**

| Name | bmp[0..] | frames |
|---|---|---|
| `helicopter` | CHOPPER1, CHOPPER2, CHOPPER3, CHOPPER4 | 4 |
| `cage1` | CAGE_SML1 | 0 |
| `cage2` | CAGE_BIG | 0 |
| `cage3` | CAGE_SML2 | 0 |
| `chain` | CHAIN | 0 |
| `lola` | LOLA | 0 |
| `alex` | ALEX | 0 |
| `ufo` | UFO_BIG | 0 |
| `ufo0` | UFO0 | 0 |
| `ufo1` | UFO1 | 0 |
| `beam` | UFOBEAM | 0 |
| `ship0` | SHIP0 | 0 |
| `ship1` | SHIP1 | 0 |
| `ball` | HERO_BALL | 0 |
| `drumcan*` (prefix, `strncmp(...,7)`) | DRUMCAN | 0 |
| *(any other)* | NULL | 0 |

(`helicopter` is the only animated object: `frames=4`.) `drumcan` uses prefix match so `drumcan1`, `drumcan2`, etc. are distinct named objects sharing the DRUMCAN bitmap.

- New objects are pushed to **head** of `objects` list.

### 4.3 `set_line(name, src, sx, sy, dst, dx, dy)`
- Lookup/create; new → `line=1`.
- Store `x=sx, y=sy, vx=dx, vy=dy`. `bmp[0..3]=NULL`. `line_from=src`, `line_to=dst`. `strcpy(name)`.
- Push to head if new.

### 4.4 `move` — `cmd_move(t)`: `name vx vy`
Sets object's `vx,vy` via `move_object`. Velocity is integer px/tick, applied during `run`. No-op if object not found.

### 4.5 `delete` — `cmd_del(t)`: `name`
`delete_object(name)`: unlink from list and `free()`. No-op if not found.

### 4.6 `run` — `cmd_run(t)`: `N` (THE main time-advancing command)
```c
loops = atoi(t->word);
cycle_count = 0;
while (loops && !script_done) {
    while (cycle_count > 0 && loops && !script_done) {
        logic_count++;
        poll_music();
        // update objects: non-line objects integrate position
        for each o in objects: if (!o->line) { o->x += o->vx; o->y += o->vy; }
        if (key[KEY_ESC]) script_done = -1;
        i++; loops--; cycle_count--;
    }
    yield_timeslice();
    blit(buffer -> swap_buffer);          // restore background
    // draw all objects (see draw order §5)
    blit_to_screen(swap_buffer);          // present
}
```
- `cycle_count` is the 50 Hz timer tick counter (decremented as ticks are consumed; incremented by the timer ISR). Logic runs only while ticks are available, then the frame is rendered. This yields **frame-rate-independent 50 Hz logic with render-on-catchup**.
- `logic_count` is the **global animation clock** used for frame selection (`logic_count % o->frames`).
- ESC sets `script_done=-1`, breaking both loops → run ends → script ends → returns -1.
- Lines do **not** integrate position (they follow their anchor objects).

### 4.7 `speak` / `text` — `cmd_speak(t, arrow)`
Args: `sx sy dir lines row1 ... rowN`.
- `sx = atoi`, `sy = atoi`.
- `dir` token: default `up=0,left=1`. `"right"`→`left=0`; `"up"`→`up=1`; `"upright"` or `"rightup"`→`up=0,left=0`.
- `lines = MIN(atoi, 8)`; read that many subsequent tokens into `rows[]` (each token = one text line; tokenizer must treat quoted/whitespace appropriately so a "line" is one token).
- Calls `draw_speak_bulb(swap_buffer, data, sx, sy, up, left, lines, rows, arrow)`.
- `arrow`: `speak`=1 (pointer arrow drawn), `text`=0 (plain box, no arrow).

### 4.8 `draw_speak_bulb(bmp, d, src_x, src_y, up, left, lines, rows, arrow)`
Speech-bubble renderer (also exported in header). Layout:
- `max_w` = max `text_length(d[THE_FONT].dat, rows[i])` over all lines.
- `x1 = MAX(src_x - max_w/2 - 8, 4)`, `x2 = x1 + max_w + 8`. If `x2 > 156`: clamp `x2=156`, `x1 = x2 - max_w - 16`.
- `y2 = src_y - 10`, `y1 = src_y - 10 - lines*9 - 8`.
- `xa = src_x - 4`; `ya = up ? y1-10 : src_y-10`.
- **Box fill:** two overlapping `rectfill(...,4)` (color 4) forming a rounded box; border lines in color 1 (incl. doubled right/bottom edges for thickness).
- **Corner sprites:** `BULB_TL`, `BULB_BL`, `BULB_TR`, `BULB_BR` drawn at the four corners.
- **Arrow sprite** (only if `arrow`): chooses among `BULBA_TL/BULBA_BL/BULBA_TR/BULBA_BR` by `(left, up)`: `left ? (up?TL:BL) : (up?TR:BR)` — drawn at `(xa,ya)`.
- **Text:** each row `textout(bmp, d[THE_FONT].dat, rows[i], x1+4, y1+5+i*9, 1)` (color 1, 9px line spacing).

Line height = 9px. Font = `THE_FONT`.

### 4.9 `show_bmp` — `cmd_showbmp(name)`
Blits a named full-screen image into `swap_buffer`:
- `"buffer"` → `blit(buffer -> swap_buffer)` (restore saved background).
- `"treetops"` → `blit(data[INTRO_BG].dat -> swap_buffer)`.
- `"darkness"` → `clear_to_color(swap_buffer, 2)` (fill with color index 2).
- (other names: no-op.)

### 4.10 `save_buffer` — `cmd_savebmp()`
`blit(swap_buffer -> buffer)`. Commits the current composed frame as the new persistent background. Used after drawing a map / bitmap so that subsequent `run` frames restore from it.

### 4.11 `blit` — `cmd_blit()`
`blit_to_screen(swap_buffer)` — immediately present the working buffer (used to show static frames, bulbs, fades-prep without running ticks).

### 4.12 `fade_in` / `fade_out`
`fade_in_pal(100)` / `fade_out_pal(100)`. Palette fades at speed param 100. These operate on whatever was last presented to the screen.

### 4.13 `wait` — `cmd_wait(msec)` → `esc_rest(msec)`
```c
void esc_rest(int millis) {
    int clicks = millis / 20;   // 20ms per tick => 50Hz
    int count = 0;
    while (count < clicks && !key[KEY_ESC]) {
        cycle_count = 0;
        poll_music();
        count++;
        while (!cycle_count);   // busy-wait one timer tick
        yield_timeslice();
    }
    if (key[KEY_ESC]) script_done = -1;
}
```
Idles `millis/20` ticks (50 Hz). Polls music each tick. ESC → `script_done=-1`. **Renders nothing** (screen holds last presented frame).

### 4.14 `play_sample` — `cmd_play_sample(t)`
Args: `id [vol] [freq] [loop]`. Defaults: `vol=100, freq=1000, loop=0`.
- Parses optional vol, freq, loop in that order (each only if its token exists).
- `id = atoi(t->word)`.
- `if (remember_sound(id)) play_sound_id_ex(id, vol, freq, loop);` else `log2file("*** cannot play sample %d, buffer full", id)`.

### 4.15 `stop_sample` — `cmd_stop_sample(t)`
`id = atoi`; `stop_sound_id(id); forget_sound(id);`.

### 4.16 Sound bookkeeping
- `remember_sound(id)`: find first `active_sounds[i]==-1`, store id, return 1. Returns 0 if full (16 slots). **Bug note for faithful port:** the while loop `while(active_sounds[i]!=-1 && i<MAX_SCRIPT_SOUNDS)` reads `active_sounds[i]` before bounds-checking `i`, so on a full buffer it reads one past the array; replicate the *behavior* (full → fail) but bound-check first in TS.
- `forget_sound(id)`: set matching slot to `-1`.
- On script end and on `run_script` start, all slots reset to `-1`; on end all still-active sounds are stopped.

### 4.17 `end_script` — `cmd_end()`
`script_done = 1;` → exits parse loop → returns 0 (done).

---

## 5. Per-Frame Draw Model (inside `cmd_run`)

Rendering happens **only** inside `run` (one composite per outer-loop iteration). Order:

1. `blit(buffer -> swap_buffer)` — clear to the saved background.
2. **For each object in list order (newest-first, since pushed to head):**
   - **Sprite (`bmp[0]!=NULL`):**
     - `frame = (o->frames ? logic_count % o->frames : 0)`.
     - `dir==1` → `draw_sprite_h_flip(swap_buffer, bmp[frame], x, y)`.
     - `dir==0` → `draw_sprite(swap_buffer, bmp[frame], x, y)`.
     - else (`dir==2`, rotate) → `rotate_sprite(swap_buffer, bmp[frame], x, y, itofix(-8*i))` (angle from global static `i`; `itofix` = Allegro fixed-point; angle units are Allegro's 256-per-revolution binary degrees).
   - **Line (`o->line`):** `line(swap_buffer, line_from->x + o->x, line_from->y + o->y, line_to->x + o->vx, line_to->y + o->vy, 1)` — color 1; endpoints = each anchor object's position plus this line's stored offsets.
3. `blit_to_screen(swap_buffer)` — present.

**Draw order = list order = reverse insertion order.** Later-created objects draw first (underneath). A TS port must preserve insertion-at-head semantics for correct layering.

Object position integration (`x+=vx; y+=vy`) happens in the **logic** sub-loop, separate from rendering; lines are skipped (they track anchors). Rotation angle and the `i` counter advance once per logic tick.

---

## 6. Integration With Existing Engine Systems

- **Map/level system:** `load_map` calls `new_game(0)` then `new_level(fname,-2,0)`. `draw_map` calls `draw_frame(swap_buffer,0)`. The script reuses the actual gameplay level renderer as a static backdrop; there is no live actor/particle simulation during a script — only `Tscript_object`s are animated. (`-2` start position and the `0`s are passed through to `new_level`/`draw_frame`; preserve them.)
- **Audio:** `play_sound_id_ex(id,vol,freq,loop)`, `stop_sound_id(id)`, `poll_music()` (called every tick in both `run` and `esc_rest`/`wait`). Music keeps polling throughout.
- **Timing:** `cycle_count` (50 Hz tick accumulator, reset to 0 then drained) and `logic_count` (monotonic animation clock) are the global timer vars from `timer.c`. `yield_timeslice()` cooperatively yields.
- **Tokenizer:** `tokenize(buf)`, `get_next_word(token)`, `flush_tokens(token)` from token.c produce a linked list of `Ttoken{ char *word; ... *next }`. Command keyword = first token; args = subsequent tokens.
- **Datafile:** sprite/bitmap/font references are datafile indices (`data[X].dat`): CHOPPER1-4, CAGE_SML1/BIG/SML2, CHAIN, LOLA, ALEX, UFO_BIG/UFO0/UFO1, UFOBEAM, SHIP0/SHIP1, HERO_BALL, DRUMCAN, INTRO_BG, THE_FONT, BULB_TL/TR/BL/BR, BULBA_TL/TR/BL/BR.
- **Screen:** fixed 160x120, palette-based (`fade_in_pal`/`fade_out_pal`, `clear_to_color`, color indices 1/2/4 used directly).

---

## 7. User Input / Skipping

- ESC is the **only** interactive input. It is polled (`key[KEY_ESC]`, Allegro key array) inside the two blocking commands: `run` (each logic tick) and `wait`/`esc_rest` (each tick).
- Pressing ESC sets `script_done = -1`, which terminates the current blocking command and the outer parse loop, and makes `run_script` return -1 (= skipped).
- `clear_keybuf()` is called once at start so a stale keypress doesn't immediately skip.
- Non-blocking commands cannot be interrupted (they're instantaneous), so ESC only takes effect during `run`/`wait`.

---

## 8. Function-by-Function Summary of `script.c`

| Function | Purpose |
|---|---|
| `draw_speak_bulb(bmp,d,src_x,src_y,up,left,lines,rows,arrow)` | Renders a speech/text bubble: computes box geometry, draws filled box + colored borders, 4 corner sprites, optional directional arrow sprite, and the text rows. §4.8. |
| `esc_rest(millis)` | Busy-idles `millis/20` 50Hz ticks polling music; ESC → `script_done=-1`. Backs `wait`. |
| `get_object(name)` | Linear search of `objects` by case-insensitive name; returns node or NULL. |
| `get_prev_object(name)` | Returns the node *preceding* the named node (for unlinking); NULL if head/not found. |
| `set_object(name,x,y,dir)` | Create/update a sprite object; binds bitmap(s)+frame count by name; respects NO_CHANGE; inserts at head. §4.2. |
| `set_line(name,src,sx,sy,dst,dx,dy)` | Create/update a line object anchored to two objects with offsets. §4.3. |
| `move_object(name,vx,vy)` | Set velocity of an existing object; no-op if absent. |
| `delete_object(name)` | Unlink + free a named object. |
| `delete_all_objects()` | Free entire object list; set `objects=NULL`. (Called at script end.) |
| `cmd_showbmp(name)` | `buffer`/`treetops`/`darkness` full-screen blits/clears into swap_buffer. §4.9. |
| `cmd_savebmp()` | Copy swap_buffer → buffer (commit background). |
| `cmd_loadmap(fname)` | `new_game(0); new_level(fname,-2,0);`. |
| `cmd_drawmap()` | `draw_frame(swap_buffer,0);`. |
| `cmd_fadein()` / `cmd_fadeout()` | `fade_in_pal(100)` / `fade_out_pal(100)`. |
| `cmd_speak(t,arrow)` | Parse `sx sy dir lines rows...`; call `draw_speak_bulb`. §4.7. |
| `remember_sound(id)` / `forget_sound(id)` | Track/untrack active sound ids in `active_sounds[16]`. §4.16. |
| `cmd_play_sample(t)` | Parse `id [vol] [freq] [loop]`; remember + `play_sound_id_ex`; log if full. |
| `cmd_stop_sample(t)` | Stop + forget a sound id. |
| `cmd_blit()` | `blit_to_screen(swap_buffer)`. |
| `cmd_wait(msec)` | → `esc_rest(msec)`. |
| `cmd_end()` | `script_done=1`. |
| `cmd_set(t)` | Dispatch to line-form vs sprite-form `set`; parse args incl. `*`=NO_CHANGE and dir keywords. §4.1. |
| `cmd_move(t)` | Parse `name vx vy`; `move_object`. |
| `cmd_del(t)` | `delete_object(name)`. |
| `cmd_run(t)` | Advance N logic ticks; integrate object motion, poll music, poll ESC; render each frame (background restore + objects + present). The VM's clock. §4.6, §5. |
| `get_line(dst,src)` | Extract one line (up to `\n`/`\r`/`\0`) into dst; return ptr past terminator. §3. |
| `run_script(script,d)` | Top-level driver: init buffers/sounds, line-by-line parse+dispatch loop, cleanup, return -1 (esc/skipped) or 0 (done). §1, §3. |

---

## 9. Faithful-Port Notes / Gotchas

1. **No persistent PC across frames** — the whole script runs inside the calling thread; the only "frames" emitted are inside `run`. A TS port using requestAnimationFrame must convert `run N` and `wait MSEC` into async awaits that drive the 50 Hz tick + render loop, while all other commands execute synchronously between them.
2. **`static int i` in `cmd_run` is never reset** — rotation angle depends on total accumulated ticks since program start (`itofix(-8*i)`). For per-cutscene determinism you may reset it, but to match the original exactly carry it as module-global mutable state.
3. **Object list is LIFO** (insert-at-head); draw order follows the list → newest objects render underneath older ones. Preserve this for correct z-layering.
4. **`NO_CHANGE = -3249587`** is a magic sentinel; `*` in `set` x/y args and an absent dir map to it.
5. **`logic_count % frames`** drives animation; only `helicopter` has `frames=4`. `logic_count` is the global engine animation counter (incremented in `run`), shared with the rest of the engine.
6. **Colors are palette indices** (1=border/text, 2=darkness fill, 4=bulb fill).
7. **Line skip filter**: first char in `# - \n \r` skips the line (comments, dividers, blanks).
8. **`remember_sound` reads `active_sounds[i]` before the bounds check** — replicate "full buffer → refuse to play + log", but bound-check first in TS to avoid OOB.
9. **Fades and `blit` act on the last-presented screen / swap_buffer**, not on `buffer`; sequencing of `save_buffer`/`show_bmp`/`draw_map`/`blit`/`fade_*` matters and must be preserved exactly as authored in each script blob.
10. **`speak`/`text` rows are one token each** — the tokenizer's quoting rules determine how a text line is captured; the VM just reads `lines` tokens after the count.

Relevant files: `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/script.c`, `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/script.h`.

---

# analyze:tokenizer

# Tokenizer Spec — `token.c` / `token.h` (Alex the Allegator 4)

This is the complete, byte-for-byte tokenization model used by the script VM. The tokenizer is a **simple linked-list splitter**: it converts a single line of script text into a singly-linked list of word tokens. There is **no typing, no keyword table, no peek/next API, and no comment syntax** at this layer — those concerns are entirely the caller's (`script.c`).

---

## 1. Data structure: `Ttoken`

```c
typedef struct {
    char *word;          // heap-allocated copy of the token text (strdup'd)
    struct Ttoken *next; // next token in the singly-linked list (NULL = end)
} Ttoken;
```

Notes for the port:
- `word` is always an owned, NUL-terminated string (`strdup`).
- `next` is declared as `struct Ttoken *` (a forward/incomplete type) but is always actually a `Ttoken *`. The C code casts back and forth (`(Ttoken *)`, `(struct Ttoken *)`). Treat it as a plain `Ttoken | null` in TS.
- There is no length field, no type tag, no numeric value cache. **Tokens are pure strings.**

TS equivalent:
```ts
interface Ttoken { word: string; next: Ttoken | null; }
```

---

## 2. Memory / list helpers

| Function | Behavior |
|---|---|
| `Ttoken *create_token(char *word)` | `malloc` a node, `tok->word = strdup(word)`, `tok->next = NULL`. Returns node (or NULL on OOM). |
| `void destroy_token(Ttoken *t)` | `free(t->word); free(t);` |
| `void flush_tokens(Ttoken *head)` | Recursively frees the whole list. Guards `head == NULL`; recurses on `head->next` first, then destroys `head`. (No-op in TS/GC.) |
| `void insert_token(Ttoken *list, Ttoken *t)` | **Appends** `t` to the END of the list via tail recursion: walk `next` until `next == NULL`, then set it. O(n) per insert → O(n²) total build, but irrelevant for short script lines. |
| `void print_token(Ttoken *t)` | Debug: prints each `word` followed by a space. |
| `char *get_next_word(Ttoken *t)` | Returns `t->next->word`. If `t->next == NULL`, pops a `msg_box("<word> has no next")` error and then **still dereferences NULL** (crashes). This is how the original signals malformed scripts. |

---

## 3. The tokenizer: `Ttoken *tokenize(char *str)`

Tokenizes **one string** `str` into a list and returns a pointer to the **first real token** (the temporary "head" sentinel is created, used as the list anchor, then destroyed and skipped).

### 3.1 Local state
```c
char word[256];   // scratch buffer for current token (FIXED LIMIT — see §6)
int a, b, c;      // a = start index, b = end index (exclusive), c = copy counter
int i = 0;        // cursor into str
```

### 3.2 Exact algorithm (transcribed)

```
tok_list = create_token("head")           // sentinel anchor

while str[i] != '\0':
    // (1) skip leading whitespace — ONLY space and tab, NOT newline
    while str[i] == ' ' || str[i] == '\t':
        i++

    // (2) quoted string token?
    if str[i] == '"':
        i++                                // skip opening quote
        a = i
        while str[i] != '"':               // scan to closing quote
            i++                            //   (NO bounds/NUL check!)
        b = i
        i++                                // skip closing quote
    else:
        // (3) bare word token
        a = i
        while str[i] != ' ' && str[i] != '\t' && str[i] != '\0':
            i++
        b = i

    // (4) copy str[a .. b-1] into word, NUL-terminate
    for c in 0 .. (b-a-1):
        word[c] = str[a + c]
    word[c] = '\0'                         // c == b-a here

    // (5) create token, append to tail
    tok_tmp = create_token(word)
    insert_token(tok_list, tok_tmp)

// (6) strip the LAST character of the LAST token
tok_tmp->word[strlen(tok_tmp->word) - 1] = '\0'

// (7) detach and discard the sentinel head, return first real token
tok_tmp = tok_list->next
destroy_token(tok_list)
return tok_tmp
```

### 3.3 Delimiters & whitespace

- **Token separators:** space (`' '`, 0x20) and tab (`'\t'`, 0x09) only.
- **Newlines/CR are NOT delimiters.** `'\n'` / `'\r'` are not in the skip set nor the word-terminator set. This works because `tokenize` is always called on a **single already-split line** (see §7). A `'\n'` would be swallowed *into* a word.
- **Multiple consecutive spaces/tabs** collapse (step 1 skips runs); no empty tokens are produced from runs of whitespace — **except** the trailing-quote edge case noted in §5.

### 3.4 Quoting

- A token starting with `"` is read until the **next** `"`. The surrounding quotes are **excluded** from `word` (`a` is set after the open quote, `b` at the close quote).
- Spaces/tabs **inside** quotes are preserved (the word loop is skipped for quoted tokens).
- **No escape sequences.** No `\"`, no doubled quotes. The first `"` after the opener ends the string.
- **No NUL guard inside quotes:** `while(str[i] != '"') i++;` will run past end-of-string into memory if a quote is unterminated. A faithful TS port should mirror this only to the extent of: scan to next `"`; if none exists the original reads out of bounds (undefined). Practically, all shipped scripts have balanced quotes.

### 3.5 Comments

**None at this layer.** `tokenize` has no `;`, `#`, or `//` handling. Any comment stripping is the caller's responsibility (and `script.c` does not appear to rely on the tokenizer for it).

---

## 4. Numbers vs strings vs keywords

The tokenizer does **NOT** distinguish these. **Every token is a raw string.** Classification happens entirely in the consumer:

- **Command vs arg:** positional. The first token of a line is the command keyword; subsequent tokens are its arguments.
- **Numbers:** the consumer converts argument words with `atoi`/`atof` (string→int/float) as needed per command.
- **Keywords:** the consumer compares the command word with `strcmp` against its command names.
- **Strings:** quoted tokens exist purely so an argument can contain spaces (e.g. dialogue text); they arrive as a single `word` with quotes stripped.

So in the port: keep tokens as strings; do number parsing and keyword dispatch in the VM, never in the tokenizer.

---

## 5. Critical edge-case behaviors (MUST replicate)

These two quirks are load-bearing and any faithful reimplementation must reproduce their observable effect on shipped scripts:

1. **Last-character truncation (step 6):**
   `tok_tmp->word[strlen(...) - 1] = '\0';` chops the **final byte of the final token** of every tokenized line. This compensates for a trailing character on each line read from the script file — in practice the line-reading code leaves a trailing `\n`/`\r` or stray character on the last token, and this strips it. **Implication for the port:** how you read/split lines determines whether you need this. If your line reader already strips the line terminator and trailing whitespace, you must NOT also chop a real character. Match the original by ensuring the last token equals what the original yields after the chop (i.e., feed `tokenize` a line that still has its trailing terminator byte, OR drop the chop and pre-trim — pick one consistently and verify against real script lines).

2. **`tok_tmp` used after the loop:**
   Steps 6–7 reference `tok_tmp` (the last created token). If `str` produces **zero** tokens (empty/whitespace-only line), `tok_tmp` is **uninitialized** → undefined behavior. The original therefore assumes every tokenized line yields ≥1 token. Port defensively: guard the empty-line case (return empty list) rather than crash.

3. **Quoted-token-at-EOL:** after a closing quote, `i` points past it; the outer `while` re-checks `str[i]`. If that's `'\0'`, the loop ends cleanly. If trailing spaces follow, step 1 skips them, then `str[i]=='\0'` ends the loop. So no spurious empty token from a trailing quote in normal data.

---

## 6. Limits & constants

| Limit | Value | Source |
|---|---|---|
| Max token length | **255 chars + NUL** | `char word[256];` — tokens longer than 255 overflow the buffer (no check). |
| Max tokens per line | unbounded (linked list) | — |
| Whitespace set (skip) | `' '`, `'\t'` | step 1 |
| Word terminators | `' '`, `'\t'`, `'\0'` | step 3 |
| Quote char | `'"'` (0x22) | steps 2 |
| Sentinel head word | `"head"` | created then discarded |
| Escape support | none | — |
| Comment support | none | — |

---

## 7. How `script.c` consumes tokens (command-then-args)

The contract this layer exposes:

- `tokenize(line)` is called **per script line**, returning the head `Ttoken *` of that line's token list.
- The **first token's `word`** is the **command keyword**; `script.c` dispatches with `strcmp` against its opcode names.
- **Arguments are the subsequent tokens**, read by walking `->next` (or via `get_next_word(t)`, which returns `t->next->word` and errors via `msg_box` if missing). Numeric args are parsed from the word strings (`atoi`/`atof`) in `script.c`.
- A quoted token delivers a multi-word/string argument (e.g. on-screen text) as one `word`.
- After processing a line, the caller frees the list with `flush_tokens`.

(The exact opcode names, per-command argument counts/types, and control flow live in `script.c`/`script.h` — out of scope for this file. This tokenizer is purely the lexical layer: line in → string tokens out, positional, untyped.)

---

## 8. Reference TypeScript reimplementation (faithful)

```ts
interface Ttoken { word: string; next: Ttoken | null; }

// Tokenize ONE line. Returns array of token strings (positional, untyped).
// Mirrors tokenize() semantics; caller does keyword dispatch + number parsing.
function tokenize(str: string): string[] {
  const out: string[] = [];
  let i = 0;
  const n = str.length;

  while (i < n) {                 // str[i] != '\0'
    while (i < n && (str[i] === ' ' || str[i] === '\t')) i++;  // skip ws
    if (i >= n) break;            // (defensive: original relied on '\0')

    let a: number, b: number;
    if (str[i] === '"') {
      i++; a = i;
      while (i < n && str[i] !== '"') i++;   // scan to close quote
      b = i;
      i++;                                   // skip close quote
    } else {
      a = i;
      while (i < n && str[i] !== ' ' && str[i] !== '\t') i++;
      b = i;
    }
    out.push(str.slice(a, b));    // quotes already excluded
  }

  // Original chops the last char of the last token (line-terminator artifact).
  // Replicate ONLY if your line reader leaves a trailing terminator byte on the
  // line. If you pre-strip '\r'/'\n', DROP this block.
  // if (out.length) out[out.length - 1] = out[out.length - 1].slice(0, -1);

  return out;   // out[0] = command keyword, out[1..] = args
}
```

The single behavioral decision the porter must pin down is whether to keep the **last-character chop** (§5.1): include it iff lines are fed with their trailing terminator still attached, exactly as the original C does. Verify against actual shipped script files before finalizing.

---

# analyze:script-data

I have everything needed. Here is the spec.

---

# Cutscene Script CONTENT Spec — `SCR_INTRO` / `SCR_OUTRO` (Alex the Allegator 4)

## 1. Source & encoding facts

- Both scripts are stored in `data.dat` as objects of FOURCC type `'SCR '` (note trailing space), **plain ASCII text**, line-based.
- Extracted (base64) in `/Users/tomasvaliunas/Documents/GitHub/alex-game/web/public/assets/misc.raw.json` (a JSON **array** of 5 entries). Relevant entries:
  - index 0 — `SCR_INTRO`, type `"SCR "`, declared `size` 3346, decodes to **3346 bytes**.
  - index 1 — `SCR_OUTRO`, type `"SCR "`, declared `size` 3274, decodes to **3274 bytes**.
  - index 2 — `SCRIPTMAP0`, type `"DATA"`, `size` 382.
  - index 3 — `SCRIPTMAP1`, type `"DATA"`, `size` 382.
  - index 4 — `GrabberInfo`, type `"info"` (unrelated).
- Interpreter: `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/script.c`, `run_script()` (line 579). Lines are split on `\n`/`\r`/`\0` (`get_line`, line 562). A line is **ignored** if its first char is `#`, `\n`, `\r`, or `-` (line 603) — i.e. `#` comments, blank lines, and any line starting with `-`. Otherwise it is tokenized on whitespace and the first token is matched case-insensitively (`stricmp`) against the opcode table at lines 606–622. Unknown opcode → `msg_box("unknown: ...")`.

---

## 2. Command keywords actually used (cross-referenced to `script.c`)

Every keyword below appears in the dispatch table of `run_script` (lines 606–622), so all are real opcodes. **No unknown/unimplemented keywords appear in either script.** The two scripts together exercise the full opcode set **except** these dispatch entries that are never used: none missing — the only opcode in `script.c` not used by either script is **none for INTRO/OUTRO combined** other than… (`text` is used only by OUTRO; everything else is used by both). The complete opcode table has 17 entries; intro uses 16 (no `text`), outro uses all 17.

### 2.1 Combined command-usage table (counts per script)

| Keyword | INTRO | OUTRO | `script.c` handler (line) | Argument signature (as parsed) |
|---|---:|---:|---|---|
| `load_map` | 1 | 1 | `cmd_loadmap(next word)` (606→304) | `<mapIndex:int>` — index into a maps datafile; calls `new_game(0); new_level(fname,-2,0)` |
| `draw_map` | 2 | 2 | `cmd_drawmap()` (607→309) | none — `draw_frame(swap_buffer,0)` |
| `set` | 14 | 14 | `cmd_set(token->next)` (608→418) | object form: `<name> <x> <y> [dir]`; line form: `line… <name> <srcObj> <sx> <sy> <dstObj> <dx> <dy>` |
| `move` | 12 | 31 | `cmd_move` (609→471) | `<name> <vx:int> <vy:int>` |
| `delete` | 13 | 13 | `cmd_del` (610→487) | `<name>` |
| `run` | 11 | 18 | `cmd_run` (611→491) | `<loops:int>` (number of 50Hz logic ticks to simulate+render) |
| `speak` | 9 | 9 | `cmd_speak(t,arrow=1)` (612→321) | `<sx> <sy> <dir> <lines> "row0" … "rowN"` |
| `text` | 0 | 2 | `cmd_speak(t,arrow=0)` (613→321) | same as `speak` but no bulb arrow |
| `save_buffer` | 9 | 4 | `cmd_savebmp()` (614→299) | none — `blit(swap_buffer→buffer)` |
| `show_bmp` | 8 | 5 | `cmd_showbmp(next word)` (615→287) | `<buffer\|treetops\|darkness>` |
| `blit` | 11 | 12 | `cmd_blit()` (616→406) | none — `blit_to_screen(swap_buffer)` |
| `fade_in` | 5 | 2 | `cmd_fadein()` (617→313) | none — `fade_in_pal(100)` |
| `fade_out` | 5 | 2 | `cmd_fadeout()` (618→317) | none — `fade_out_pal(100)` |
| `wait` | 11 | 11 | `cmd_wait(atoi(next word))` (619→410) | `<millis:int>` — `esc_rest(ms)` (ESC aborts) |
| `play_sample` | 8 | 9 | `cmd_play_sample` (620→368) | `<id> [vol=100] [freq=1000] [loop=0]` |
| `stop_sample` | 5 | 5 | `cmd_stop_sample` (621→396) | `<id>` |
| `end_script` | 1 | 1 | `cmd_end()` (622→414) | none — sets `script_done=1` |

> Counting note: counts were produced by tokenizing every non-comment, non-blank, non-`-` line and taking the first token. Comment lines beginning with `#` (including commented-out `# load_map …` lines) are excluded, matching the interpreter's skip rule.

### 2.2 Argument-value semantics (from `script.c`, needed to reimplement)

- **`dir` token** (in `set`, `speak`): parsed at `cmd_set` 462–464 / `cmd_speak` 330–333.
  - `set`: `"right"`→`1` (h-flip), `"rotate"`→`2` (rotate_sprite by `-8*i` fixed-point, i = global run-tick counter), anything else→`0` (normal draw). Also `*` for x or y means `NO_CHANGE` (keep existing coord) — sentinel `NO_CHANGE = -3249587` (line 34). `set` does **not** reset velocity except in object create it inits `vx=vy=0` (line 160); re-`set` of an existing object sets `o->vx=o->vy=0` too (line 160).
  - `speak`/`text` direction word: `"right"`→`left=0`; `"up"`→`up=1`; `"upright"`/`"rightup"`→`up=0,left=0`; default `left=1,up=0`. Controls bulb arrow corner sprite and arrow vertical anchor.
- **`speak <sx> <sy> <dir> <lines> "..."`**: `lines = MIN(atoi, 8)` (line 335). Then exactly `lines` quoted strings follow (lines 338–341). Max 8 lines (`rows[8]`). Bulb geometry computed in `draw_speak_bulb` (lines 50–94): width = max `text_length` of rows; clamped `x1≥4`, `x2≤156`; line height 9px; uses datafile sprites `BULB_TL/BL/TR/BR`, arrow sprite `BULBA_TL/BL/TR/BR`, font `THE_FONT`, colors 4 (fill) / 1 (outline & text) / 2 used elsewhere. The tokenizer (`token.c`) must treat `"…"` as a single token preserving spaces — note OUTRO uses `" The end  "` / `" The end? "` with deliberate leading/trailing spaces (centering).
- **`run <loops>`** (lines 491–555): runs a 50Hz simulation loop. Each tick: `poll_music()`, advance every non-line object `x+=vx; y+=vy`, decrement `loops`, sync on `cycle_count`. Each rendered frame: `blit(buffer→swap_buffer)`, draw all objects, `blit_to_screen`. ESC sets `script_done=-1` (abort). Animated objects: frame = `logic_count % o->frames`. Lines drawn from `line_from->{x,y}+{x,y}` to `line_to->{x,y}+{vx,vy}` in color 1.
- **`play_sample <id> [vol] [freq] [loop]`** (368–393): defaults vol=100, freq=1000, loop=0. Tracks active looping/oneshot ids in `active_sounds[]` (`MAX_SCRIPT_SOUNDS`); `play_sound_id_ex(id,vol,freq,loop)`. `stop_sample <id>` → `stop_sound_id(id)` + `forget_sound`. At script end all remembered sounds are stopped (640–645).
- **`show_bmp`** target strings (287–297): `"buffer"`→blit `buffer`→`swap_buffer`; `"treetops"`→blit `data[INTRO_BG]`; `"darkness"`→`clear_to_color(swap_buffer, 2)` (palette index 2). Any other string = no-op.
- **`save_buffer`**: copies `swap_buffer`→`buffer` (the persistent backdrop reused by `run`).

### 2.3 Object names and their sprite mappings (from `set_object`, lines 164–185)

The cutscene system recognizes a **fixed hard-coded set of object names** (case-insensitive); each maps to a datafile sprite index. Names not in this list draw nothing (`bmp[0]=NULL`).

| Object name | Datafile sprite(s) | Frames | Used in |
|---|---|---:|---|
| `helicopter` | `CHOPPER1..CHOPPER4` | 4 (animated) | INTRO |
| `cage1` | `CAGE_SML1` | 1 | INTRO |
| `cage2` | `CAGE_BIG` | 1 | INTRO |
| `cage3` | `CAGE_SML2` | 1 | INTRO |
| `chain` | `CHAIN` | 1 | INTRO |
| `lola` | `LOLA` | 1 | both |
| `alex` | `ALEX` | 1 | both |
| `ufo` | `UFO_BIG` | 1 | OUTRO |
| `ufo0` | `UFO0` | 1 | OUTRO |
| `ufo1` | `UFO1` | 1 | OUTRO |
| `beam` | `UFOBEAM` | 1 | OUTRO |
| `ship0` | `SHIP0` | 1 | OUTRO |
| `ship1` | `SHIP1` | 1 | OUTRO |
| `ball` | `HERO_BALL` | 1 | OUTRO |
| `drumcan*` (prefix `drumcan`, `strncmp(name,"drumcan",7)`) | `DRUMCAN` | 1 | OUTRO (`drumcan1`,`drumcan2`) |
| `line*` (prefix `line`, special-cased in `cmd_set`) | none (vector line) | — | INTRO (`line`) |

**Names referenced by INTRO:** `alex, lola, helicopter, cage1, cage2, cage3, chain, line`.
**Names referenced by OUTRO:** `alex, lola, ship0, ship1, ufo, ufo0, ufo1, beam, ball, drumcan1, drumcan2`.

### 2.4 Numeric args referenced

- **Map indices:** INTRO `load_map 0`, OUTRO `load_map 1` (index into the maps datafile; the commented originals were `data/maps/intro.map` / `data/maps/outro.map`).
- **Sample ids used:** INTRO → `19, 22, 24`. OUTRO → `8, 21, 23, 25`. (vol values seen: 20,50,80,100; freq always 1000; loop flag 0 or 1.)
- **`speak`/`text` line counts:** 1–4. `wait` durations: 500, 750, 1000, 2000, 2250, 2500(no), 3000, 3250, 4000.

---

## 3. SCRIPTMAP0 / SCRIPTMAP1 entries

Both are type `"DATA"`, `size` 382, decode to **382 bytes**, and **are AX4MAP maps** (the same map format used by the rest of the game). Evidence: each begins with the 6-byte ASCII magic `AX4MAP`, immediately followed by a fixed-width map-name field (NUL-padded):

- `SCRIPTMAP0`: magic `AX4MAP`, name `"noname"` (NUL-padded to 32 bytes). All tile/data bytes after the header offset 38 begin as zeros (empty-ish backdrop map). Byte range 0–229, 38 distinct byte values.
- `SCRIPTMAP1`: magic `AX4MAP`, name `"BOSS: ground pounder"` (NUL-padded). Byte range 0–225, 41 distinct values; tile data starts appearing around offset ~67 (e.g. `…,1,1,2,…`).

These correspond to the cutscene backdrop maps `load_map 0` (intro/`SCRIPTMAP0`) and `load_map 1` (outro/`SCRIPTMAP1`) — i.e. the `draw_map` backdrop for INTRO scene-1/scene-3 and OUTRO scene-1. They are standard `AX4MAP` blobs and should be parsed by the existing AX4MAP map loader, then rendered via `draw_frame(swap_buffer,0)` for the `draw_map` opcode. (The `SCR ` "map" wrapper the prompt mentioned is actually the `DATA` blob holding the raw AX4MAP bytes — header is `AX4MAP`, not `SCR `.)

---

## 4. COMPLETE verbatim text

### 4.1 `SCR_INTRO` (3346 bytes, type `'SCR '`)

```
####################
#
# alex 4
# intro script
#
####################

# scene 1 - jungle
# * alex talks to lola
#######################################
# load_map data/maps/intro.map
load_map 0

# set up initial scene
draw_map
save_buffer
set alex 48 64 right
set lola 80 64 left
run 1
save_buffer
fade_in

# talk 
speak 80 60 right 4 "Hey, did you" "hear about" "those kidnapped" "animals?"
blit
wait 4000

# talk 
show_bmp buffer
speak 60 60 left 3 "Yeah, terrible." "I bet it's those" "humans again."
blit
wait 3000

# talk 
play_sample 22 20 1000 1
show_bmp buffer
speak 80 60 right 3 "Probably... Wait!" "What's that sound?" "It sounds like..."
blit
wait 3000
stop_sample 22
play_sample 22 50 1000 1

show_bmp buffer
blit

# clear up
delete alex
delete lola
fade_out
stop_sample 22



# scene 2 - treetops
# * helicopter enters
# * lowers cage
#######################################
# setup initial scene
show_bmp treetops
save_buffer
blit
play_sample 22 80 1000 1
fade_in

# enter chopper
set helicopter 160 30 left
move helicopter -1 0 
set cage1 189 50 left
move cage1 -1 0
set line cage1 6 0 helicopter 35 10
run 100

# talk
speak 60 40 upright 2 "Look," "allegators!"
blit
wait 2000

# lower cage
show_bmp buffer
move helicopter 0 0
move cage1 0 2
run 35

# clean up
fade_out
stop_sample 22
delete line
delete cage1
delete helicopter


# scene 3 - jungle
# * cage is dropped on lola
# * cage rises
# * alex tries to save lola
#######################################
# set up initial scene
draw_map
save_buffer
set chain 86 -135 left
set cage2 80 -38 left
set alex 48 64 right
set lola 80 64 left
run 1
play_sample 22 50 1000 1
fade_in

# lower cage
move cage2 0 4
move chain 0 4
run 24
play_sample 19 100 1000 0

# talk
speak 80 50 right 1 "Alex!"
blit 
wait 1000

# talk
speak 60 60 left 1 "Nooooo!"
blit 
wait 1000

# raise cage & lola
move cage2 0 -2
move chain 0 -2
move lola 0 -2
run 48

# clean up
fade_out
stop_sample 22
delete cage2
delete chain
delete lola
delete alex



# scene 4 - treetops
# * cage reaches chopper
# * chopper leaves
#######################################
# setup initial scene
show_bmp treetops
save_buffer
set helicopter 60 30 left
set cage3 89 122 left
set line cage3 6 0 helicopter 35 10
run 2
play_sample 22 80 1000 1
fade_in

# raise cage
move cage3 0 -1
run 60

# talk
speak 80 30 right 1 "*har har har*"
blit 
wait 1000

# chopper leaves
move cage3 -1 0
move helicopter -1 0
run 130

# clean up
fade_out
stop_sample 22
delete helicopter
delete cage3
delete line


# scene 5 - darkness
# * alex asks for help
#######################################
# setup initial scene
show_bmp darkness
save_buffer
set alex 100 82 left
run 1
save_buffer
fade_in

# talk
speak 100 80 right 2 "Please! You must" "help me find Lola!"
blit 
wait 750
play_sample 24 100 1000 0
wait 2250

# talk
show_bmp darkness
save_buffer
set alex 100 82 left
run 1
save_buffer
speak 100 80 right 3 "Let's go before they" "make a pair of" "shoes out of her!"
blit 
wait 750
play_sample 24 100 1000 0
wait 3250

# clean up
fade_out
delete alex


# finish
###################################################
end_script
```

### 4.2 `SCR_OUTRO` (3274 bytes, type `'SCR '`)

```
####################
#
# alex 4
# outro script
#
####################

# scene 1 - jungle
# * alex talks to lola
#######################################
# load_map data/maps/outro.map
load_map 1

# set up initial scene
#######################################
draw_map
save_buffer

set ship0 160 64 left
set drumcan1 112 16 left
set drumcan2 112 32 left

set ufo0 11 -30 right
set beam 40 -120 right

set alex 48 64 right
set lola 144 32 left

set ufo1 39 -14 right

run 1
fade_in


# alex talk to lola
# lola crushes cans
# more talking
#######################################
run 10

# talk
speak 60 60 left 2 "Lola! Are" "you ok?"
blit
wait 2000

# lola starts rolling
delete lola
set ball 144 32 rotate
move ball -2 0 
run 10

# drumcans fly
play_sample 8 100 1000 0
move drumcan1 -2 -1
move drumcan2 -1 -2

run 16

# back to normal
delete ball
set lola 94 32 left
move lola -1 2

run 16

# stop action
move lola 0 0
move drumcan1 0 0
move drumcan2 0 0

save_buffer

# talk
show_bmp buffer
speak 80 50 right 2 "I'm fine. You came" "just in time!"
blit
wait 2000

# talk
show_bmp buffer
speak 60 60 left 2 "I'm so happy" "to see you!"
blit
wait 2000

# talk
show_bmp buffer
speak 80 50 right 2 "Thank you for" "saving me."
blit
wait 2000

play_sample 21 50 1000 1

# talk
show_bmp buffer
speak 60 60 left 2 "Wait, what's" "that sound?"
blit
wait 2000

draw_map
save_buffer

# enter ufo 
# grab alex
# leave
#######################################

stop_sample 21
play_sample 21 100 1000 1

move ufo0 0 1
move ufo1 0 1
move beam 0 1

run 30

move ufo0 0 0
move ufo1 0 0
move beam 0 0

run 50

play_sample 25 100 1000 1
move beam 0 1

run 90

# talk
speak 80 50 right 1 "Alex!"
blit
wait 1000

move beam 0 0

# talk
speak 60 60 left 1 "Lola!"
blit
wait 1000

move beam 0 -1
move alex 0 -1

run 100

stop_sample 25

move ufo0 0 -1
move ufo1 0 -1

stop_sample 21
play_sample 21 50 1000 1

run 30

move ufo0 0 0
move ufo1 0 0
move beam 0 0
move alex 0 0

stop_sample 21

# talk
speak 80 50 right 1 "I'll save you!"
blit
wait 1000

# ship enters
play_sample 23 100 1000 0
set ship0 160 64 left
move ship0 -2 0 
run 43
move ship0 0 0

# talk
speak 80 50 right 1 "Yay!"
blit
wait 500


# lola enters ship
set ship1 74 64 left
delete ship0
delete lola
run 50

# ship leaves
play_sample 23 100 1000 0
move ship1 -1 0
run 16
move ship1 -2 -1
run 8
move ship1 -2 -2
run 8
move ship1 -2 -3
run 50


# clear up
delete alex
delete ufo1
delete ufo0
delete beam
delete drumcan1
delete drumcan2
delete ship1
fade_out



# scene: treetops
# ufo leaves
# lola in ship follows
#######################################

show_bmp treetops
save_buffer
blit
play_sample 21 100 1000 1
fade_in

set ufo -32 120 left
move ufo 1 -1

run 150

play_sample 23 100 600 0
set ship1 -32 80 right
move ship1 2 -1

run 100
stop_sample 21 

# talk
text 80 60 left 1 " The end  "
blit
wait 1000
text 80 60 left 1 " The end? "
blit
wait 500



# tidy up
delete ship1
delete ufo
fade_out



# finish
###################################################
end_script
```

---

## 5. Required opcode subset for the TS reimplementation

To play both cutscenes you must implement **all 17 opcodes** in section 2.1 (INTRO needs 16 — every one except `text`; OUTRO needs all 17). Plus the supporting machinery: the fixed object-name→sprite table (2.3), the `set` line-object special case, `NO_CHANGE`/`*` coord sentinel, `rotate`/`right` dir handling, the 50Hz `run` simulation with double-buffer (`buffer`/`swap_buffer`) draw model, ESC abort, sample-id tracking, and the speech-bulb renderer (`draw_speak_bulb`, including `BULB_*`/`BULBA_*` sprites, `THE_FONT`, colors 1/2/4). Backdrops needed: `INTRO_BG` (for `show_bmp treetops`), `clear color 2` (for `darkness`), and the two AX4MAP maps `SCRIPTMAP0`/`SCRIPTMAP1` (for `draw_map` after `load_map 0`/`1`).

---

# analyze:speech-visual

# Cutscene Visual Rendering Subsystem — Implementation Spec

Source: `script.c`, `scroller.c`, `scroller.h`. Engine assumptions inherited from the port: 8-bit paletted 160×120 framebuffer, sprites referenced by datafile index, 50 Hz tick (`cycle_count` increments once per tick).

---

## 1. Global state & buffers

```c
DATAFILE *data;            // set to the passed-in datafile d at run_script() entry
BITMAP *buffer;            // 160x120 "saved" background buffer
BITMAP *swap_buffer;       // 160x120 working/compose buffer
int script_done = 0;       // 0 running, 1 normal end, -1 ESC pressed
Tscript_object *objects = NULL;  // singly-linked list, head-insertion
#define NO_CHANGE -3249587 // sentinel meaning "keep existing value"
```

Two 160×120 bitmaps are created at script start (`create_bitmap(160,120)`), destroyed at end. **`buffer`** holds a static background; **`swap_buffer`** is where each frame is composed and then blitted to screen. The render model every frame is: `blit(buffer → swap_buffer)`, draw objects/bulbs onto `swap_buffer`, `blit_to_screen(swap_buffer)`.

`run_script(char *script, DATAFILE *d)` returns `-1` if ESC was pressed, `0` otherwise. It:
1. `data = d`, `clear_keybuf()`.
2. Inits `active_sounds[]` to `-1` (size `MAX_SCRIPT_SOUNDS`).
3. Creates the two bitmaps.
4. Loops reading lines via `get_line()`, skipping lines whose first char is `#`, `\n`, `\r`, or `-` (comments). Tokenizes each line and dispatches commands (table in §7).
5. On exit: `delete_all_objects()`, destroys both bitmaps, stops any still-active sounds.

---

## 2. Speech bulb drawing — `draw_speak_bulb()`

```c
void draw_speak_bulb(BITMAP *bmp, DATAFILE *d, int src_x, int src_y,
                     int up, int left, int lines, char **rows, int arrow);
```

This is the **complete** bulb renderer. There is NO char-by-char typewriter effect and NO talking animation loop inside this function — the entire bulb (frame + all text) is drawn in one call onto `swap_buffer`. (See §2.5 for what `SMPL_TALK`/talk-animation actually are — they are NOT present in this code; the bulb is purely static.)

### 2.1 Text measurement
```c
int max_w = 0;
for (i = 0; i < lines; i++) {
    int len = text_length(d[THE_FONT].dat, rows[i]);
    if (max_w < len) max_w = len;
}
```
`max_w` = pixel width of the widest line, using font `d[THE_FONT].dat`.

### 2.2 Bulb rectangle geometry (exact)
```c
x1 = MAX(src_x - max_w/2 - 8, 4);   // left edge, clamped to >= 4
x2 = x1 + max_w + 8;                // right edge
if (x2 > 156) {                     // clamp right edge to <= 156
    x2 = 156;
    x1 = x2 - max_w - 16;
}
y2 = src_y - 10;                    // bottom edge
y1 = src_y - 10 - lines*9 - 8;      // top edge (9 px per line + 8 padding)
xa = src_x - 4;                     // arrow x
ya = (up ? y1 - 10 : src_y - 10);   // arrow y
```
- Horizontal centering on `src_x`, total inner padding 8 px (4 each side); clamp keeps the bulb on-screen within x∈[4,156].
- Each text line occupies **9 px** vertically; vertical padding is **8 px** total.
- `src_x`,`src_y` is the speaker mouth/anchor point; the bulb sits **10 px above** it (`y2 = src_y-10`).

### 2.3 Frame fill + border (color indices are literal palette indices)
Background fill = color **4**; border = color **1**. Two overlapping rounded-rect fills, then 6 border lines (the last two duplicate the bottom/right edge one pixel out to thicken it):
```c
rectfill(bmp, x1,   y1+4, x2,   y2-4, 4);  // vertical body
rectfill(bmp, x1+4, y1,   x2-4, y2,   4);  // horizontal body (rounds corners)
line(bmp, x1,   y1+4, x1,   y2-4, 1);      // left border
line(bmp, x1+4, y1,   x2-4, y1,   1);      // top border
line(bmp, x2,   y1+4, x2,   y2-4, 1);      // right border
line(bmp, x1+4, y2,   x2-4, y2,   1);      // bottom border
line(bmp, x2+1, y1+4, x2+1, y2-4, 1);      // right border, +1 px (thicken)
line(bmp, x1+4, y2+1, x2-4, y2+1, 1);      // bottom border, +1 px (thicken)
```

### 2.4 Corner sprites + arrow (exact datafile indices)
The four rounded corners are sprites drawn at the rect corners (each corner sprite is 5×5; note the `-5` offsets):
```c
draw_sprite(bmp, d[BULB_TL].dat, x1,     y1);       // top-left
draw_sprite(bmp, d[BULB_BL].dat, x1,     y2-5);     // bottom-left
draw_sprite(bmp, d[BULB_TR].dat, x2-5,   y1);       // top-right
draw_sprite(bmp, d[BULB_BR].dat, x2-5,   y2-5);     // bottom-right
```
The **tail/arrow** is drawn only if `arrow != 0`, selecting one of four `BULBA_*` corner sprites based on `(left, up)`:
```c
if (arrow)
    draw_sprite(bmp,
        d[ left ? (up ? BULBA_TL : BULBA_BL)
                : (up ? BULBA_TR : BULBA_BR) ].dat,
        xa, ya);
```
Selection table:
| left | up | sprite |
|---|---|---|
| 1 (left) | 1 (up) | `BULBA_TL` |
| 1 (left) | 0 (down) | `BULBA_BL` |
| 0 (right) | 1 (up) | `BULBA_TR` |
| 0 (right) | 0 (down) | `BULBA_BR` |

`arrow` is `1` for the `speak` command (bulb with tail = speech) and `0` for the `text` command (frame only, no tail = narration/caption).

### 2.5 Text rendering (all at once)
```c
for (i = 0; i < lines; i++)
    textout(bmp, d[THE_FONT].dat, rows[i], x1+4, y1+5 + i*9, 1);
```
All lines are drawn immediately, left-aligned at `x=x1+4`, first baseline at `y=y1+5`, line pitch **9 px**, in color **1** (same as border). Up to **8 lines** (`rows[8]`, clamped by `MIN(lines,8)` in `cmd_speak`).

### 2.5b On SMPL_TALK / talking animation / char-by-char / waiting for player
**None of these exist in this rendering path.** The bulb is a single static draw. There is no per-character reveal, no `SMPL_TALK` playback, and no mouth-flap animation in `draw_speak_bulb` or `cmd_speak`. The cutscene does not "wait for the player" to dismiss a bulb. Instead:
- A bulb is drawn into `swap_buffer` by `cmd_speak`. It only appears on screen when a subsequent `blit` command or a `run` frame copies `swap_buffer` to screen.
- Timing/holding the bulb is done by the script author with explicit `wait <msec>` (→ `esc_rest`) or `run <loops>` commands, **not** by waiting for input.
- The only input handled during cutscenes is **ESC**, which aborts the whole script (`script_done = -1`). See `esc_rest` (§6) and `cmd_run` (§5). Any talk sound or animated talking head (`FLD_HEAD`, `SMPL_TALK`) would have to be driven externally via `play_sample`/`set`/`run` script commands, not by this drawing code.

### 2.6 `cmd_speak` — argument parsing
```c
void cmd_speak(Ttoken *t, int arrow);  // called: speak→arrow=1, text→arrow=0
```
Token order on the line after the command keyword:
1. `src_x` (int, `atoi`)
2. `src_y` (int, `atoi`)
3. direction keyword (default `left=1, up=0`):
   - `"right"` → `left=0`
   - `"up"` → `up=1`
   - `"upright"` or `"rightup"` → `up=0, left=0`
   - (anything else / `"left"`) → defaults kept
4. `lines` = `MIN(atoi, 8)`
5. then `lines` tokens, each a text row → `rows[i]`
Then calls `draw_speak_bulb(swap_buffer, data, sx, sy, up, left, lines, rows, arrow)`.

---

## 3. Scripted sprite objects — `Tscript_object`

Object struct fields used (from usage; defined in `script.h`):
- `char name[]` — object name, matched case-insensitively (`stricmp`).
- `int x, y` — position.
- `int vx, vy` — per-tick velocity (for non-line objects); for line objects these store the **destination offsets** `dx, dy`.
- `int dir` — draw mode: `0` = normal, `1` = horizontal flip, `2` = rotate. (`NO_CHANGE` sentinel to preserve.)
- `BITMAP *bmp[4]` — up to 4 animation frames.
- `int frames` — frame count (0 ⇒ single static frame `bmp[0]`).
- `int line` — `1` if this object is a line, `0` if a sprite.
- `struct Tscript_object *line_from, *line_to` — endpoint object refs for lines.
- `struct Tscript_object *next` — list link.

### 3.1 Object creation / update — `set_object()`
`set_object(name, x, y, dir)`: finds existing by name or `malloc`s new (new objects init `x=y=line=frames=0`). Applies `NO_CHANGE` semantics for `x`,`y`,`dir`. Resets `vx=vy=0`. **Name → sprite binding (exact datafile indices):**
| name (case-insensitive) | bmp[0..] | frames |
|---|---|---|
| `helicopter` | `CHOPPER1,CHOPPER2,CHOPPER3,CHOPPER4` | 4 |
| `cage1` | `CAGE_SML1` | 0 |
| `cage2` | `CAGE_BIG` | 0 |
| `cage3` | `CAGE_SML2` | 0 |
| `chain` | `CHAIN` | 0 |
| `lola` | `LOLA` | 0 |
| `alex` | `ALEX` | 0 |
| `ufo` | `UFO_BIG` | 0 |
| `ufo0` | `UFO0` | 0 |
| `ufo1` | `UFO1` | 0 |
| `beam` | `UFOBEAM` | 0 |
| `ship0` | `SHIP0` | 0 |
| `ship1` | `SHIP1` | 0 |
| `ball` | `HERO_BALL` | 0 |
| `drumcan*` (prefix, `strncmp(...,7)`) | `DRUMCAN` | 0 |
| anything else | `NULL` | 0 |

New objects are head-inserted into `objects`.

### 3.2 Lines — `set_line()`
Created when the `set` target name starts with `"line"` (`strncmp(name,"line",4)`). Stores `x=sx, y=sy, vx=dx, vy=dy`, `bmp[*]=NULL`, `line=1`, and refs `line_from=src`, `line_to=dst` (both looked up by name; abort if either missing). A line is drawn between `(line_from->x + x, line_from->y + y)` and `(line_to->x + vx, line_to->y + vy)`.

### 3.3 `move_object()` — sets `vx,vy` on an existing named object (`cmd_move`).

### 3.4 Deletion — `delete_object(name)` unlinks+frees; `delete_all_objects()` frees the whole list. (`get_prev_object` finds the predecessor for unlinking.)

---

## 4. Per-frame object draw & animation (inside `cmd_run`)

This is the only place objects are animated/drawn. Per simulation tick (`cycle_count` driven, 50 Hz):

**Logic step** (one per available tick, also decrements `loops`, increments global `logic_count` and a static `i`):
```c
o->x += o->vx;  o->y += o->vy;     // only for non-line objects
```
`poll_music()` is called each tick; ESC sets `script_done=-1`.

**Render step** (once per outer loop iteration, after yielding):
```c
blit(buffer, swap_buffer, 0,0,0,0,160,120);   // restore background
// for each object:
if (o->bmp[0] != NULL) {
    int frame = (o->frames ? logic_count % o->frames : 0);  // animation
    if      (o->dir == 1) draw_sprite_h_flip(swap_buffer, o->bmp[frame], o->x, o->y);
    else if (o->dir == 0) draw_sprite       (swap_buffer, o->bmp[frame], o->x, o->y);
    else /* dir==2 */     rotate_sprite      (swap_buffer, o->bmp[frame], o->x, o->y, itofix(-8*i));
}
else if (o->line) {
    line(swap_buffer,
         line_from->x + o->x,  line_from->y + o->y,
         line_to->x   + o->vx, line_to->y   + o->vy,  1);   // color 1
}
blit_to_screen(swap_buffer);
```

Key facts:
- **Animation frame** = `logic_count % o->frames` (only `helicopter` has `frames=4`; everything else is static frame 0).
- **dir=1** → `draw_sprite_h_flip` (mirror). **dir=0** → `draw_sprite`. **dir=2** → `rotate_sprite` with Allegro fixed-point angle `itofix(-8*i)` where `i` is a static counter incremented once per logic tick. Allegro angles are 0–256 = full circle, so the sprite rotates by `-8` Allegro-units (≈ −11.25°) per tick → continuous spin, accelerating relative to wall time only via `i`.
- Lines are drawn in color **1** between the two endpoint objects' positions plus the stored offsets.
- `cmd_run` arg = number of logic loops (`atoi`). Loop ends when `loops==0` or `script_done`.

---

## 5. Sound during cutscenes (context for SMPL_TALK)
- `cmd_play_sample(t)`: args `id [vol=100] [freq=1000] [loop=0]`. Calls `play_sound_id_ex(id, vol, freq, loop)` and registers id in `active_sounds[]` (`remember_sound`, cap `MAX_SCRIPT_SOUNDS`).
- `cmd_stop_sample(t)`: `stop_sound_id(id)` + `forget_sound`.
- **`SMPL_TALK` is not referenced anywhere in this file.** Any talk sound during a bulb is the script author calling `play_sample <SMPL_TALK index> ...`, not automatic. There is no built-in talk-blip-per-character behavior here.

---

## 6. Timing / wait — `esc_rest(int millis)`
```c
int clicks = millis / 20;          // 20 ms granularity (50 Hz)
while (count < clicks && !key[KEY_ESC]) {
    cycle_count = 0; poll_music(); count++;
    while (!cycle_count);           // busy-wait one tick
    yield_timeslice();
}
if (key[KEY_ESC]) script_done = -1;
```
Used by `cmd_wait`. Waits `millis/20` ticks; ESC aborts. Does **not** poll for any "advance" key — bulbs are timed, not dismissed by the player.

---

## 7. Command dispatch table (`run_script`)
| keyword | handler | notes |
|---|---|---|
| `load_map` | `cmd_loadmap(fname)` | `new_game(0); new_level(fname,-2,0)` |
| `draw_map` | `cmd_drawmap()` | `draw_frame(swap_buffer, 0)` |
| `set` | `cmd_set` | object/line create-or-update (§3) |
| `move` | `cmd_move` | set vx,vy |
| `delete` | `cmd_del` | delete object |
| `run` | `cmd_run` | simulate+draw N ticks (§4) |
| `speak` | `cmd_speak(...,1)` | bulb WITH tail/arrow |
| `text` | `cmd_speak(...,0)` | bulb WITHOUT tail |
| `save_buffer` | `cmd_savebmp` | `blit(swap_buffer→buffer)` |
| `show_bmp` | `cmd_showbmp(name)` | `buffer`/`treetops`(`INTRO_BG`)/`darkness`(clear to color 2) → `swap_buffer` |
| `blit` | `cmd_blit` | `blit_to_screen(swap_buffer)` |
| `fade_in` | `cmd_fadein` | `fade_in_pal(100)` |
| `fade_out` | `cmd_fadeout` | `fade_out_pal(100)` |
| `wait` | `cmd_wait(msec)` | `esc_rest` |
| `play_sample` | `cmd_play_sample` | §5 |
| `stop_sample` | `cmd_stop_sample` | §5 |
| `end_script` | `cmd_end` | `script_done=1` |
| (unknown) | `msg_box("unknown: ...")` | |

`cmd_showbmp` known source names: `"buffer"` (copies `buffer`), `"treetops"` (`INTRO_BG`), `"darkness"` (`clear_to_color(swap_buffer, 2)`). `INTRO_BG` is the only background datafile index used here besides the corner/arrow sprites.

---

## 8. The scroller (`scroller.c` / `scroller.h`) — NOT used by cutscenes

`script.c` does **not** include `scroller.h` and never references `Tscroller` or any scroller function. The scroller is an independent text-scroll widget (used elsewhere, e.g. credits/title). Documented here for completeness.

### 8.1 Struct `Tscroller`
```c
typedef struct {
    int horizontal;     // TRUE = horizontal, FALSE = vertical
    char *text;         // text (MUTATED for vertical: '\n' → '\0')
    FONT *fnt;
    int font_height;
    int width, height;  // window size
    int offset;         // current scroll position
    int rows;           // line count (vertical)
    int length;         // pixel length (horizontal)
    char *lines[MAX_LINES_IN_SCROLLER];   // line pointers (vertical)
} Tscroller;
#define MAX_LINES_IN_SCROLLER 512
```

### 8.2 `init_scroller(sc, f, t, w, h, horiz)`
Sets font/`font_height=text_height(f)`/window. **Horizontal:** `length = text_length(f,text)`, `offset = width` (starts off right edge). **Vertical:** splits `text` in place on `'\n'` into `lines[]` (overwriting `'\n'` with `'\0'`, up to 512 rows), `offset = height` (starts off bottom).

### 8.3 `draw_scroller(sc, bmp, x, y)`
Clips to `(x,y)–(x+width,y+height)`, draws, restores full-bitmap clip.
- **Horizontal:** early-out if `offset < -length` or `offset > width`. Drop-shadow: `textout` at `(x+offset+1, y+1)` color **1**, then main `textout` at `(x+offset, y)` color **3**.
- **Vertical:** early-out if `offset < -rows*font_height` or `offset > height`. For each visible row, `textout_centre` centered at `x+(width>>1)`, `y = i*font_height + y + offset`, color **-1** (font's own/transparent-mapped color).

### 8.4 Others
- `scroll_scroller(sc, step)` → `offset += step`.
- `scroller_is_visible(sc)` → bounds test mirroring the draw early-outs.
- `restart_scroller(sc)` → resets `offset` to `width` (horiz) or `height` (vert).

---

## 9. Implementation checklist (TS port)
1. Maintain two offscreen 160×120 indexed buffers; compose into `swap_buffer`, present via blit-to-screen.
2. Implement `draw_speak_bulb` exactly: measure widest line with the bitmap font; compute `x1/x2/y1/y2` with the clamps (x∈[4,156]); fill color 4, border color 1 (two rectfills + 6 lines incl. the two +1px thickening lines); blit the four 5×5 corner sprites `BULB_TL/TR/BL/BR` at the corners (`-5` offsets on right/bottom); conditionally blit one of `BULBA_TL/TR/BL/BR` at `(src_x-4, up?y1-10:src_y-10)`; render all text lines at once, left-aligned `x1+4`, baseline `y1+5`, pitch 9, color 1.
3. `speak` = arrow on, `text` = arrow off. Max 8 lines.
4. No typewriter, no auto talk sound, no input-to-dismiss — bulbs are static and timed by script `wait`/`run`; only ESC aborts.
5. Object model: name→sprite-index table above; `dir` 0/1/2 = normal/h-flip/rotate; `rotate_sprite` angle `-8*i` Allegro-units/tick (256=full turn); helicopter is the only 4-frame anim (`logic_count % frames`); lines drawn color 1 between endpoint objects + offsets.
6. The scroller is unrelated to cutscenes and need not be wired into the cutscene path.

Relevant files: `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/script.c`, `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/scroller.c`, `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/scroller.h`.

---

# Implementation Plan

Confirmed: SCR scripts are raw text in `misc.raw.json[0/1]`; SCRIPTMAP0/1 are AX4MAP blobs in `misc.raw.json[2/3]`, parseable by the existing `parseMap`. These are not loaded by `loadAssets` today, so the plan must add them. I have everything needed.

```markdown
# Cutscene / Script VM — TypeScript Implementation Plan

## 0. Key porting decision (read first)

The C VM is **synchronous and blocking**: it presents to the screen from *inside* `run`/`blit`/`fade_*`. Our engine is a **generator-driven 50 Hz loop** (`web/src/engine/loop.ts`) where `present(swap)` runs once per animation frame and a "scene" generator yields once per logic tick. We reconcile the two models as follows:

- `run_script` is ported as a **generator** `runScript(...)` that yields once per 50 Hz tick during blocking commands and runs every non-blocking command synchronously between yields. This drops straight into `runLoop` / `yield*` exactly like the existing `titleMenu`, `showCutscene`, etc.
- The VM composes directly into the **same `swap` BITMAP** the loop presents (passed in from `flow.ts`). So `cmd_blit`/`run`'s "present" becomes "make sure `swap` holds the composed frame, then `yield`" — the loop's `present(swap)` does the actual blit-to-canvas. We keep the C two-buffer model (`buffer`, `swap_buffer`) as **two internal bitmaps**, and copy `swap_buffer → swap` whenever C would `blit_to_screen`.
- Timing: C `run N` consumes N logic ticks; we `yield` N times (one tick each). C `esc_rest(msec)` waits `msec/20` ticks; we `yield` that many. This matches `fades.ts::fadeRest`.

This is the single most important structural choice and everything below assumes it.

---

## 1. Module layout

```
web/src/game/script/
  tokenize.ts   // lexer port (token.c)
  objects.ts    // Tscript_object model + name→sprite table + list ops
  speak.ts      // draw_speak_bulb (BULB_* / BULBA_* composition)
  script.ts     // the VM: runScript generator + command dispatch
```

### `tokenize.ts`
```ts
export function tokenize(line: string): string[]
```
Returns one token array per line (command at `[0]`, args at `[1..]`). No `Ttoken` linked list — a plain `string[]` is the faithful, idiomatic equivalent (the original list is positional and untyped). Number/keyword parsing stays in the VM, never here.

### `objects.ts`
```ts
export const NO_CHANGE = -3249587

export interface ScriptObject {
  name: string
  x: number; y: number; vx: number; vy: number
  bmp: (BITMAP | undefined)[]   // up to 4 frames
  frames: number                // 0 => static
  dir: number                   // 0 normal, 1 h-flip, 2 rotate
  line: boolean
  lineFrom?: ScriptObject
  lineTo?: ScriptObject
}

export class ScriptObjects {
  constructor(data: Map<string, BITMAP>)
  get(name: string): ScriptObject | undefined          // case-insensitive
  setObject(name, x, y, dir): void                     // create/update sprite, bind bmp
  setLine(name, srcName, sx, sy, dstName, dx, dy): void
  move(name, vx, vy): void
  del(name): void
  clear(): void
  list(): ScriptObject[]                               // head-insertion order (LIFO)
}
```
`list()` preserves **insert-at-head** order so draw order (newest underneath) matches C §5.

### `speak.ts`
```ts
export function drawSpeakBulb(
  bmp: BITMAP, data: Map<string, BITMAP>, font: Font,
  srcX: number, srcY: number, up: boolean, left: boolean,
  lines: number, rows: string[], arrow: boolean,
): void
```

### `script.ts`
```ts
export interface ScriptDeps {
  data: Map<string, BITMAP>          // a.data (sprite/bulb/font lookups by name)
  font: Font                         // a.fonts.get('data:THE_FONT')
  scriptMaps: Uint8Array[]           // [SCRIPTMAP0, SCRIPTMAP1] raw AX4MAP blobs
  drawCutsceneMap: (dst: BITMAP) => void   // wraps new_level+draw_frame(swap,0)
}

// Returns 0 = ran to completion / end_script, -1 = ESC (skipped).
export function* runScript(text: string, deps: ScriptDeps, swap: BITMAP)
  : Generator<unknown, number, unknown>
```

---

## 2. Tokenizer port (`tokenize.ts`)

Faithful to `token.c` with the one decisive line-reader choice resolved:

```ts
export function tokenize(line: string): string[] {
  const out: string[] = []
  let i = 0
  const n = line.length
  while (i < n) {
    while (i < n && (line[i] === ' ' || line[i] === '\t')) i++   // skip spaces/tabs only
    if (i >= n) break
    let a: number, b: number
    if (line[i] === '"') {            // quoted token: quotes stripped, inner spaces kept
      i++; a = i
      while (i < n && line[i] !== '"') i++
      b = i; i++
    } else {                         // bare word: ends at space/tab/EOL
      a = i
      while (i < n && line[i] !== ' ' && line[i] !== '\t') i++
      b = i
    }
    out.push(line.slice(a, b))
  }
  return out
}
```

**Decisive resolution of the "last-char chop" (token.c §5.1):** our line reader (§3 below) splits on `\n`/`\r`/`\0` and we feed `tokenize` a line **without** any trailing terminator. Therefore we **DROP** the original's `word[strlen-1]=0` chop. Rationale: the C chop only existed to remove the terminator byte that `get_line` left attached; we strip it at the line-split layer, so re-chopping would corrupt real text (e.g. `"Yeah, terrible."` → `"Yeah, terrible"`, `"Alex!"` → `"Alex"`). This is verified against the real script content (every speak row would otherwise lose its final character). Empty/whitespace-only lines yield `[]` (defensive; C had UB there but never hits it because such lines are pre-filtered).

- Delimiters: space + tab only. `\n`/`\r` are not delimiters (never present in a single line anyway).
- No escapes, no comment handling (the VM filters comment lines, §3).

---

## 3. Script VM port (`script.ts`)

### 3.1 Line iteration & dispatch

```ts
export function* runScript(text, deps, swap) {
  clearKeybuf()
  const objs = new ScriptObjects(deps.data)
  const buffer = createBitmap(160, 120)       // C `buffer`  (saved background)
  const swapBuf = createBitmap(160, 120)      // C `swap_buffer` (working canvas)
  const active = new Set<number>()            // active_sounds[] (id set; cap 16)
  let done = 0                                 // 0 running, 1 end, -1 esc
  let rotI = 0                                 // C static int i (rotation/anim accumulator)

  const lines = text.split(/\r\n|\r|\n/)
  for (const raw of lines) {
    if (done) break
    const c = raw[0]
    if (c === undefined || c === '#' || c === '-' || c === '\n' || c === '\r') continue
    const tok = tokenize(raw)
    if (tok.length === 0) continue
    const cmd = tok[0].toLowerCase()
    // dispatch — handlers that block are `yield*`-ed:
    switch (cmd) {
      case 'run':   { const r = yield* cmdRun(...); break }
      case 'wait':  { const r = yield* cmdWait(...); break }
      case 'fade_in':  yield* fadeInPal(100);  break
      case 'fade_out': yield* fadeOutPal(100); break
      // ... all non-blocking cases call plain functions ...
    }
  }
  // cleanup: objs.clear(); stop every id in `active`
  return done === -1 ? -1 : 0
}
```

`rotI`, `done`, `active`, `buffer`, `swapBuf`, `objs` are closure locals shared by inner handler closures (or pass a small `Ctx` object). `rotI` is **reset per cutscene** (deviates from C's never-reset static; acceptable per spec §9.2 and gives deterministic rotation — the only rotate user is OUTRO's `ball`, which is created fresh each run).

### 3.2 The "present" bridge

C `blit_to_screen(swap_buffer)` → our `blit(swapBuf → swap)`. The loop's `present(swap)` then pushes it to canvas on the next animation frame. We do this copy in `cmd_blit`, and at the end of every rendered frame inside `cmd_run`.

### 3.3 Command dispatch table (every opcode the real scripts use)

All 17 are **REQUIRED** (INTRO uses 16, OUTRO uses all 17 — `text` is OUTRO-only but we implement it anyway for one shared handler). There are **no optional opcodes** for these two cutscenes; the unknown-opcode branch is a dev `console.warn` (replacing `msg_box`).

| Opcode | Blocking? | Handler behavior |
|---|---|---|
| `load_map <idx>` | no | `deps`-side: parse `deps.scriptMaps[idx]` via `parseMap`, set as the cutscene's level map (mirrors `new_game(0); new_level(fname,-2,0)`). Stored for `draw_map`. |
| `draw_map` | no | `deps.drawCutsceneMap(swapBuf)` → wraps `drawFrame(swapBuf, false, font)` against the loaded cutscene map (C `draw_frame(swap_buffer,0)`). |
| `set …` | no | `cmdSet`: line-form if name starts `line`, else sprite-form. `*`→`NO_CHANGE`; dir `right`→1,`rotate`→2,else 0; absent dir→`NO_CHANGE`. Calls `objs.setObject`/`setLine`. |
| `move <name> <vx> <vy>` | no | `objs.move(name, atoi, atoi)`. |
| `delete <name>` | no | `objs.del(name)`. |
| `run <N>` | **yes** | generator; advances N ticks, see §3.4. |
| `speak …` | no | `cmdSpeak(args, arrow=true)` → `drawSpeakBulb(swapBuf,…)`. |
| `text …` | no | `cmdSpeak(args, arrow=false)`. |
| `save_buffer` | no | `blit(swapBuf → buffer)`. |
| `show_bmp <name>` | no | `buffer`→`blit(buffer→swapBuf)`; `treetops`→`blit(data.get('INTRO_BG')→swapBuf)`; `darkness`→`clearToColor(swapBuf, 2)`; else no-op. |
| `blit` | no | `blit(swapBuf → swap)` (present; loop draws it next frame). |
| `fade_in` | **yes** | `yield* fadeInPal(100)`. |
| `fade_out` | **yes** | `yield* fadeOutPal(100)`. |
| `wait <ms>` | **yes** | `cmdWait`: yield `ms/20` ticks, ESC→done=-1, see §3.5. |
| `play_sample <id> [vol] [freq] [loop]` | no | defaults vol=100,freq=1000,loop=0; if `active.size<16 && !active.has(id)` (remember) → `playSoundIdEx(id,vol,freq,loop)` + `active.add(id)`; else `console.warn` (full-buffer refuse, spec §4.16). |
| `stop_sample <id>` | no | `stopSoundId(id)`; `active.delete(id)`. |
| `end_script` | no | `done = 1`. |

### 3.4 `cmd_run` generator (the clock) — port of §4.6 / §5

```ts
function* cmdRun(loops, ctx, swap): Generator<unknown,void,unknown> {
  while (loops > 0 && ctx.done === 0) {
    // --- one logic tick ---
    pollMusic()
    for (const o of ctx.objs.list()) if (!o.line) { o.x += o.vx; o.y += o.vy }
    if (key[KEY.ESC]) ctx.done = -1
    ctx.rotI++; loops--
    // --- render one frame into swapBuf, then present ---
    blit(ctx.buffer, ctx.swapBuf, 0,0,0,0,160,120)            // restore background
    for (const o of ctx.objs.list()) drawScriptObject(ctx, o) // §3.6 draw order = list order
    blit(ctx.swapBuf, swap, 0,0,0,0,160,120)                  // present
    yield                                                      // one 50 Hz tick
  }
}
```

Simplification vs C: the original's nested `cycle_count` catch-up loop existed because logic and render ran at different rates in one thread. In our model the loop already guarantees one `next()` per drained tick, so **one yield == one tick == one rendered frame** is the faithful behavior at 50 Hz. We deliberately do **not** replicate the inner busy `cycle_count` drain — it would double-count. Animation frame select inside `drawScriptObject` uses `timer.logic_count % o.frames` to match C's `logic_count`-driven animation (helicopter, frames=4).

### 3.5 `cmd_wait` generator — port of `esc_rest` §4.13

```ts
function* cmdWait(ms, ctx): Generator {
  const clicks = Math.floor(ms / 20)
  for (let n = 0; n < clicks; n++) {
    if (key[KEY.ESC]) { ctx.done = -1; return }
    pollMusic()
    yield                       // hold last-presented frame for one tick
  }
}
```
Renders nothing new (screen holds whatever `blit`/`run` last copied into `swap`). ESC aborts.

### 3.6 Per-object draw (`drawScriptObject`) — §5 / speech-visual §4

```ts
if (o.bmp[0]) {
  const frame = o.frames ? (timer.logic_count % o.frames) : 0
  if (o.dir === 1)      drawSpriteHFlip(swapBuf, o.bmp[frame]!, o.x, o.y)
  else if (o.dir === 0) drawSprite(swapBuf, o.bmp[frame]!, o.x, o.y)
  else                  rotateSprite(swapBuf, o.bmp[frame]!, o.x, o.y, itofix(-8 * ctx.rotI))
} else if (o.line) {
  line(swapBuf, o.lineFrom!.x + o.x, o.lineFrom!.y + o.y,
               o.lineTo!.x  + o.vx, o.lineTo!.y  + o.vy, 1)
}
```
`rotateSprite` already exists in `engine/blit.ts`; angle units are Allegro's 256/turn binary degrees (the existing `itofix`/`fixtoi`/`fcos` stack uses the same convention, confirmed by `flow.ts` usage).

### 3.7 Name→sprite binding (`objects.ts::setObject`) — spec §2.3

Hard-coded, case-insensitive table mapping name→`data.get(...)` BITMAP(s)+frame count:

| name | bmp | frames |
|---|---|---|
| `helicopter` | CHOPPER1..4 | 4 |
| `cage1/2/3` | CAGE_SML1 / CAGE_BIG / CAGE_SML2 | 0 |
| `chain` | CHAIN | 0 |
| `lola` | LOLA | 0 |
| `alex` | ALEX | 0 |
| `ufo`/`ufo0`/`ufo1` | UFO_BIG / UFO0 / UFO1 | 0 |
| `beam` | UFOBEAM | 0 |
| `ship0`/`ship1` | SHIP0 / SHIP1 | 0 |
| `ball` | HERO_BALL | 0 |
| name startswith `drumcan` | DRUMCAN | 0 |
| else | undefined | 0 |

New objects insert at **head** of the list; re-`set` resets `vx=vy=0` and applies `NO_CHANGE`-respecting x/y/dir.

### 3.8 Cutscene map loading (`deps.drawCutsceneMap`)

Provided by `flow.ts`, not by the VM (keeps the VM independent of player/actor/parallax internals). `load_map <idx>` selects which of `deps.scriptMaps` to parse; `draw_map` renders it. Implementation in flow:

```ts
let cutsceneMap: Tmap | null = null
const deps: ScriptDeps = {
  data: a.data, font,
  scriptMaps: [scriptMap0, scriptMap1],
  drawCutsceneMap: (dst) => {
    // mirrors draw_frame(swap_buffer,0): parallax+map, NO status bar, NO actors.
    // Cutscene backdrops have no live actors, so we can reuse drawFrame with a
    // temporary game.map swap, OR a trimmed variant. See risk #4.
  },
}
```
`load_map` itself just stores `cutsceneMap = parseMap(deps.scriptMaps[idx])` and sets `cutsceneMap.offset_x = 0`. (C's `new_game(0)`/`new_level(...,-2,0)` reset and spawn; for the backdrop we only need the parsed map at offset 0 — the `-2` start arg suppresses player spawn, which we model by simply not spawning anything.)

---

## 4. Speech bulb (`speak.ts::drawSpeakBulb`) — speech-visual §2

Exact geometry, drawn fully in one call into `swapBuf` (no typewriter, no talk sound, no input-to-dismiss):

```ts
let maxW = 0
for (let i = 0; i < lines; i++) maxW = Math.max(maxW, textLength(font, rows[i]))
let x1 = Math.max(srcX - (maxW >> 1) - 8, 4)
let x2 = x1 + maxW + 8
if (x2 > 156) { x2 = 156; x1 = x2 - maxW - 16 }
const y2 = srcY - 10
const y1 = srcY - 10 - lines * 9 - 8
const xa = srcX - 4
const ya = up ? y1 - 10 : srcY - 10

rectfill(bmp, x1,   y1+4, x2,   y2-4, 4)
rectfill(bmp, x1+4, y1,   x2-4, y2,   4)
line(bmp, x1,   y1+4, x1,   y2-4, 1)
line(bmp, x1+4, y1,   x2-4, y1,   1)
line(bmp, x2,   y1+4, x2,   y2-4, 1)
line(bmp, x1+4, y2,   x2-4, y2,   1)
line(bmp, x2+1, y1+4, x2+1, y2-4, 1)   // thicken right
line(bmp, x1+4, y2+1, x2-4, y2+1, 1)   // thicken bottom
drawSprite(bmp, data.get('BULB_TL')!, x1,   y1)
drawSprite(bmp, data.get('BULB_BL')!, x1,   y2-5)
drawSprite(bmp, data.get('BULB_TR')!, x2-5, y1)
drawSprite(bmp, data.get('BULB_BR')!, x2-5, y2-5)
if (arrow) {
  const name = left ? (up ? 'BULBA_TL' : 'BULBA_BL')
                    : (up ? 'BULBA_TR' : 'BULBA_BR')
  drawSprite(bmp, data.get(name)!, xa, ya)
}
for (let i = 0; i < lines; i++)
  textout(bmp, font, rows[i], x1+4, y1+5 + i*9, 1)
```

`cmdSpeak(args, arrow)` parses: `sx=atoi`, `sy=atoi`, dir keyword (`right`→left=false; `up`→up=true; `upright`/`rightup`→up=false,left=false; default left=true,up=false), `lines=min(atoi,8)`, then `lines` quoted rows. Colors 4 (fill) / 1 (border+text) are literal palette indices, matching the rest of the port.

---

## 5. Wiring into `flow.ts`

### 5.1 Load the script + scriptmap assets

`assets.ts::loadAssets` currently filters only `MAP `-typed entries and ignores `misc.raw.json`. Add to the `Assets` interface and loader:

```ts
// in Assets:
scripts: { intro: string; outro: string }
scriptMaps: Uint8Array[]   // [SCRIPTMAP0, SCRIPTMAP1] AX4MAP blobs
```
In `loadAssets`, fetch `misc.raw.json` (already on disk, `web/public/assets/misc.raw.json`):
- entries 0/1 (`type === 'SCR '`) → decode base64 → `TextDecoder('ascii')` → `scripts.intro` / `scripts.outro`.
- entries 2/3 (`type === 'DATA'`, magic `AX4MAP`) → base64 → `Uint8Array` → `scriptMaps[0/1]`.

(These are NOT in `dataByIndex` as sprites — DATA/SCR blobs aren't atlas frames — so they must come from `misc.raw.json` directly.)

### 5.2 A reusable cutscene runner in `flow.ts`

```ts
function* playScript(swap: BITMAP, a: Assets, text: string): Generator<unknown, number, unknown> {
  let cutsceneMap: Tmap | null = null
  const deps: ScriptDeps = {
    data: a.data,
    font,
    scriptMaps: a.scriptMaps,
    loadMap: (idx) => { cutsceneMap = parseMap(a.scriptMaps[idx]); cutsceneMap.offset_x = 0 },
    drawCutsceneMap: (dst) => {
      const saved = game.map; game.map = cutsceneMap
      drawFrame(dst, false, font)   // parallax + map, no status bar
      game.map = saved
    },
  }
  return yield* runScript(text, deps, swap)
}
```
(`loadMap` folded into `deps`; the VM calls it on `load_map`.) Swapping `game.map` lets us reuse the existing `drawFrame`/`drawMap` renderer for the backdrop without duplicating parallax code — see risk #4.

### 5.3 Intro — at campaign start, BEFORE the menu

The C game plays the intro once at program start. Put it in `boot()` (main.ts) just before entering the menu loop, OR — to keep it inside the campaign and skippable — at the top of `doMainMenu`'s `GS_PLAY` branch. Faithful placement is **before the title menu on first launch**. Concretely in `main.ts::boot`, after the FLD splash + `fadeOutPal`:

```ts
// intro cutscene (skippable with ESC), once per program start
yield* playScript(swap, a, a.scripts.intro)
// then the menu/campaign loop as today
for (;;) yield* doMainMenu(swap, a)
```
`playScript` must be exported from `flow.ts` (or moved to a small `flow` helper). The script's own `fade_in`/`fade_out` handle transitions; the return value (0/-1) is ignored — both "done" and "skipped" proceed to the menu.

### 5.4 Outro — on game complete, replacing the placeholder `showEnding`

In `doMainMenu`, the `GS_GAME_COMPLETE` branch currently calls `yield* showEnding(swap, a)`. Replace:

```ts
if (gameStatus === GS_GAMEOVER) yield* showGameOver(swap, a)
else { startMusic(MOD_OUTRO_SONG); yield* playScript(swap, a, a.scripts.outro) }
```
The outro script drives its own samples (8,21,23,25) via `play_sample`; `MOD_OUTRO_SONG` music can still start around it (the C engine plays outro music alongside). Keep `showEnding`/`byeBye` available for the credits beat that follows if desired, but the scripted outro replaces the `FLD_HEAD`-orbit placeholder. Delete or retire `showEnding` once the outro is verified.

### 5.5 `initFlow` change

`initFlow(a)` already grabs `font = a.fonts.get('data:THE_FONT')`. No new global state needed; `playScript` is self-contained per call.

---

## 6. Risk list

1. **Skip / ESC double-handling.** The VM calls `clearKeybuf()` at entry (matches C). But `key[KEY.ESC]` is a *level* flag in our input layer, not an edge. If the player holds ESC from a prior screen it could instant-skip. Mitigate: `clearKeybuf()` plus require ESC to be released before arming, or accept instant-skip (C had the same exposure, mitigated only by `clear_keybuf`). Also ensure `play()`'s pause-menu ESC handling doesn't bleed in — cutscenes run outside `play`.

2. **The last-char chop (tokenizer).** Decisive choice: **dropped**, because we split lines without terminators. If any speak row mysteriously loses its final character or gains a stray one, this is the first suspect. Verified against the actual INTRO/OUTRO text that dropping is correct (rows like `"Alex!"`, `"Nooooo!"`, `" The end  "` must survive intact, including OUTRO's deliberate trailing spaces — which the quoted-token path preserves).

3. **Text wrapping / bulb width.** No wrapping exists — each `"row"` is pre-authored and measured with `textLength`. Risk is only if our `THE_FONT` glyph widths differ from Allegro's, shifting `maxW`/clamp and bulb position by a pixel or two. Cosmetic; verify the widest rows (INTRO scene 5: `"Let's go before they"`) fit within x∈[4,156].

4. **`draw_map` backdrop rendering (ambiguous opcode behavior).** C calls `draw_frame(swap_buffer,0)`, which in the full engine draws parallax + map + actors + particles + player. During a cutscene there are no actors/particles/player spawned (`new_level(...,-2,...)` suppresses the player), so the practical output is parallax + map only. Our reuse-`drawFrame` approach will additionally try to draw `game.player`/actors. **Resolution:** either (a) ensure `game.actors`/`game.player` are inert (player off-screen, actors inactive) during cutscenes, or (b) add a `drawBackdropOnly` variant of `drawFrame` that stops after `drawMap`. Option (b) is safer and recommended. The `0`/`-2` args to `draw_frame`/`new_level` are otherwise passthrough and need no further modeling.

5. **`run` frame-rate model.** We collapsed C's nested `cycle_count` catch-up into "one yield per tick." This is correct at a steady 50 Hz but means a stalled tab (loop clamps to 8 ticks/frame, `acc`-capped) will fast-forward object motion to catch up — same qualitative behavior as the original's catch-up, acceptable. Object integration happens in the logic half of the tick *before* render, matching C ordering (so a `move` then `run 1` shows the object already advanced by one step on the first rendered frame).

6. **`rotI` reset (intentional deviation).** C never resets the rotation accumulator; we reset per cutscene for determinism. Only OUTRO's `ball` rotates, and it's created fresh, so visible behavior is equivalent. Flagged only because it's a knowing divergence from the literal source.

7. **Sound cleanup on skip.** On ESC-skip mid-`run`, the VM must still stop every id in `active` (looping samples like CHOPPER/ENGINE/BEAM, ids 21/22/25 with loop=1) or they'll keep playing into the menu. The `finally`-style cleanup after the dispatch loop (runs on both `done=1` and `done=-1`) covers this; ensure it isn't skipped on early return.

8. **Music vs `pollMusic` no-op.** Our `pollMusic()` is a no-op (worklet-driven), so calling it each tick is harmless but does nothing — fine. Just don't rely on it for timing.

### Files referenced
- New: `web/src/game/script/{tokenize,objects,speak,script}.ts`
- Modified: `web/src/engine/assets.ts` (load `misc.raw.json`: scripts + scriptMaps), `web/src/game/flow.ts` (`playScript` helper; outro wiring), `web/src/main.ts` (intro before menu), optionally `web/src/game/render.ts` (add `drawBackdropOnly`).
- Reused as-is: `engine/blit.ts` (drawSprite/HFlip/rotateSprite/blit), `engine/primitives.ts` (rectfill/line/clearToColor), `engine/text.ts` (textLength/textout), `game/fades.ts` (fadeInPal/fadeOutPal), `engine/sound.ts` (playSoundIdEx/stopSoundId/pollMusic), `game/map.ts` (parseMap), `engine/timer.ts` (logic_count).
```