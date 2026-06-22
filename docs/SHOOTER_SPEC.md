# Alex 4 — Shooter analysis (M7)

# shooter:core

I now have the complete source. Here is the exhaustive spec.

---

# Alex 4 — Shooter Bonus Stage: Core Subsystem Spec

Source: `shooter.c` (1511 lines), `shooter.h`. Datafile: `a45.dat` → constants in generated `A45`. Framebuffer 160×120, 8-bit paletted, 50 Hz fixed-timestep, screens are generators yielding once per tick.

---

## 1. Constants & Enums (`shooter.h`)

### Object type tags (`Tspace_object.type`)
```
SO_PLAYER         1
SO_POWERUP        2
SO_ENEMY          3
SO_PLAYER_BULLET  4
SO_ENEMY_BULLET   5
SO_EXPLOSION      6
SO_SIGN           7
```

### Bullet/enemy damage flags (bitmask, `flags` field)
```
SF_NORMAL  0x01
SF_ION     0x02
SF_WAVE    0x04
```
Damage rule: a bullet harms an enemy only if `enemy.flags & bullet.flags` is nonzero (shared bit). See §collision.

### Movement types (`movement_type`)
```
SM_STRAIGHT  1
SM_GO_DELAY  2
SM_SIN_WAVE  3
SM_COS_WAVE  4
SM_BOSS_1    5
```

---

## 2. Structs (ALL fields)

### `Tspace_object` — every dynamic object (player, enemies, bullets, powerups, explosions, sign)
```c
typedef struct {
    int type;            // SO_* tag
    int energy;          // hp for enemies; bullet damage; explosion countdown (32→0)
    int image;           // datafile index of sprite; for explosion = current frame 0..31
    int flags;           // SF_* damage compatibility mask
    int alive;           // 0/1 active flag (pool slot occupancy)
    int hit;             // transient "was hit this frame" marker
    int fire_counter;    // -1 = never fires; >0 counts down; 0 = fire now
    int score;           // points awarded when killed

    // movement
    int movement_type;   // SM_*
    double x, y;         // position (top-left of sprite), floating point
    double vx, vy;       // velocity per tick
    int t;               // wave phase accumulator (angle, 256/turn units)
    int d1, d2;          // per-movement variable data (see movement table)
    int tx, ty;          // boss anchor x/y

    // bounding box (offsets/size relative to x,y) — note: NOT used by collision
    int bx, by, bw, bh;
} Tspace_object;
```
NB: collision uses pixel-perfect on the full sprite bitmap, ignoring bx/by/bw/bh. The bb fields are only used for centering explosions/spawn points and bullet spawn offsets.

### `Tshooter_data` — global game state (singleton `s_var`)
```c
typedef struct {
    // level related
    int level_offset;    // current "time" cursor into event table (advances slowly)
    int level_counter;   // sub-tick accumulator; +1 per tick when no boss active
    int event_counter;   // index into s_level[] of next event to fire
    int guardian_active; // count of active SM_BOSS_1 objects; pauses level advance
    int difficulty;      // multiplier, starts 1, +1 each level loop

    // player related
    long unsigned int score;       // true score
    long unsigned int show_score;  // displayed score (animates toward score)
    int lives;
    int power_gauge;     // 0..5 stars collected toward next power level
    int power_level;     // weapon tier 1..7
    int player_wait;     // death/respawn timer (see lifecycle)

    Tcontrol *ctrl;      // input
} Tshooter_data;
```

### `Tshooter_event` — one row of the level script
```c
typedef struct {
    int when;            // level_offset value at which it fires
    int enemy_type;      // ENEMY* datafile index, or -1 = restart marker
    int movement_type;   // SM_*
    int num;             // how many enemies in this wave
    int x, y;            // spawn position (per-unit offset by d2 for STRAIGHT/GO_DELAY)
    double vx, vy;       // base velocity / wave amplitude
    int d1, d2;          // variable data (meaning depends on movement type)
} Tshooter_event;
```

### `Tspace_star`
```c
typedef struct { int x, y, dx, color; } Tspace_star;
```

---

## 3. Global object pools (file-scope)

```
Tspace_object s_player;            // single player ship
Tspace_object s_powerup[32];
Tspace_object s_enemy[32];
Tspace_object s_p_bullet[32];      // player bullets
Tspace_object s_e_bullet[32];      // enemy bullets
Tspace_object s_explosion[32];
Tspace_object s_sign;              // single "Let's go"/"Game over" banner
Tspace_star   s_star[64];          // starfield
BITMAP       *s_expl_frame[32];    // procedurally generated explosion animation frames
Tshooter_data s_var;
DATAFILE     *s_data;              // a45.dat
BITMAP       *s_buffer;            // 160x120 offscreen
COLOR_MAP     s_blend_map;         // additive-ish 5x5 blend table for explosions
```
All pool sizes are 32 except stars (64) and player/sign (1).

---

## 4. The level script `s_level[]` (verbatim)

Columns: `{ when, enemy_type, movement_type, num, x, y, vx, vy, d1, d2 }`.

```
{   1, ENEMY03, SM_SIN_WAVE, 5, 160, 20, -0.5,  10,  2, 24 },
{   4, ENEMY03, SM_COS_WAVE, 5, 160, 75, -0.5,  10,  2, 24 },
{   6, ENEMY02, SM_STRAIGHT, 1, 160, 10, -0.5,   0,  0,  0 },
{   7, ENEMY01, SM_STRAIGHT, 1, 160, 75, -0.5,   0,  0,  0 },
{   8, ENEMY02, SM_STRAIGHT, 1, 160, 40, -0.5,   0,  0,  0 },
{  12, ENEMY03, SM_SIN_WAVE, 6, 160, 40, -0.8,  10,  4, 20 },
{  14, ENEMY07, SM_STRAIGHT, 1, 160, 40, -0.5,   0,  0,  0 },
{  16, ENEMY02, SM_STRAIGHT, 1, 160, 86, -0.5,   0,  0,  0 },
{  16, ENEMY05, SM_STRAIGHT, 1, 202, 92, -0.5,   0,  0,  0 },
{  17, ENEMY06, SM_STRAIGHT, 1, 180,  0, -0.5,   0,  0,  0 },
{  19, ENEMY03, SM_SIN_WAVE, 4, 160, 20, -0.5,  10,  2, 24 },
{  19, ENEMY03, SM_SIN_WAVE, 4, 160, 75, -0.5,  10,  2, 24 },
{  21, ENEMY05, SM_STRAIGHT, 1, 160, 92, -0.5,   0,  0,  0 },
{  22, ENEMY07, SM_GO_DELAY, 1, 160, 80, -1,     0,100,100 },
{  24, ENEMY03, SM_SIN_WAVE, 6, 160, 40, -0.5,  25,  4, 20 },
{  27, ENEMY01, SM_STRAIGHT, 1, 160, 10, -0.5,   0,  0,  0 },
{  28, ENEMY02, SM_STRAIGHT, 1, 160, 75, -0.5,   0,  0,  0 },
{  29, ENEMY01, SM_STRAIGHT, 1, 160, 40, -0.5,   0,  0,  0 },
{  30, ENEMY02, SM_STRAIGHT, 1, 160, 70, -0.5,   0,  0,  0 },
{  31, ENEMY02, SM_STRAIGHT, 1, 160,  5, -0.5,   0,  0,  0 },
{  32, ENEMY01, SM_STRAIGHT, 1, 160, 45, -0.5,   0,  0,  0 },
{  33, ENEMY02, SM_STRAIGHT, 1, 200, 75, -0.5,   0,  0,  0 },

{  36, ENEMY03, SM_SIN_WAVE, 8, 160, 50, -0.5,  40,  1, 32 },
{  36, ENEMY03, SM_SIN_WAVE, 8, 176, 50, -0.5, -40,  1, 32 },
{  45, ENEMY06, SM_STRAIGHT, 1, 160,  0, -0.5,   0,  0,  0 },
{  45, ENEMY05, SM_STRAIGHT, 1, 160, 92, -0.5,   0,  0,  0 },
{  47, ENEMY03, SM_SIN_WAVE, 8, 160, 50, -0.5, -40,  1, 32 },
{  55, ENEMY06, SM_STRAIGHT, 1, 160,  0, -0.5,   0,  0,  0 },
{  55, ENEMY05, SM_STRAIGHT, 1, 160, 92, -0.5,   0,  0,  0 },
{  56, ENEMY06, SM_STRAIGHT, 1, 160,  0, -0.5,   0,  0,  0 },
{  56, ENEMY05, SM_STRAIGHT, 1, 160, 92, -0.5,   0,  0,  0 },
{  57, ENEMY06, SM_STRAIGHT, 1, 160,  0, -0.5,   0,  0,  0 },
{  57, ENEMY05, SM_STRAIGHT, 1, 160, 92, -0.5,   0,  0,  0 },
{  62, ENEMY07, SM_GO_DELAY, 1, 160, 40, -1,     0, 60,100 },
{  63, ENEMY07, SM_GO_DELAY, 1, 160, 60, -1,     0,100,100 },
{  64, ENEMY07, SM_GO_DELAY, 1, 160, 20, -1,     0, 80,100 },
{  66, ENEMY14, SM_SIN_WAVE, 1, 160, 40, -0.5,  10,  4,  0 },
{  68, ENEMY01, SM_STRAIGHT, 1, 160, 50, -0.5,   0,  0,  0 },
{  69, ENEMY02, SM_STRAIGHT, 1, 160, 10, -0.5,   0,  0,  0 },
{  70, ENEMY01, SM_STRAIGHT, 1, 160, 80, -0.5,   0,  0,  0 },
{  70, ENEMY06, SM_STRAIGHT, 1, 160,  0, -0.5,   0,  0,  0 },
{  71, ENEMY02, SM_STRAIGHT, 1, 160, 60, -0.5,   0,  0,  0 },
{  72, ENEMY02, SM_STRAIGHT, 1, 160, -5, -0.5,   0,  0,  0 },
{  73, ENEMY01, SM_STRAIGHT, 1, 190, 50, -0.5,   0,  0,  0 },
{  73, ENEMY05, SM_STRAIGHT, 1, 160, 92, -0.5,   0,  0,  0 },
{  77, ENEMY03, SM_SIN_WAVE, 8, 160, 50, -0.5,  30,  2, 32 },
{  77, ENEMY03, SM_SIN_WAVE, 8, 176, 50, -0.5, -30,  2, 32 },

{  84, ENEMY09, SM_STRAIGHT, 1,  60,150,  0,    -1,  0,  0 },
{  84, ENEMY09, SM_STRAIGHT, 1,  80,140,  0,  -0.5,  0,  0 },
{  84, ENEMY09, SM_STRAIGHT, 1, 100,170,  0,    -1,  0,  0 },
{  84, ENEMY09, SM_STRAIGHT, 1, 120,130,  0,    -1,  0,  0 },
{  84, ENEMY09, SM_STRAIGHT, 1,  70,120,  0,    -1,  0,  0 },
{  84, ENEMY09, SM_STRAIGHT, 1, 110,160,  0,    -1,  0,  0 },
{  85, ENEMY09, SM_STRAIGHT, 1,  65,150,  0,  -0.5,  0,  0 },
{  85, ENEMY09, SM_STRAIGHT, 1,  85,170,  0,    -1,  0,  0 },
{  85, ENEMY09, SM_STRAIGHT, 1, 105,140,  0,    -1,  0,  0 },
{  85, ENEMY09, SM_STRAIGHT, 1, 125,120,  0,    -1,  0,  0 },
{  85, ENEMY09, SM_STRAIGHT, 1,  20,160,  0,  -0.5,  0,  0 },
{  86, ENEMY09, SM_STRAIGHT, 1,  75,130,  0,    -1,  0,  0 },
{  86, ENEMY09, SM_STRAIGHT, 1, 115,160,  0,    -1,  0,  0 },

{  88, ENEMY07, SM_GO_DELAY, 1, 160, 40, -1,     0, 60,100 },
{  89, ENEMY07, SM_GO_DELAY, 1, 160, 60, -1,     0,100,100 },
{  90, ENEMY07, SM_GO_DELAY, 1, 160, 20, -1,     0, 80,100 },
{  92, ENEMY07, SM_GO_DELAY, 1, 160, 20, -1,     0, 60,100 },
{  93, ENEMY07, SM_GO_DELAY, 1, 160, 60, -1,     0,100,100 },
{  94, ENEMY07, SM_GO_DELAY, 1, 160, 40, -1,     0, 80,100 },
{  95, ENEMY07, SM_GO_DELAY, 1, 160, 55, -1,     0, 65,100 },
{  96, ENEMY07, SM_GO_DELAY, 1, 160, 45, -1,     0,100,100 },
{  97, ENEMY07, SM_GO_DELAY, 1, 160, 25, -1,     0, 80,100 },
{  98, ENEMY07, SM_GO_DELAY, 1, 160, 50, -1,     0, 55,100 },
{  99, ENEMY07, SM_GO_DELAY, 1, 160, 15, -1,     0,110,100 },
{ 100, ENEMY07, SM_GO_DELAY, 1, 160, 70, -1,     0, 80,100 },
{ 101, ENEMY04, SM_GO_DELAY, 1, 160, 20, -1,     0,100,150 },

{ 105, ENEMY12, SM_STRAIGHT, 1, 160,-53, -0.5,   0,  0,  0 },
{ 105, ENEMY11, SM_STRAIGHT, 1, 160, 73, -0.5,   0,  0,  0 },
{ 105, ENEMY07, SM_GO_DELAY, 1, 200, 45, -1,     0, 80,100 },
{ 107, ENEMY12, SM_STRAIGHT, 1, 162,-20, -0.5,   0,  0,  0 },
{ 109, ENEMY11, SM_STRAIGHT, 1, 170, 30, -0.5,   0,  0,  0 },
{ 111, ENEMY12, SM_STRAIGHT, 1, 162,-25, -0.5,   0,  0,  0 },
{ 111, ENEMY14, SM_STRAIGHT, 1, 160, 80, -0.5,   0,  0,  0 },
{ 113, ENEMY11, SM_STRAIGHT, 1, 160, 35, -0.5,   0,  0,  0 },
{ 115, ENEMY12, SM_STRAIGHT, 1, 170,-15, -0.5,   0,  0,  0 },
{ 117, ENEMY11, SM_STRAIGHT, 1, 162, 25, -0.5,   0,  0,  0 },
{ 117, ENEMY14, SM_STRAIGHT, 1, 160,  8, -0.5,   0,  0,  0 },
{ 119, ENEMY12, SM_SIN_WAVE, 1, 160,-60, -0.5,  20,  2,  0 },
{ 119, ENEMY11, SM_SIN_WAVE, 1, 160, 80, -0.5,  20,  2,  0 },
{ 121, ENEMY12, SM_SIN_WAVE, 1, 160,-40, -0.5,  20,  1,  0 },
{ 121, ENEMY11, SM_SIN_WAVE, 1, 160,100, -0.5,  20,  1,  0 },
{ 123, ENEMY12, SM_SIN_WAVE, 1, 160,-80, -0.5,  15,  2,  0 },
{ 123, ENEMY11, SM_SIN_WAVE, 1, 160, 60, -0.5,  15,  2,  0 },
{ 125, ENEMY12, SM_STRAIGHT, 1, 160,-53, -0.5,   0,  0,  0 },
{ 125, ENEMY11, SM_STRAIGHT, 1, 160, 73, -0.5,   0,  0,  0 },

{ 128, ENEMY13, SM_SIN_WAVE, 5, 160, 20, -0.8,  10,  2, 32 },
{ 129, ENEMY13, SM_COS_WAVE, 5, 160, 75, -0.5,  10,  2, 32 },
{ 131, ENEMY07, SM_GO_DELAY, 1, 200, 45, -1,     0, 80,100 },
{ 133, ENEMY13, SM_COS_WAVE, 5, 160, 75, -0.5,   5,  3, 32 },
{ 135, ENEMY13, SM_SIN_WAVE, 5, 160, 20, -0.8,  15,  1, 32 },

{ 139, ENEMY08, SM_SIN_WAVE, 1, 160, 20, -0.5,   5,  1,  0 },
{ 140, ENEMY08, SM_COS_WAVE, 1, 190, 60, -0.5,   4,  3,  0 },
{ 140, ENEMY08, SM_SIN_WAVE, 1, 160, 40, -0.5,   6,  2,  0 },
{ 142, ENEMY08, SM_COS_WAVE, 1, 160, 80, -0.5,   3,  4,  0 },
{ 143, ENEMY08, SM_COS_WAVE, 1, 160, 70, -0.5,   5,  1,  0 },
{ 143, ENEMY08, SM_COS_WAVE, 1, 190, 20, -0.5,   2,  4,  0 },
{ 144, ENEMY08, SM_COS_WAVE, 1, 160, 60, -0.5,   3,  3,  0 },
{ 144, ENEMY08, SM_SIN_WAVE, 1, 190, 30, -0.5,   4,  2,  0 },

{ 146, ENEMY03, SM_SIN_WAVE, 4, 160, 20, -0.5,  10,  2, 24 },
{ 146, ENEMY03, SM_SIN_WAVE, 4, 160, 75, -0.5,  10,  2, 24 },

{ 149, ENEMY08, SM_SIN_WAVE, 1, 160, 60, -0.5,   5,  1,  0 },
{ 150, ENEMY08, SM_COS_WAVE, 1, 190, 20, -0.5,   4,  3,  0 },
{ 150, ENEMY08, SM_SIN_WAVE, 1, 160, 80, -0.5,   6,  2,  0 },
{ 152, ENEMY08, SM_COS_WAVE, 1, 160, 40, -0.5,   3,  4,  0 },
{ 153, ENEMY08, SM_COS_WAVE, 1, 160, 20, -0.5,   5,  1,  0 },
{ 153, ENEMY08, SM_COS_WAVE, 1, 190, 70, -0.5,   2,  4,  0 },
{ 154, ENEMY08, SM_COS_WAVE, 1, 160, 30, -0.5,   3,  3,  0 },
{ 154, ENEMY08, SM_SIN_WAVE, 1, 190, 60, -0.5,   4,  2,  0 },

{ 156, ENEMY12, SM_SIN_WAVE, 1, 160,-50, -0.5,  12,  2,  0 },
{ 156, ENEMY11, SM_SIN_WAVE, 1, 160, 70, -0.5, -12,  2,  0 },
{ 157, ENEMY12, SM_SIN_WAVE, 1, 190,-40, -0.5,  12,  2,  0 },
{ 157, ENEMY11, SM_SIN_WAVE, 1, 190, 80, -0.5, -12,  2,  0 },
{ 158, ENEMY12, SM_SIN_WAVE, 1, 210,-60, -0.5,  12,  3,  0 },
{ 158, ENEMY11, SM_SIN_WAVE, 1, 210, 60, -0.5, -12,  3,  0 },

{ 159, ENEMY12, SM_SIN_WAVE,10, 190,-60, -0.5,  20,  0, 24 },
{ 159, ENEMY11, SM_SIN_WAVE,10, 190, 80, -0.5,  20,  0, 24 },
{ 165, ENEMY12, SM_SIN_WAVE, 1, 210,-40, -0.5,  12,  3,  0 },
{ 165, ENEMY11, SM_SIN_WAVE, 1, 210, 80, -0.5, -12,  3,  0 },

{ 170, ENEMY09, SM_STRAIGHT, 1,  60,150,  0,    -1,  0,  0 },
{ 170, ENEMY09, SM_STRAIGHT, 1,  80,140,  0,  -0.5,  0,  0 },
{ 170, ENEMY09, SM_STRAIGHT, 1, 100,170,  0,    -1,  0,  0 },
{ 171, ENEMY09, SM_STRAIGHT, 1, 120,130,  0,    -1,  0,  0 },
{ 171, ENEMY09, SM_STRAIGHT, 1,  70,120,  0,    -1,  0,  0 },
{ 171, ENEMY09, SM_STRAIGHT, 1, 110,160,  0,    -1,  0,  0 },
{ 172, ENEMY09, SM_STRAIGHT, 1,  65,150,  0,  -0.5,  0,  0 },
{ 172, ENEMY09, SM_STRAIGHT, 1,  85,170,  0,    -1,  0,  0 },
{ 173, ENEMY09, SM_STRAIGHT, 1, 105,140,  0,    -1,  0,  0 },
{ 173, ENEMY09, SM_STRAIGHT, 1, 125,120,  0,    -1,  0,  0 },
{ 173, ENEMY09, SM_STRAIGHT, 1,  20,160,  0,  -0.5,  0,  0 },
{ 174, ENEMY09, SM_STRAIGHT, 1,  75,130,  0,    -1,  0,  0 },
{ 174, ENEMY09, SM_STRAIGHT, 1, 115,160,  0,    -1,  0,  0 },

{ 176, ENEMY07, SM_GO_DELAY, 1, 160, 45, -1,     0,100,100 },
{ 177, ENEMY07, SM_GO_DELAY, 1, 160, 25, -1,     0, 80,100 },
{ 178, ENEMY07, SM_GO_DELAY, 1, 160, 50, -1,     0, 55,100 },
{ 179, ENEMY07, SM_GO_DELAY, 1, 160, 15, -1,     0,110,100 },
{ 180, ENEMY07, SM_GO_DELAY, 1, 160, 70, -1,     0, 80,100 },
{ 181, ENEMY07, SM_GO_DELAY, 1, 160, 20, -1,     0,100, 80 },
{ 182, ENEMY04, SM_GO_DELAY, 1, 160, 25, -1,     0,130,150 },

// boss 1
{ 188, ENEMY15, SM_BOSS_1, 1, 160, 42, -0.5, 20,  90,  0 },
{ 188, ENEMY16, SM_BOSS_1, 1, 173, 20, -0.5, 20, 103,  0 },

// restart
{ 189, -1, 0, 0, 0, 0, 0, 0, 0, 0 },
{ 9999, 0, 0, 0, 0, 0, 0, 0, 0, 0 }
```

Notes:
- `enemy_type < 0` (the `when=189` row) is the **restart marker**: resets `event_counter=0`, `level_offset=0`, increments `difficulty`. The level loops forever, getting harder.
- The `when=9999` row is a never-reached terminator/sentinel.

---

## 5. Entry / setup / teardown / return

### `start_shooter(Tcontrol *c, int with_sound)` → int (the public entry)
Called from level-select with the control struct and a sound flag.
1. `s_got_sound = with_sound;`
2. `if (s_init_shooter() < 0) { log; s_uninit_shooter(); return -1; }`
3. `s_var.ctrl = c;`
4. `s_run_shooter();`  (blocks the whole bonus stage)
5. `s_uninit_shooter();`
6. `return 0;`
Return value: `-1` on init failure, `0` on normal completion. (The caller does not branch on success.)

### `s_init_shooter()` → int (0 ok, -1 fail)
1. Load datafile: `packfile_password(get_init_string()); s_data = load_datafile("data/a45.dat");` → fail returns -1; then `packfile_password(NULL);`.
2. Init 64 stars: `for i<64: s_make_random_star(&s_star[i]);`
3. `s_generate_explosions()` (procedural; see §explosions) → fail returns -1.
4. `s_reset_all_objects(); s_sign.alive = 0;`
5. Init player object (persistent, NOT per-life): `image=SHIP; alive=1; type=SO_PLAYER; bx=0; by=6; bw = SHIP.w-1; bh = SHIP.h-10;`
6. `s_buffer = create_bitmap(160,120)` → fail -1.
7. Reset `s_var`:
   ```
   level_offset=0; level_counter=0; event_counter=0;
   lives=3; power_gauge=0; power_level=1;
   score=show_score=0; player_wait=0; guardian_active=0; difficulty=1;
   ```
8. Fill `s_blend_map.data[i][j]` 5×5 (only indices 0..4 used by explosion blending), values:
   ```
   row0: 0 1 2 3 4
   row1: 1 1 2 3 4
   row2: 2 2 3 4 4
   row3: 3 3 4 4 4
   row4: 4 4 4 4 4
   ```
   (saturating max-like blend toward 4.)
9. `s_duh = s_data[SPACEMOD].dat;` (lock the music module).
10. return 0.

### `s_uninit_shooter()`
Destroy all 32 `s_expl_frame[]` bitmaps if non-NULL; destroy `s_buffer`; `unload_datafile(s_data)`.

---

## 6. Player

### `s_setup_player()` (called at start and on each respawn)
```
s_player.x = -30;  s_player.y = 30;
s_player.vx = 0;   s_player.vy = 0;
s_player.alive = 1;
```
Only resets position/velocity/alive. Image, type, bb, weapon level are NOT touched here (image/bb set once in init; power_level persists except reset to 1 only at init and power_gauge zeroed on death — see lifecycle). Ship visually slides in from off the left edge (x=-30) each spawn.

### `s_update_player()` (only called when `s_player.alive`)
Static local `shoot_delay` (persists across calls; init 0). Movement bounds: `bx1=0, by1=-6, bx2=130, by2=85`.

Input (after `poll_control(ctrl)`):
- `is_up   && y > by1` → `vy = -1`
- `is_down && y < by2` → `vy =  1`
- `is_left && x > bx1` → `vx = -1`
- `is_right&& x < bx2` → `vx =  1`

Firing — `(is_fire || is_jump) && shoot_delay==0`:
By `power_level`, spawn these player bullets (all via `s_make_player_bullet`):
```
1: BULLET01
2: BULLET02
3: BULLET02, BULLET06
4: BULLET02, BULLET05, BULLET06
5: BULLET03, BULLET05, BULLET06
6: BULLET03, BULLET05, BULLET08
default (7+): BULLET03, BULLET07, BULLET08
```
Then `shoot_delay = 20;` and `play_sound_id(SMPL_SPIT);`.
After: `if (shoot_delay) shoot_delay--;` and `if (!is_fire && !is_jump) shoot_delay = 0;` (releasing fire resets delay → fire again immediately on re-press).

Integrate & clamp:
```
x += vx; y += vy;
if (x < bx1) { vx = 1; }                       // (note: x not snapped; vx pushes right)
if (x > bx2) { x = bx2; vx = 0; }
if (y < by1) { y = by1; vy = 0; }
if (y > by2) { y = by2; vy = 0; }
vx *= 0.8; vy *= 0.8;                           // friction/decay each tick
```

### `s_make_player_bullet(int type)` → bullet object
Allocates from `s_p_bullet[32]`. type is the BULLETxx datafile index; sets image, flags, vx, vy, energy:
```
BULLET01: SF_NORMAL, vx=3,  vy=0,    energy=1
BULLET05: SF_NORMAL, vx=2,  vy=-1.5, energy=1
BULLET06: SF_NORMAL, vx=2,  vy=1.5,  energy=1
BULLET02: SF_ION,    vx=3,  vy=0,    energy=2
BULLET07: SF_ION,    vx=2,  vy=-2,   energy=2
BULLET08: SF_ION,    vx=2,  vy=2,    energy=2
BULLET03: SF_WAVE,   vx=3,  vy=0,    energy=3
```
`type=SO_PLAYER_BULLET; alive=1; bx=by=0; bw=img.w-1; bh=img.h-1; x = s_player.x+6; y = s_player.y+20 - bh/2;`
Weapon tiers map to flags: tier 1 = NORMAL only; tiers 2–4 add ION; tiers 5–7 use WAVE+others. Higher tiers = more bullets + spread + higher per-bullet energy (damage).

---

## 7. Starfield

### `s_make_random_star(Tspace_star *s)`
```
s->x = rand()%160;
s->y = rand()%120;
s->color = rand()%2 + 2;          // color 2 or 3
s->dx = (color==2 ? -2 : -3);     // color-3 stars move faster
```
Per tick (in main loop): `x += dx; if (x < 0) { s_make_random_star(); x = 159; }` (respawn at right edge; only x set to 159, y/color/dx already randomized).
Drawn with `_putpixel(bmp, x, y, color)` for all 64.

---

## 8. Object reset

### `s_reset_all_objects()`
For i<32 sets `alive=0` on powerup, p_bullet, e_bullet, enemy, explosion arrays; then `s_var.guardian_active = 0;`. Does not touch player or sign.

### `s_get_free_object(array, max)` → first slot with `alive==0`, or NULL if full. On success pre-resets `hit=0; fire_counter=-1; movement_type=0;`.

---

## 9. Main loop — `s_run_shooter()`

Locals: `playing=1, quit=0`. Sequence:
1. `s_setup_player();`
2. `s_start_music(0);  s_fade_music = 0;`  → starts SPACEMOD at **order 0**.
3. `s_draw_frame(s_buffer); blit_to_screen; fade_in_pal(100);`
4. `cycle_count = 0; game_count = 0; s_activate_sign(0, -1);` (show "Let's go" banner rising at vy=-1).
5. `while (playing || s_sign.alive) { ... }`

### Per-tick logic block: `while (cycle_count > 0) { logic_count++; ... cycle_count--; }`
Order within one tick:
1. **Music poll**: if `s_got_sound`: if `s_fade_music` then `s_music_vol *= 0.98; al_duh_set_volume(...)`; then `al_poll_duh(s_dp)`.
2. **Stars**: move all 64 (see §7).
3. **Player**: `if (s_player.alive) s_update_player();`
4. **Enemies**: for i<32 alive → `s_update_object(&s_enemy[i])`.
5. **Player bullets**: for i<32 alive → update.
6. **Enemy bullets**: for i<32 alive → update.
7. **Powerups**: for i<32 alive → update.
8. **Explosions**: for i<32 alive → update.
9. **Sign**: `if (s_sign.alive) s_update_object(&s_sign);`
10. **Collisions** (order matters):
    - `s_check_collision(s_enemy,32, s_p_bullet,32)` — player bullets vs enemies.
    - `s_check_collision(&s_player,1, s_powerup,32)` — pickups.
    - `if (!key[KEY_SPACE]) s_check_collision(&s_player,1, s_e_bullet,32)` — enemy bullets (SPACE = debug invuln to bullets).
    - `s_check_collision(&s_player,1, s_enemy,32)` — body collisions.
11. **Level pump** (the event/wave engine):
    ```
    if (!s_var.guardian_active) s_var.level_counter++;
    if (s_var.level_counter >= 80) {
        s_var.level_counter = 0;
        while (s_level[event_counter].when == s_var.level_offset) {
            if (s_level[event_counter].enemy_type < 0) {  // restart marker
                event_counter = 0; level_offset = 0; difficulty++;
            } else {
                s_make_enemy_wave(&s_level[event_counter]); event_counter++;
            }
        }
        level_offset++;
    }
    ```
    Effect: every 80 ticks `level_offset` advances by 1 and all events whose `when` matches fire. While a boss (`guardian_active>0`) is alive, `level_counter` stops incrementing → the level freezes at the boss until it dies. Difficulty rises every full loop (and on each level_offset restart). The game **never "wins"** in the traditional sense — it loops endlessly at increasing difficulty.
12. **ESC**: pause music (`al_pause_duh`), `do_pause_menu(s_buffer)`; if returns <0 → `playing=0; quit=1; s_sign.alive=0;` (immediate quit, no high-score). Resume music; `cycle_count=0`.
13. **F12**: `take_screenshot(s_buffer)`, wait for key release, `cycle_count=0`.
14. **Score animation** (catch-up of `show_score` to `score`):
    ```
    if (score-show_score > 100000) show_score += 100000;
    else if (>25000)  += 25000;
    else if (>10000)  += 10000;
    else if (>5000)   += 5000;
    else if (show_score < score) += 1000;
    ```
15. **Death/respawn lifecycle** (`player_wait` countdown; see below).
16. `cycle_count--;`

### After logic drain (once per render):
`yield_timeslice(); frame_count++; s_draw_frame(s_buffer); blit_to_screen(s_buffer);`

### Death & game-over lifecycle (`player_wait`)
- On player death (`s_kill_player`): `alive=0`, explosion at center, `player_wait=100`, plays `SMPL_SHOOT` pitched (vol 100, freq 600).
- When `player_wait == 50`:
  ```
  lives--; power_gauge = 0;
  if (lives == 0) {
      s_activate_sign(1, -1);    // "Game over" banner
      s_fade_music = 1;          // begin music fade
      playing = 0;
      player_wait = 999999;      // never respawn
  } else {
      fade_out_pal_black(100, s_dp);
      show_score = s_var.score;
      s_reset_all_objects();
      level_counter = -40;
      level_offset = MAX(level_offset - 8, 0);     // rewind ~8 steps
      while (s_level[event_counter].when >= level_offset && event_counter > 0) event_counter--;
      if (s_level[event_counter].when < level_offset) event_counter++;
      level_offset = s_level[event_counter].when;
      s_draw_frame; blit_to_screen; fade_in_pal_black(100, s_dp);
      s_activate_sign(0, -1);    // "Let's go" again
  }
  ```
- `if (player_wait == 1) s_setup_player();` (respawn ship).
- `if (player_wait) player_wait--;`

Note: on death you lose a life and **power_level is NOT reset** (only `power_gauge` zeroed), and the level rewinds 8 `level_offset` steps, snapping `event_counter` to the matching event.

### Loop exit & return-to-menu
Loop ends when `!playing && !s_sign.alive` (game-over banner finished scrolling off, or quit). Then:
1. `s_stop_music(); fade_out_pal_black(100, s_dp);`
2. If `!quit` (i.e. real game over, not ESC-quit): build `Thisc post {level=0, name="", score=s_var.score}`; if `qualify_hisc_table(get_space_hisc(), post)` → `s_get_player_name(post.name)` (name-entry screen), `enter_hisc_table`, `sort_hisc_table`, `show_scores(1, get_space_hisc())`.
3. `clear(screen); fade_in_pal_black(1, s_dp);` (restore palette). Returns to caller (level-select menu).

---

## 10. Music

`s_start_music(startorder)`: stops current, reads `music_volume` config (255 default → /255), `s_sr = dumb_it_start_at_order(s_duh, 2, startorder)`, encapsulates with buffer_size (4096) and sound_freq (44100). Run loop starts SPACEMOD at **order 0**. `s_fade_music` multiplies volume by 0.98/tick during game-over fade. `s_stop_music()`: `al_stop_duh(s_dp); s_dp=NULL`.

---

## 11. Rendering — `s_draw_frame(bmp)` (exact order)

1. **Background** (scrolling, wraps every 160 px using `game_count`):
   `blit(BG1, bmp, 0,0, -(game_count%160),0, 160,120);`
   `blit(BG1, bmp, 0,0, 160-(game_count%160),0, 160,120);`
2. **Stars**: 64 `_putpixel`.
3. **Powerups** (alive) via `s_draw_object`.
4. **Enemies** (alive).
5. **Player** (if alive).
6. **Player bullets** then **enemy bullets** (alive).
7. **Sign** (if alive): `draw_sprite(bmp, d1 ? get_gameover_sign() : get_letsgo_sign(), x, y)`.
8. **Explosions**: set `color_map=&s_blend_map; drawing_mode(DRAW_MODE_TRANS,...)`; draw all alive explosions; `solid_mode()`.
9. **Status bar**: `s_draw_status_bar(bmp, 0, 109)`.

### `s_draw_object(bmp, o)`
- Non-explosion: if `!o->hit || type==SO_PLAYER_BULLET` → `draw_sprite(bmp, s_data[image].dat, x, y)`; else `draw_character(bmp, ..., x, y, 4)` (flash color 4 when hit).
- Explosion: `c = (energy+8)>>3;` draw up to 3 concentric `circle`s centered at `(x+15, y+15)`: radius `image+9` (if c>1), `image+8` (c>2), `image+7` (c>3), colors c, c-1, c-2; then `draw_trans_sprite(bmp, s_expl_frame[image], x, y)`.

### `s_draw_status_bar(bmp, x, y)`  (x=0, y=109)
1. `blit(STATUSBAR, bmp, 0,0, 0,109, 160,11)` — bar background at y=109, height 11.
2. **Lives**: for i<lives → `draw_sprite(ST_LIFE, x+3+i*8, y+3)`.
3. **Power stars** (5): for i<5 → `draw_sprite(i < power_gauge ? ST_STAR_ON : ST_STAR_OFF, x+36+i*8, y+3)`.
4. **Score**: `sprintf(score_str,"%d",show_score)`; left-pad with '0' to width 11 → `padding_str`; `textprintf_right(SPACE_FONT, x+160, y+2, color 3, padding_str)` (dim leading zeros); then if `score` nonzero overlay `textprintf_right(..., color 4, score_str)` (bright actual digits, right-aligned).

---

## 12. Object update — `s_update_object(o)` (movement + boundary + fire + explosion)

Movement by `movement_type` (fixed-point trig: `fsin/fcos` take fixed angle, 256 units/turn; `itofix/fixtoi/ftofix/fixtof/fmul`):
```
SM_STRAIGHT: x += vx; y += vy;
SM_GO_DELAY: if (x > d1 || d2 == 0) { x += vx; y += vy; } else d2--;
SM_SIN_WAVE: x += vx; y = d2 + fixtoi(fmul(ftofix(vy), fsin(itofix(t)))); t += d1;
SM_COS_WAVE: x += vx; y = d2 + fixtoi(fmul(ftofix(vy), fcos(itofix(t)))); t += d1;
SM_BOSS_1:
    if (x > d1) { x += vx; t = 0; ty = y; tx = x; }   // approach phase
    else {                                            // hover phase
        y = ty + fixtoi(fmul(ftofix(vy), fsin(itofix(t))));
        x = tx - fixtoi(10 * fsin(itofix(t >> 1)));
        t++;
    }
default: x += vx; y += vy;
```
For SIN/COS waves: `vy` is the amplitude, `d1` is the angular step per tick, `d2` is the vertical center (set to event `y`), `t` is phase (initialized `2*i*spriteWidth` per wave member for phase offset).

Off-screen kill: `x>160 && vx>0` → dead; `y>120 && vy>0` → dead; `x<-40 && vx<0` → dead; `y<-40 && vy<0` → dead. If a dying object is `SM_BOSS_1`, `guardian_active--`.

Hit handling: `if (o->hit) { o->hit=0; if (type==SO_PLAYER_BULLET) o->alive=0; }`.

Firing: `if (fire_counter > 0) fire_counter--; else if (fire_counter == 0) { fire_counter = 100 + rand()%50; ...spawn pattern by image... }`. Patterns (enemy bullets via `s_make_enemy_bullet`):
```
ENEMY07: one bullet (x, y+bh/2+2)            vel (-1.8, 0)
ENEMY04: three: (-1.5,-0.3) at y+bh/2; (-1.8,0) at +2; (-1.5,0.3) at +4
ENEMY05: one up   (x+bw/2, y)                vel (-0.5,-1.8)
ENEMY06: one down (x+bw/2, y+bh)             vel (-0.5, 1.8)
ENEMY16: three from (x-3, y+bh-16): (-0.9,-0.5),(-1.2,0.0),(-0.9,0.5)
ENEMY15: ring — for i=0;i<256;i+=32: bullet (cos(i-6), sin(i-6)) from (x+bw/2, y+bh);
         then fire_counter = 200 + rand()%50
```

Explosion update: `image++; energy--; if (energy<=0) alive=0;` (32-frame lifetime; `image` indexes `s_expl_frame[]`).

---

## 13. Enemy creation — `s_make_enemy(type, y)` (energy / flags / fire)

Common: `type=SO_ENEMY; alive=1; vx=-0.5; vy=0; x=160; image=type; fire_counter=-1; bx=by=0; bw=img.w-1; bh=img.h-1;` Then per-type:
```
ENEMY01 (small asteroid): energy 20, flags SF_WAVE
ENEMY02 (big asteroid):   energy 30, flags SF_WAVE
ENEMY03 (squid):          energy 3,  flags NORMAL|ION|WAVE
ENEMY04 (space thug):     energy 16, flags ION|WAVE, fire_counter 20, bx+=5 bw-=5
ENEMY05 (up shooter):     energy 6,  flags NORMAL|ION|WAVE, fire_counter 20
ENEMY06 (down shooter):   energy 6,  flags NORMAL|ION|WAVE, fire_counter 20
ENEMY07 (single shooter): energy 10, flags NORMAL|ION|WAVE, fire_counter 20, bx+=5 bw-=5
ENEMY08 (mine):           energy 12, flags ION|WAVE, bx+=3 bw-=6 by+=3 bh-=6
ENEMY09 (up rocket):      energy 4,  flags NORMAL|ION|WAVE, bx+=2 bw-=4 by+=2 bh-=4
ENEMY10 (down rocket):    energy 4,  flags NORMAL|ION|WAVE, bx+=2 bw-=4 by+=2 bh-=4
ENEMY11 (up pillar):      energy 4,  flags 0  (invulnerable to all bullets)
ENEMY12 (down pillar):    energy 4,  flags 0  (invulnerable)
ENEMY13 (helmet squid):   energy 8,  flags ION|WAVE
ENEMY14 (star container): energy 4,  flags NORMAL|ION|WAVE  (always drops powerup)
ENEMY15 (saucer lower):   energy 100,flags NORMAL|ION|WAVE, fire_counter 40
ENEMY16 (saucer upper):   energy 80, flags ION|WAVE, fire_counter 20
```
After type-switch: `energy = energy * s_var.difficulty;` `score = energy*energy*1000;` `y = y;`. So difficulty scales both hp and points.

### `s_make_enemy_wave(e)`
For i<e->num: allocate slot; **call `s_make_enemy(e->enemy_type, e->y)`** (note: it allocates its own slot too — the pre-alloc `o` and the enemy created inside may differ; `o` is the externally allocated slot which is then configured). Set `o->movement_type = e->movement_type` and per type:
```
SM_STRAIGHT / SM_GO_DELAY: x = e->x + i*e->d2; vx=e->vx; vy=e->vy; (GO_DELAY also d1=e->d1, d2=e->d2)
SM_SIN_WAVE / SM_COS_WAVE: x = e->x + i*e->d2; y=e->y; vx=e->vx; vy=e->vy;
                           t = 2*i*sprite.w; d2 = e->y; d1 = e->d1;
SM_BOSS_1: x=e->x; vx=e->vx; vy=e->vy; d1=e->d1; d2=e->d2; guardian_active++;
```

---

## 14. Collision — `s_check_collision(array_a, num_a, array_b, num_b)`

Projectile/source goes in `b`, target in `a`. Double loop over alive a and (alive && !hit) b. Uses pixel-perfect `s_check_pp_collision` on full sprite bitmaps `s_data[a.image].dat` vs `s_data[b.image].dat` at integer positions (bb fields ignored).

Handled cases:
- **ENEMY hit by PLAYER_BULLET**: bullet → `image=BULLET_HIT; hit=1; y += -5 + bh/2; x += 3;`. If `a.flags & b.flags` (damage compatible): `a.energy -= b.energy; a.hit=1;` if energy≤0: compute center `(x+bx+bw/2, y+by+bh/2)`, `a.alive=0`; if boss → `guardian_active--`, `play SMPL_E_DIE`; play `SMPL_SHOOT` (vol100 freq600); spawn explosion; **powerup drop** if `rand()%100 > 85` (≈14%) OR `image==ENEMY14`; `score += a.score`; if `image==ENEMY08` (mine) spawn 4 spread enemy bullets `(vx-1,-0.5),(vx-0.5,1),(vx+0.5,-1),(vx+1,0.5)`. Else (incompatible flags) `play SMPL_HIT` (bullet bounces off, no damage).
- **PLAYER vs ENEMY**: `s_kill_player()`.
- **PLAYER vs ENEMY_BULLET**: `s_kill_player()`.
- **PLAYER vs POWERUP**: `power_gauge++`; if `power_gauge >= 6`: reset gauge to 0; if `power_level==7` (already max) `score += 1000000`; else `power_level = MIN(power_level++, 7)`; `play SMPL_HEART`. Else `play SMPL_STAR`. Remove powerup (`alive=0`). (Note: visual gauge shows 0..5 of `power_gauge`; the 6th star triggers a level-up.)

`s_kill_player()`: `alive=0`; explosion at `(x+bx+bw/2, y+by+bh/2)`; `player_wait=100`; `play SMPL_SHOOT` (vol100 freq600).

---

## 15. Powerups / Explosions creation

`s_make_powerup(x,y)`: pool `s_powerup[32]`; `type=SO_POWERUP; alive=1; vx=-0.5; vy=0; x=x-8; y=y-8; image=POWERUP; bx=by=3; bw=img.w-7; bh=img.h-7`.

`s_make_explosion(x,y)`: pool `s_explosion[32]`; `type=SO_EXPLOSION; alive=1; vx=-0.5; vy=0; x=x-16; y=y-16; image=0; energy=32; bx=by=0; bw=img.w-1; bh=img.h-1` (NB `image=0` here indexes `s_data[0]` for bb sizing but explosions draw from `s_expl_frame`).

`s_activate_sign(game_over, vy)`: `alive=1; type=SO_SIGN; d1=game_over;` choose bitmap `get_gameover_sign()`/`get_letsgo_sign()`; `x = 80 - b->w/2; y = 120; vx=0; vy=vy;` (banner enters bottom, scrolls up at vy). Sign moves via `s_update_object` (SM default) and disappears when it exits top (`y<-40 && vy<0`).

---

## 16. Explosion frame generation (`s_generate_explosions`, `s_blend_frame`)

Builds 32 32×32 bitmaps procedurally: start with `circlefill(tmp,15,15,10,31)`. For each frame i: if `i<10 && i&1` add a random circle (`x=10+rand%12, y=10+rand%12, c=rand%7+3`, filled color 44, outline 3); `s_blend_frame(tmp)` (3×3 box blur averaging 9 neighbors / 9); then copy to `s_expl_frame[i]`, mapping `c = MIN(pixel>>3, 4)`, writing only where `c>1`. Drawn via `s_blend_map` color map in TRANS mode.

---

## 17. Implementation notes for the TS port

- All `s_*` update/render functions run inside the single 50 Hz tick; the run loop is a generator yielding once after each `s_draw_frame` (mirror the existing screen-generator pattern). `cycle_count` accumulates ticks owed; drain all owed logic ticks, then render once.
- Movement trig must use the project's fixed-point helpers (`fsin/fcos`, 256/turn) to bit-match wave shapes; `ENEMY15` ring uses angle `i-6` for i in 0,32,…,224.
- `game_count` drives bg scroll; increment it per tick consistent with the rest of the engine (it is reset to 0 at run start).
- `key[KEY_SPACE]` bullet-invuln and `KEY_F12` screenshot / `KEY_ESC` pause are debug/system; ESC opens `do_pause_menu`, <0 return quits with no high-score.
- Endless loop: there is no win state; the level restarts (difficulty++) at the `enemy_type<0` row and again whenever `level_offset` wraps. Game ends only on lives==0 (game over → high score) or ESC-quit.
- Score display: `show_score` lerps toward `score` in fixed steps (100k/25k/10k/5k/1k per tick).

Files: `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/shooter.c`, `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/shooter.h`.

---

# shooter:waves

I have read both files completely. Here is the exhaustive spec.

---

# Alex 4 Shooter — Spec: Enemies, Wave Script, Movement, Bullets

This document specifies the enemy/wave/movement/bullet subsystem of the shooter bonus stage. All numbers are quoted verbatim from `shooter.c` / `shooter.h`. The fixed-point system is 16.16 with 256 units/turn for angles (`itofix`, `fixtoi`, `ftofix`, `fixtof`, `fmul`, `fsin`, `fcos`). Sprites are referenced by datafile index into `s_data` (the `a45.dat` / `A45` constants). The framebuffer is 160×120. The main loop runs at 50Hz fixed timestep; each tick the loop body in `s_run_shooter` runs once per accumulated `cycle_count`.

## 1. Data Structures

### `Tspace_object` (shooter.h:53-73)
```c
typedef struct {
    int type;          // SO_* object type
    int energy;        // hp; for explosion: countdown 32..0
    int image;         // datafile index of current sprite; for explosion: 0..31 frame
    int flags;         // SF_* damage-type flags
    int alive;         // 1 = active
    int hit;           // 1 = was hit this frame (flash / bullet-consume)
    int fire_counter;  // -1 = never fires; >0 counts down; 0 = fire now
    int score;         // points awarded on death

    // movement
    int movement_type; // SM_*
    double x, y;       // position (top-left of sprite)
    double vx, vy;     // velocity / movement params (reused per movement mode)
    int t;             // movement timer / phase accumulator
    int d1, d2;        // per-movement variable data
    int tx, ty;        // movement temporaries (BOSS_1 anchor)

    // bounding box specifics
    int bx, by, bw, bh;
} Tspace_object;
```
Note: `vx`,`vy` are doubles but several movement modes reinterpret them (e.g. SIN/COS amplitude is `vy`). `d1`,`d2` meanings differ per mode (see §6).

### `Tshooter_event` (shooter.h:101-109)
```c
typedef struct {
    int when;            // trigger time, in level_offset units
    int enemy_type;      // ENEMY?? datafile index, or -1 = restart marker
    int movement_type;   // SM_*
    int num;             // number of enemies spawned
    int x, y;            // base spawn position
    double vx, vy;       // base velocity / amplitude
    int d1, d2;          // variable data (per movement mode)
} Tshooter_event;
```

### Object types (shooter.h:30-36)
```
SO_PLAYER         1
SO_POWERUP        2
SO_ENEMY          3
SO_PLAYER_BULLET  4
SO_ENEMY_BULLET   5
SO_EXPLOSION      6
SO_SIGN           7
```

### Bullet damage flags (shooter.h:39-41)
```
SF_NORMAL  0x01
SF_ION     0x02
SF_WAVE    0x04
```

### Movement types (shooter.h:44-48)
```
SM_STRAIGHT  1
SM_GO_DELAY  2
SM_SIN_WAVE  3
SM_COS_WAVE  4
SM_BOSS_1    5
```

### Global object arrays (shooter.c:43-49)
```c
Tspace_object s_player;
Tspace_object s_powerup[32];
Tspace_object s_enemy[32];
Tspace_object s_p_bullet[32];
Tspace_object s_e_bullet[32];
Tspace_object s_explosion[32];
Tspace_object s_sign;
```

### Shooter level state (`Tshooter_data s_var`, shooter.h:77-97; init shooter.c:1420-1429)
```
level_offset = 0       // progresses the script clock
level_counter = 0      // ticks; advances level_offset when >= 80
event_counter = 0      // index into s_level[]
guardian_active = 0    // count of active SM_BOSS_1 objects (freezes script while >0)
difficulty = 1         // multiplies enemy energy/score; +1 each level restart
lives = 3
power_gauge = 0
power_level = 1
score = show_score = 0
player_wait = 0
```

## 2. THE COMPLETE LEVEL SCRIPT — `s_level[]` (shooter.c:69-236) VERBATIM

Columns: `{ when, enemy_type, movement_type, num, x, y, vx, vy, d1, d2 }`

```c
Tshooter_event s_level[] = {
//	  when	enemy		movement	  num	  x		 y	    vx	   vy     d1   d2
	{	1,	ENEMY03,	SM_SIN_WAVE,	5,	160,	20,		-0.5,  10,	  2,	24	},
	{	4,	ENEMY03,	SM_COS_WAVE,	5,	160,	75,		-0.5,  10,	  2,	24	},
	{	6,	ENEMY02,	SM_STRAIGHT,	1,	160,	10,		-0.5,   0,	  0,	0	},
	{	7,	ENEMY01,	SM_STRAIGHT,	1,	160,	75,		-0.5,   0,	  0,	0	},
	{	8,	ENEMY02,	SM_STRAIGHT,	1,	160,	40,		-0.5,   0,	  0,	0	},
	{  12,	ENEMY03,	SM_SIN_WAVE,	6,	160,	40,		-0.8,  10,	  4,	20	},
	{  14,	ENEMY07,	SM_STRAIGHT,	1,	160,	40,		-0.5,   0,	  0,	0	},
	{  16,	ENEMY02,	SM_STRAIGHT,	1,	160,	86,		-0.5,   0,	  0,	0	},
	{  16,	ENEMY05,	SM_STRAIGHT,	1,	202,	92,		-0.5,   0,	  0,	0	},
	{  17,	ENEMY06,	SM_STRAIGHT,	1,	180,	 0,		-0.5,   0,	  0,	0	},
	{  19,	ENEMY03,	SM_SIN_WAVE,	4,	160,	20,		-0.5,  10,	  2,	24	},
	{  19,	ENEMY03,	SM_SIN_WAVE,	4,	160,	75,		-0.5,  10,	  2,	24	},
	{  21,	ENEMY05,	SM_STRAIGHT,	1,	160,	92,		-0.5,   0,	  0,	0	},
	{  22,	ENEMY07,	SM_GO_DELAY,	1,	160,	80,		-1,	    0,	100,   100	},
	{  24,	ENEMY03,	SM_SIN_WAVE,	6,	160,	40,		-0.5,  25,	  4,	20	},
	{  27,	ENEMY01,	SM_STRAIGHT,	1,	160,	10,		-0.5,   0,	  0,	0	},
	{  28,	ENEMY02,	SM_STRAIGHT,	1,	160,	75,		-0.5,   0,	  0,	0	},
	{  29,	ENEMY01,	SM_STRAIGHT,	1,	160,	40,		-0.5,   0,	  0,	0	},
	{  30,	ENEMY02,	SM_STRAIGHT,	1,	160,	70,		-0.5,   0,	  0,	0	},
	{  31,	ENEMY02,	SM_STRAIGHT,	1,	160,	 5,		-0.5,   0,	  0,	0	},
	{  32,	ENEMY01,	SM_STRAIGHT,	1,	160,	45,		-0.5,   0,	  0,	0	},
	{  33,	ENEMY02,	SM_STRAIGHT,	1,	200,	75,		-0.5,   0,	  0,	0	},

	{  36,	ENEMY03,	SM_SIN_WAVE,	8,	160,	50,		-0.5,  40,	  1,	32	},
	{  36,	ENEMY03,	SM_SIN_WAVE,	8,	176,	50,		-0.5, -40,	  1,	32	},
	{  45,	ENEMY06,	SM_STRAIGHT,	1,	160,	 0,		-0.5,   0,	  0,	0	},
	{  45,	ENEMY05,	SM_STRAIGHT,	1,	160,	92,		-0.5,   0,	  0,	0	},
	{  47,	ENEMY03,	SM_SIN_WAVE,	8,	160,	50,		-0.5, -40,	  1,	32	},
	{  55,	ENEMY06,	SM_STRAIGHT,	1,	160,	 0,		-0.5,   0,	  0,	0	},
	{  55,	ENEMY05,	SM_STRAIGHT,	1,	160,	92,		-0.5,   0,	  0,	0	},
	{  56,	ENEMY06,	SM_STRAIGHT,	1,	160,	 0,		-0.5,   0,	  0,	0	},
	{  56,	ENEMY05,	SM_STRAIGHT,	1,	160,	92,		-0.5,   0,	  0,	0	},
	{  57,	ENEMY06,	SM_STRAIGHT,	1,	160,	 0,		-0.5,   0,	  0,	0	},
	{  57,	ENEMY05,	SM_STRAIGHT,	1,	160,	92,		-0.5,   0,	  0,	0	},
	{  62,	ENEMY07,	SM_GO_DELAY,	1,	160,	40,		-1,	    0,	 60,   100	},
	{  63,	ENEMY07,	SM_GO_DELAY,	1,	160,	60,		-1,	    0,	100,   100	},
	{  64,	ENEMY07,	SM_GO_DELAY,	1,	160,	20,		-1,	    0,	 80,   100	},
	{  66,	ENEMY14,	SM_SIN_WAVE,	1,	160,    40,		-0.5,  10,	  4,	0	},
	{  68,	ENEMY01,	SM_STRAIGHT,	1,	160,	50,		-0.5,   0,	  0,	0	},
	{  69,	ENEMY02,	SM_STRAIGHT,	1,	160,	10,		-0.5,   0,	  0,	0	},
	{  70,	ENEMY01,	SM_STRAIGHT,	1,	160,	80,		-0.5,   0,	  0,	0	},
	{  70,	ENEMY06,	SM_STRAIGHT,	1,	160,	 0,		-0.5,   0,	  0,	0	},
	{  71,	ENEMY02,	SM_STRAIGHT,	1,	160,	60,		-0.5,   0,	  0,	0	},
	{  72,	ENEMY02,	SM_STRAIGHT,	1,	160,    -5,		-0.5,   0,	  0,	0	},
	{  73,	ENEMY01,	SM_STRAIGHT,	1,	190,	50,		-0.5,   0,	  0,	0	},
	{  73,	ENEMY05,	SM_STRAIGHT,	1,	160,	92,		-0.5,   0,	  0,	0	},
	{  77,	ENEMY03,	SM_SIN_WAVE,	8,	160,	50,		-0.5,  30,	  2,	32	},
	{  77,	ENEMY03,	SM_SIN_WAVE,	8,	176,	50,		-0.5, -30,	  2,	32	},

	{  84,	ENEMY09,	SM_STRAIGHT,	1,	 60,	150,	 0,    -1,	  0,	0	},
	{  84,	ENEMY09,	SM_STRAIGHT,	1,	 80,	140,	 0,    -0.5,  0,	0	},
	{  84,	ENEMY09,	SM_STRAIGHT,	1,	100,	170,	 0,    -1,	  0,	0	},
	{  84,	ENEMY09,	SM_STRAIGHT,	1,	120,	130,	 0,    -1,	  0,	0	},
	{  84,	ENEMY09,	SM_STRAIGHT,	1,	 70,	120,	 0,    -1,	  0,	0	},
	{  84,	ENEMY09,	SM_STRAIGHT,	1,	110,	160,	 0,    -1,	  0,	0	},
	{  85,	ENEMY09,	SM_STRAIGHT,	1,	 65,	150,	 0,    -0.5,  0,	0	},
	{  85,	ENEMY09,	SM_STRAIGHT,	1,	 85,	170,	 0,    -1,	  0,	0	},
	{  85,	ENEMY09,	SM_STRAIGHT,	1,	105,	140,	 0,    -1,	  0,	0	},
	{  85,	ENEMY09,	SM_STRAIGHT,	1,	125,	120,	 0,    -1,	  0,	0	},
	{  85,	ENEMY09,	SM_STRAIGHT,	1,	 20,	160,	 0,    -0.5,  0,	0	},
	{  86,	ENEMY09,	SM_STRAIGHT,	1,	 75,	130,	 0,    -1,	  0,	0	},
	{  86,	ENEMY09,	SM_STRAIGHT,	1,	115,	160,	 0,    -1,	  0,	0	},

	{  88,	ENEMY07,	SM_GO_DELAY,	1,	160,	40,		-1,	    0,	 60,   100	},
	{  89,	ENEMY07,	SM_GO_DELAY,	1,	160,	60,		-1,	    0,	100,   100	},
	{  90,	ENEMY07,	SM_GO_DELAY,	1,	160,	20,		-1,	    0,	 80,   100	},
	{  92,	ENEMY07,	SM_GO_DELAY,	1,	160,	20,		-1,	    0,	 60,   100	},
	{  93,	ENEMY07,	SM_GO_DELAY,	1,	160,	60,		-1,	    0,	100,   100	},
	{  94,	ENEMY07,	SM_GO_DELAY,	1,	160,	40,		-1,	    0,	 80,   100	},
	{  95,	ENEMY07,	SM_GO_DELAY,	1,	160,	55,		-1,	    0,	 65,   100	},
	{  96,	ENEMY07,	SM_GO_DELAY,	1,	160,	45,		-1,	    0,	100,   100	},
	{  97,	ENEMY07,	SM_GO_DELAY,	1,	160,	25,		-1,	    0,	 80,   100	},
	{  98,	ENEMY07,	SM_GO_DELAY,	1,	160,	50,		-1,	    0,	 55,   100	},
	{  99,	ENEMY07,	SM_GO_DELAY,	1,	160,	15,		-1,	    0,	110,   100	},
	{ 100,	ENEMY07,	SM_GO_DELAY,	1,	160,	70,		-1,	    0,	 80,   100	},
	{ 101,	ENEMY04,	SM_GO_DELAY,	1,	160,	20,		-1,	    0,	100,   150	},

	{ 105,	ENEMY12,	SM_STRAIGHT,	1,	160,   -53,		-0.5,   0,	  0,	0	},
	{ 105,	ENEMY11,	SM_STRAIGHT,	1,	160,	73,		-0.5,   0,	  0,	0	},
	{ 105,	ENEMY07,	SM_GO_DELAY,	1,	200,	45,		-1,	    0,	 80,   100	},
	{ 107,	ENEMY12,	SM_STRAIGHT,	1,	162,   -20,		-0.5,   0,	  0,	0	},
	{ 109,	ENEMY11,	SM_STRAIGHT,	1,	170,    30,		-0.5,   0,	  0,	0	},
	{ 111,	ENEMY12,	SM_STRAIGHT,	1,	162,   -25,		-0.5,   0,	  0,	0	},
	{ 111,	ENEMY14,	SM_STRAIGHT,	1,	160,    80,		-0.5,   0,	  0,	0	},
	{ 113,	ENEMY11,	SM_STRAIGHT,	1,	160,    35,		-0.5,   0,	  0,	0	},
	{ 115,	ENEMY12,	SM_STRAIGHT,	1,	170,   -15,		-0.5,   0,	  0,	0	},
	{ 117,	ENEMY11,	SM_STRAIGHT,	1,	162,    25,		-0.5,   0,	  0,	0	},
	{ 117,	ENEMY14,	SM_STRAIGHT,	1,	160,     8,		-0.5,   0,	  0,	0	},
	{ 119,	ENEMY12,	SM_SIN_WAVE,	1,	160,   -60,		-0.5,   20,	  2,	0	},
	{ 119,	ENEMY11,	SM_SIN_WAVE,	1,	160,	80,		-0.5,   20,	  2,	0	},
	{ 121,	ENEMY12,	SM_SIN_WAVE,	1,	160,   -40,		-0.5,   20,	  1,	0	},
	{ 121,	ENEMY11,	SM_SIN_WAVE,	1,	160,   100,		-0.5,   20,	  1,	0	},
	{ 123,	ENEMY12,	SM_SIN_WAVE,	1,	160,   -80,		-0.5,   15,	  2,	0	},
	{ 123,	ENEMY11,	SM_SIN_WAVE,	1,	160,	60,		-0.5,   15,	  2,	0	},
	{ 125,	ENEMY12,	SM_STRAIGHT,	1,	160,   -53,		-0.5,   0,	  0,	0	},
	{ 125,	ENEMY11,	SM_STRAIGHT,	1,	160,	73,		-0.5,   0,	  0,	0	},

	{ 128,	ENEMY13,	SM_SIN_WAVE,	5,	160,	20,		-0.8,  10,	  2,	32	},
	{ 129,	ENEMY13,	SM_COS_WAVE,	5,	160,	75,		-0.5,  10,	  2,	32	},
	{ 131,	ENEMY07,	SM_GO_DELAY,	1,	200,	45,		-1,	    0,	 80,   100	},
	{ 133,	ENEMY13,	SM_COS_WAVE,	5,	160,	75,		-0.5,   5,	  3,	32	},
	{ 135,	ENEMY13,	SM_SIN_WAVE,	5,	160,	20,		-0.8,  15,	  1,	32	},

	{ 139,	ENEMY08,	SM_SIN_WAVE,	1,	160,	20,		-0.5,   5,	  1,	0	},
	{ 140,	ENEMY08,	SM_COS_WAVE,	1,	190,	60,		-0.5,   4,	  3,	0	},
	{ 140,	ENEMY08,	SM_SIN_WAVE,	1,	160,	40,		-0.5,   6,	  2,	0	},
	{ 142,	ENEMY08,	SM_COS_WAVE,	1,	160,	80,		-0.5,   3,	  4,	0	},
	{ 143,	ENEMY08,	SM_COS_WAVE,	1,	160,	70,		-0.5,   5,	  1,	0	},
	{ 143,	ENEMY08,	SM_COS_WAVE,	1,	190,	20,		-0.5,   2,	  4,	0	},
	{ 144,	ENEMY08,	SM_COS_WAVE,	1,	160,	60,		-0.5,   3,	  3,	0	},
	{ 144,	ENEMY08,	SM_SIN_WAVE,	1,	190,	30,		-0.5,   4,	  2,	0	},

	{ 146,	ENEMY03,	SM_SIN_WAVE,	4,	160,	20,		-0.5,  10,	  2,	24	},
	{ 146,	ENEMY03,	SM_SIN_WAVE,	4,	160,	75,		-0.5,  10,	  2,	24	},

	{ 149,	ENEMY08,	SM_SIN_WAVE,	1,	160,	60,		-0.5,   5,	  1,	0	},
	{ 150,	ENEMY08,	SM_COS_WAVE,	1,	190,	20,		-0.5,   4,	  3,	0	},
	{ 150,	ENEMY08,	SM_SIN_WAVE,	1,	160,	80,		-0.5,   6,	  2,	0	},
	{ 152,	ENEMY08,	SM_COS_WAVE,	1,	160,	40,		-0.5,   3,	  4,	0	},
	{ 153,	ENEMY08,	SM_COS_WAVE,	1,	160,	20,		-0.5,   5,	  1,	0	},
	{ 153,	ENEMY08,	SM_COS_WAVE,	1,	190,	70,		-0.5,   2,	  4,	0	},
	{ 154,	ENEMY08,	SM_COS_WAVE,	1,	160,	30,		-0.5,   3,	  3,	0	},
	{ 154,	ENEMY08,	SM_SIN_WAVE,	1,	190,	60,		-0.5,   4,	  2,	0	},

	{ 156,	ENEMY12,	SM_SIN_WAVE,	1,	160,   -50,		-0.5,   12,	  2,	0	},
	{ 156,	ENEMY11,	SM_SIN_WAVE,	1,	160,	70,		-0.5,  -12,	  2,	0	},
	{ 157,	ENEMY12,	SM_SIN_WAVE,	1,	190,   -40,		-0.5,   12,	  2,	0	},
	{ 157,	ENEMY11,	SM_SIN_WAVE,	1,	190,	80,		-0.5,  -12,	  2,	0	},
	{ 158,	ENEMY12,	SM_SIN_WAVE,	1,	210,   -60,		-0.5,   12,	  3,	0	},
	{ 158,	ENEMY11,	SM_SIN_WAVE,	1,	210,	60,		-0.5,  -12,	  3,	0	},

	{ 159,	ENEMY12,	SM_SIN_WAVE,   10,	190,   -60,		-0.5,   20,	  0,	24	},
	{ 159,	ENEMY11,	SM_SIN_WAVE,   10,	190,	80,		-0.5,   20,	  0,	24	},
	{ 165,	ENEMY12,	SM_SIN_WAVE,	1,	210,   -40,		-0.5,   12,	  3,	0	},
	{ 165,	ENEMY11,	SM_SIN_WAVE,	1,	210,	80,		-0.5,  -12,	  3,	0	},

	{ 170,	ENEMY09,	SM_STRAIGHT,	1,	 60,	150,	 0,    -1,	  0,	0	},
	{ 170,	ENEMY09,	SM_STRAIGHT,	1,	 80,	140,	 0,    -0.5,  0,	0	},
	{ 170,	ENEMY09,	SM_STRAIGHT,	1,	100,	170,	 0,    -1,	  0,	0	},
	{ 171,	ENEMY09,	SM_STRAIGHT,	1,	120,	130,	 0,    -1,	  0,	0	},
	{ 171,	ENEMY09,	SM_STRAIGHT,	1,	 70,	120,	 0,    -1,	  0,	0	},
	{ 171,	ENEMY09,	SM_STRAIGHT,	1,	110,	160,	 0,    -1,	  0,	0	},
	{ 172,	ENEMY09,	SM_STRAIGHT,	1,	 65,	150,	 0,    -0.5,  0,	0	},
	{ 172,	ENEMY09,	SM_STRAIGHT,	1,	 85,	170,	 0,    -1,	  0,	0	},
	{ 173,	ENEMY09,	SM_STRAIGHT,	1,	105,	140,	 0,    -1,	  0,	0	},
	{ 173,	ENEMY09,	SM_STRAIGHT,	1,	125,	120,	 0,    -1,	  0,	0	},
	{ 173,	ENEMY09,	SM_STRAIGHT,	1,	 20,	160,	 0,    -0.5,  0,	0	},
	{ 174,  ENEMY09,	SM_STRAIGHT,	1,	 75,	130,	 0,    -1,	  0,	0	},
	{ 174,	ENEMY09,	SM_STRAIGHT,	1,	115,	160,	 0,    -1,	  0,	0	},

	{ 176,	ENEMY07,	SM_GO_DELAY,	1,	160,	45,		-1,	    0,	100,   100	},
	{ 177,	ENEMY07,	SM_GO_DELAY,	1,	160,	25,		-1,	    0,	 80,   100	},
	{ 178,	ENEMY07,	SM_GO_DELAY,	1,	160,	50,		-1,	    0,	 55,   100	},
	{ 179,	ENEMY07,	SM_GO_DELAY,	1,	160,	15,		-1,	    0,	110,   100	},
	{ 180,	ENEMY07,	SM_GO_DELAY,	1,	160,	70,		-1,	    0,	 80,   100	},
	{ 181,	ENEMY07,	SM_GO_DELAY,	1,	160,	20,		-1,	    0,	100,    80	},
	{ 182,	ENEMY04,	SM_GO_DELAY,	1,	160,	25,		-1,	    0,	130,   150	},

	// boss 1
	{ 188,	ENEMY15,	SM_BOSS_1  ,	1,	160,	42,		-0.5,  20,	 90,	0	},
	{ 188,	ENEMY16,	SM_BOSS_1  ,	1,	173,	20,		-0.5,  20,	103,	0	},

	// restart
	{ 189,	-1,			0,				0,	  0,	 0,		 0,		0,	  0,	0	},
	{9999,	0,			0,				0,	  0,	 0,		 0,		0,	  0,	0	}
};
```

Notes on the two sentinels:
- `when=189, enemy_type=-1`: the **restart marker**. When reached, the script wraps (`event_counter=0`, `level_offset=0`, `difficulty++`). See §8.
- `when=9999`: never reached because the restart fires first at 189; it is a guard so the `while(s_level[...].when == level_offset)` loop terminates.

## 3. Script clock / event dispatch (`s_run_shooter`, shooter.c:1184-1202)

Per logic tick:
```c
if (!s_var.guardian_active)         // boss freezes the clock
    s_var.level_counter ++;

if (s_var.level_counter >= 80) {
    s_var.level_counter = 0;
    while (s_level[s_var.event_counter].when == s_var.level_offset) {
        if (s_level[s_var.event_counter].enemy_type < 0) {  // restart marker
            s_var.event_counter = 0;
            s_var.level_offset  = 0;
            s_var.difficulty ++;
        }
        else {
            s_make_enemy_wave(&s_level[s_var.event_counter]);
            s_var.event_counter ++;
        }
    }
    s_var.level_offset ++;
}
```
Semantics:
- `level_offset` is incremented once every time `level_counter` reaches 80 (i.e. every 80 logic ticks = 1.6 s at 50Hz), **unless** a boss is active (`guardian_active != 0`), which halts `level_counter` and thus the whole script.
- On each `level_offset` step, ALL events whose `when == level_offset` are dispatched (multiple events may share a `when`, e.g. the paired SIN/COS waves and the boss pair at 188).
- `when` values therefore are integer time slots; the `when` field is the schedule key, not a tick count directly. Effective spawn time of an event = `when * 80` logic ticks (modulo boss freezes and death rewinds).

## 4. Spawning a wave — `s_make_enemy_wave` (shooter.c:753-804)

```c
void s_make_enemy_wave(Tshooter_event *e) {
    int i;
    Tspace_object *o;

    for (i = 0; i < e->num; i ++) {
        o = s_get_free_object(s_enemy, 32);
        if (o != NULL) {
            s_make_enemy(e->enemy_type, e->y);
            o->movement_type = e->movement_type;
            switch (o->movement_type) {
                case SM_STRAIGHT:
                    o->x  = e->x + i * e->d2;
                    o->vx = e->vx;
                    o->vy = e->vy;
                    break;
                case SM_GO_DELAY:
                    o->x  = e->x + i * e->d2;
                    o->vx = e->vx;
                    o->vy = e->vy;
                    o->d1 = e->d1;
                    o->d2 = e->d2;
                    break;
                case SM_SIN_WAVE:
                    o->x  = e->x + i * e->d2;
                    o->y  = e->y;
                    o->vx = e->vx;
                    o->vy = e->vy;
                    o->t  = 2 * i * ((BITMAP *)s_data[o->image].dat)->w;
                    o->d2 = e->y;
                    o->d1 = e->d1;
                    break;
                case SM_COS_WAVE:
                    o->x  = e->x + i * e->d2;
                    o->y  = e->y;
                    o->vx = e->vx;
                    o->vy = e->vy;
                    o->t  = 2 * i * ((BITMAP *)s_data[o->image].dat)->w;
                    o->d2 = e->y;
                    o->d1 = e->d1;
                    break;
                case SM_BOSS_1:
                    o->x  = e->x;
                    o->vx = e->vx;
                    o->vy = e->vy;
                    o->d1 = e->d1;
                    o->d2 = e->d2;
                    s_var.guardian_active ++;
                    break;
            }
        }
    }
}
```

### CRITICAL aliasing detail (faithful port required)
`s_make_enemy_wave` first grabs a free slot pointer `o` via `s_get_free_object`. It then calls `s_make_enemy(e->enemy_type, e->y)` which **independently** calls `s_get_free_object` again. Because the first `o` slot has not yet had `alive` set, `s_make_enemy`'s own `s_get_free_object` returns the **same** slot (the first `alive==0` entry). So `s_make_enemy` fully initializes that slot (sets `alive=1`, image, bb, energy, vx, vy, fire_counter, etc.), and `o` points to it. After `s_make_enemy` returns, `s_make_enemy_wave` overwrites `movement_type`, `x`, and the movement-specific fields. The return value of `s_make_enemy` is discarded.

Per-enemy spawn for index `i` in `0..num-1`:
- `x` base = `e->x + i * e->d2` (for STRAIGHT/GO_DELAY/SIN/COS). For BOSS_1, `x = e->x` (no per-index offset).
- For SIN/COS waves: `d2` is **repurposed** from the event's `d2` to `e->y` (the wave vertical center), and the phase `t` is staggered per index: `t = 2 * i * sprite_width`. `d1` carries the event's `d1` (phase step).
- For STRAIGHT/GO_DELAY: `d2` keeps the event's `d2` (used as the per-index X spacing in the spawn formula AND, for GO_DELAY, as the delay countdown — see §6.2). Note GO_DELAY copies `e->d2` into `o->d2`, and also uses `e->d2` in `o->x = e->x + i*e->d2`; in the script all GO_DELAY events have `num=1` so `i=0` and the X-offset term is 0.

`s_make_enemy(type, y)` sets `o->y = y` at the end (shooter.c:745), but for SIN/COS the wave code re-sets `o->y = e->y` (same value). `s_make_enemy` also forces `o->x = 160` (shooter.c:648) and `o->vx = -0.5` (shooter.c:646), which the wave code then overwrites.

## 5. Enemy construction — `s_make_enemy` (shooter.c:639-749)

Base setup (all enemies):
```c
o->type = SO_ENEMY;
o->alive = 1;
o->vx = -0.5;
o->vy = 0;
o->x = 160;
o->image = type;
o->fire_counter = -1;
o->bx = o->by = 0;
o->bw = sprite_w - 1;
o->bh = sprite_h - 1;
```
Per-type overrides (`switch(type)`), then common tail.

| type | comment | energy | flags | fire_counter | bb adjust |
|---|---|---|---|---|---|
| ENEMY01 | small asteroid | 20 | SF_WAVE | -1 | — |
| ENEMY02 | big asteroid | 30 | SF_WAVE | -1 | — |
| ENEMY03 | squid | 3 | SF_NORMAL\|SF_ION\|SF_WAVE | -1 | — |
| ENEMY04 | space thug | 16 | SF_ION\|SF_WAVE | 20 | bx+=5; bw-=5 |
| ENEMY05 | up shooter | 6 | SF_NORMAL\|SF_ION\|SF_WAVE | 20 | — |
| ENEMY06 | down shooter | 6 | SF_NORMAL\|SF_ION\|SF_WAVE | 20 | — |
| ENEMY07 | single shooter | 10 | SF_NORMAL\|SF_ION\|SF_WAVE | 20 | bx+=5; bw-=5 |
| ENEMY08 | mine | 12 | SF_ION\|SF_WAVE | -1 | bx+=3; bw-=6; by+=3; bh-=6 |
| ENEMY09 | up rocket (^) | 4 | SF_NORMAL\|SF_ION\|SF_WAVE | -1 | bx+=2; bw-=4; by+=2; bh-=4 |
| ENEMY10 | down rocket (v) | 4 | SF_NORMAL\|SF_ION\|SF_WAVE | -1 | bx+=2; bw-=4; by+=2; bh-=4 |
| ENEMY11 | up pillar (^) | 4 | 0 | -1 | — |
| ENEMY12 | down pillar (v) | 4 | 0 | -1 | — |
| ENEMY13 | helmet squid | 8 | SF_ION\|SF_WAVE | -1 | — |
| ENEMY14 | star container | 4 | SF_NORMAL\|SF_ION\|SF_WAVE | -1 | — |
| ENEMY15 | saucer lower | 100 | SF_NORMAL\|SF_ION\|SF_WAVE | 40 | — |
| ENEMY16 | saucer upper | 80 | SF_ION\|SF_WAVE | 20 | — |

ENEMY10 is never used by the script. ENEMY11/ENEMY12 have `flags = 0`, meaning they are **invulnerable to all bullets** (a bullet's `(a.flags & b.flags)` is always 0); they can only kill the player by collision and they leave the screen on their own.

Common tail (shooter.c:743-745):
```c
o->energy = o->energy * s_var.difficulty;   // scale hp by difficulty
o->score  = o->energy * o->energy * 1000;   // score = (scaled energy)^2 * 1000
o->y      = y;
```
So `score` uses the difficulty-scaled energy: e.g. ENEMY15 at difficulty 1 = energy 100, score = 100*100*1000 = 10,000,000.

`s_get_free_object` (shooter.c:447-458) returns the first slot with `alive==0` (linear scan, max 32). On allocation it resets `hit=0`, `fire_counter=-1`, `movement_type=0`. Returns NULL if full.

## 6. Per-object update — `s_update_object` (shooter.c:484-589)

Called every logic tick for every alive enemy, player bullet, enemy bullet, powerup, explosion, and the sign (see `s_run_shooter` loop, shooter.c:1161-1176). Powerups have `movement_type==0` → hit the `default` branch (pure straight movement). Bullets are created with `movement_type==0` (reset by `s_get_free_object`) → also `default` branch. The sign is updated via `s_update_object` too (movement_type 0 → default straight, vy carries its scroll velocity).

### 6.0 Movement switch
```c
switch (o->movement_type) {
```

#### 6.1 SM_STRAIGHT (1)
```c
o->x += o->vx;
o->y += o->vy;
```

#### 6.2 SM_GO_DELAY (2)
```c
if (o->x > o->d1 || o->d2 == 0) {
    o->x += o->vx;
    o->y += o->vy;
}
else {
    o->d2 --;
}
```
Behavior: the object moves normally while `x > d1`. Once `x` reaches/passes the threshold `d1`, it **stops and holds**, decrementing `d2` (a wait counter) each tick. When `d2` hits 0, the `o->d2 == 0` condition becomes true and movement resumes. So `d1` = X position to pause at; `d2` = number of ticks to pause. (All script GO_DELAY enemies are ENEMY07/ENEMY04 shooters; they pause mid-screen to fire, then continue left.)

#### 6.3 SM_SIN_WAVE (3)
```c
o->x += o->vx;
o->y = o->d2 + fixtoi( fmul( ftofix(o->vy), fsin( itofix(o->t) ) ) );
o->t += o->d1;
```
- `d2` = vertical center (set to `e->y` at spawn).
- `vy` = amplitude (note: NOT a velocity here; it is the sine amplitude, can be negative to invert phase).
- `t` = phase, advanced by `d1` each tick; initial phase staggered per wave index (`2*i*sprite_w`).
- `fsin` takes a fixed-point angle where 256 (`itofix(256)`) = one full turn; `itofix(o->t)` converts the integer phase to fixed angle, so each unit of `t` is 1/256 turn.
- `y = center + amplitude * sin(t)`.

#### 6.4 SM_COS_WAVE (4)
```c
o->x += o->vx;
o->y = o->d2 + fixtoi( fmul( ftofix(o->vy), fcos( itofix(o->t) ) ) );
o->t += o->d1;
```
Identical to SIN_WAVE but with `fcos`. `y = center + amplitude * cos(t)`.

#### 6.5 SM_BOSS_1 (5)
```c
if (o->x > o->d1) {                 // approach phase: slide left to x == d1
    o->x += o->vx;                  // vx is negative (-0.5) → moves left
    o->t  = 0;
    o->ty = o->y;                   // latch anchor Y
    o->tx = o->x;                   // latch anchor X (updates each approach tick)
}
else {                              // hover/attack phase
    o->y = o->ty + fixtoi( fmul( ftofix(o->vy), fsin( itofix(o->t) ) ) );
    o->x = o->tx - fixtoi( 10 * fsin( itofix(o->t >> 1) ) );
    o->t ++;
}
```
- Approach: boss enters from `x = e->x` (160 / 173) moving left at `vx` until `x <= d1` (90 for ENEMY15, 103 for ENEMY16). During approach `t` is reset to 0 and `tx/ty` track current position (so when the threshold is crossed, `tx`/`ty` hold the final anchor).
- Hover: figure-eight-ish bob. Vertical oscillation `y = ty + vy * sin(t)` with amplitude `vy = 20` and step 1 per tick. Horizontal oscillation `x = tx - 10 * sin(t/2)` (note `o->t >> 1` halves the angular rate so horizontal period is twice vertical). The `10 * fsin(...)` is `int * fixed` arithmetic; `fixtoi` truncates.
- `guardian_active`: incremented once per boss object at spawn (§4); decremented when a boss dies (collision code, shooter.c:854) or when a boss leaves the screen (shooter.c:535-537). The script clock stays frozen until `guardian_active` returns to 0 (both saucer halves gone).

#### 6.6 default (powerups, bullets, sign)
```c
o->x += o->vx;
o->y += o->vy;
```

### 6.7 Off-screen culling (shooter.c:530-533)
```c
if      (o->x > 160 && o->vx > 0) o->alive = 0;
else if (o->y > 120 && o->vy > 0) o->alive = 0;
else if (o->x < -40 && o->vx < 0) o->alive = 0;
else if (o->y < -40 && o->vy < 0) o->alive = 0;
```
Object is despawned only when it exits in the direction it is moving. (Enemies enter from the right at x=160 moving left, vx<0, so they don't immediately cull. ENEMY09 rockets spawn at y=120..170 with vy<0 moving up.)

### 6.8 Boss leave-screen guardian decrement (shooter.c:535-537)
```c
if (o->alive == 0 && o->movement_type == SM_BOSS_1) {
    s_var.guardian_active --;
}
```

### 6.9 Hit handling (shooter.c:540-545)
```c
if (o->hit) {
    o->hit = 0;
    if (o->type == SO_PLAYER_BULLET) {
        o->alive = 0;
    }
}
```
`hit` is set by the collision routine; cleared here. A player bullet that registered a hit is removed on the next update tick (after the collision code already swapped its image to BULLET_HIT). Enemies that were hit just have their `hit` flag cleared here (it was used by `s_draw_object` to draw a white-flash via `draw_character(...,4)` — shooter.c:344).

### 6.10 Firing (shooter.c:548-580)
```c
if (o->fire_counter > 0) {
    o->fire_counter --;
}
else if (o->fire_counter == 0) {
    o->fire_counter = 100 + rand()%50;     // default cooldown reload
    ... per-image firing pattern ...
}
```
`fire_counter == -1` → never fires (the `> 0` and `== 0` branches both skip). Otherwise it counts down to 0, fires, and reloads to `100 + rand()%50` (i.e. 100..149 ticks), except ENEMY15 which overrides its reload.

Firing patterns by `image`:

- **ENEMY07** (single shooter):
  ```c
  s_make_enemy_bullet((int)o->x, (int)o->y + o->bh/2 + 2, -1.8, 0);
  ```
  One bullet, straight left, fast.

- **ENEMY04** (space thug): 3-way spread
  ```c
  s_make_enemy_bullet((int)o->x, (int)o->y + o->bh/2,     -1.5, -0.3);
  s_make_enemy_bullet((int)o->x, (int)o->y + o->bh/2 + 2, -1.8,  0);
  s_make_enemy_bullet((int)o->x, (int)o->y + o->bh/2 + 4, -1.5,  0.3);
  ```

- **ENEMY05** (up shooter):
  ```c
  s_make_enemy_bullet((int)o->x + o->bw/2, (int)o->y, -0.5, -1.8);
  ```
  Fires upward-left from top center.

- **ENEMY06** (down shooter):
  ```c
  s_make_enemy_bullet((int)o->x + o->bw/2, (int)o->y + o->bh, -0.5, 1.8);
  ```
  Fires downward-left from bottom center.

- **ENEMY16** (saucer upper): 3-way spread from a fixed muzzle
  ```c
  s_make_enemy_bullet((int)o->x - 3, (int)o->y + o->bh - 16, -0.9, -0.5);
  s_make_enemy_bullet((int)o->x - 3, (int)o->y + o->bh - 16, -1.2,  0.0);
  s_make_enemy_bullet((int)o->x - 3, (int)o->y + o->bh - 16, -0.9,  0.5);
  ```

- **ENEMY15** (saucer lower): radial burst
  ```c
  int i;
  for (i = 0; i < 256; i += 32)
      s_make_enemy_bullet((int)o->x + o->bw/2, (int)o->y + o->bh,
          fixtof(1 * fcos(itofix(i - 6))),
          fixtof(1 * fsin(itofix(i - 6))));
  o->fire_counter = 200 + rand()%50;       // longer reload override
  ```
  8 bullets evenly around the circle (angles 0..224 step 32, in 256/turn units), each offset by `-6` units, unit speed (`1 * cos/sin`). After firing, reload is `200..249` (overrides the default 100..149 set above). Muzzle = bottom center.

### 6.11 Explosion update (shooter.c:583-587)
```c
if (o->type == SO_EXPLOSION) {
    o->image ++;        // advance frame (0..31 into s_expl_frame[])
    o->energy --;       // started at 32
    if (o->energy <= 0) o->alive = 0;
}
```
Explosion lives 32 ticks, frame index = `image` (0→31). It also moves via the `default` branch each tick (`vx=-0.5`, set in `s_make_explosion`). Rendering: 3 expanding circles + a blended sprite frame (shooter.c:346-352), radius scaling `c = (energy+8)>>3`.

## 7. Bullets

### 7.1 Enemy bullet — `s_make_enemy_bullet(x, y, vx, vy)` (shooter.c:462-481)
```c
bullet->type   = SO_ENEMY_BULLET;
bullet->alive  = 1;
bullet->vx     = vx;
bullet->vy     = vy;
bullet->image  = BULLET04;
bullet->flags  = SF_NORMAL;
bullet->energy = 1;
bullet->bx = bullet->by = 2;
bullet->bw = sprite_w - 5;
bullet->bh = sprite_h - 5;
bullet->x  = x - bullet->bw/2;   // centered on (x,y)
bullet->y  = y - bullet->bh/2;
```
`movement_type` left at 0 (from `s_get_free_object`) → moves straight via `default`. Allocated from `s_e_bullet[32]`; if pool full, silently dropped (NULL).

### 7.2 Player bullet — `s_make_player_bullet(type)` (shooter.c:926-991)
Allocated from `s_p_bullet[32]`. Common: `type=SO_PLAYER_BULLET`, `alive=1`, `bx=by=0`, `bw=sprite_w-1`, `bh=sprite_h-1`, spawn at `x = s_player.x + 6`, `y = s_player.y + 20 - bh/2`.

| type | image | flags | vx | vy | energy |
|---|---|---|---|---|---|
| BULLET01 | BULLET01 | SF_NORMAL | 3 | 0 | 1 |
| BULLET05 | BULLET05 | SF_NORMAL | 2 | -1.5 | 1 |
| BULLET06 | BULLET06 | SF_NORMAL | 2 | 1.5 | 1 |
| BULLET02 | BULLET02 | SF_ION | 3 | 0 | 2 |
| BULLET07 | BULLET07 | SF_ION | 2 | -2 | 2 |
| BULLET08 | BULLET08 | SF_ION | 2 | 2 | 2 |
| BULLET03 | BULLET03 | SF_WAVE | 3 | 0 | 3 |

Player firing by `power_level` (shooter.c:1008-1039), `shoot_delay=20` after firing, fired while fire/jump held:
- 1: BULLET01
- 2: BULLET02
- 3: BULLET02 + BULLET06
- 4: BULLET02 + BULLET05 + BULLET06
- 5: BULLET03 + BULLET05 + BULLET06
- 6: BULLET03 + BULLET05 + BULLET08
- 7+ (default): BULLET03 + BULLET07 + BULLET08

## 8. Collision & damage — `s_check_collision` (shooter.c:821-922)

Pixel-perfect (PPCOL) via `s_check_pp_collision` (bb pre-test then per-pixel transparent-color test, shooter.c:246-305). Called each tick (shooter.c:1179-1182):
```c
s_check_collision(s_enemy, 32, s_p_bullet, 32);   // enemies vs player bullets
s_check_collision(&s_player, 1, s_powerup, 32);   // player vs powerups
if (!key[KEY_SPACE]) s_check_collision(&s_player, 1, s_e_bullet, 32);  // player vs enemy bullets (SPACE = invuln debug)
s_check_collision(&s_player, 1, s_enemy, 32);     // player vs enemies
```
Projectile in `array_b`, target in `array_a`. Skips `array_b[b].hit` already set.

### 8.1 Enemy hit by player bullet (shooter.c:834-885)
```c
array_b[b].image = BULLET_HIT;        // bullet becomes hit sprite
array_b[b].hit   = 1;                 // consumed next update
array_b[b].y += -5 + array_b[b].bh/2;
array_b[b].x += 3;

if (array_a[a].flags & array_b[b].flags) {   // damage only if flag types overlap
    array_a[a].energy -= array_b[b].energy;
    array_a[a].hit = 1;                       // flash
    if (array_a[a].energy <= 0) {
        // death
        if (movement_type == SM_BOSS_1) { guardian_active --; play SMPL_E_DIE; }
        play SMPL_SHOOT (pitch 100..600 sweep);
        s_make_explosion(cx, cy);
        if (rand()%100 > 85 || image == ENEMY14) s_make_powerup(cx, cy);  // 14% drop, ENEMY14 always
        s_var.score += array_a[a].score;
        if (image == ENEMY08) {  // mine: spread 4 bullets on death
            double vx = array_a[a].vx;
            s_make_enemy_bullet(cx, cy, vx-1,   -0.5);
            s_make_enemy_bullet(cx, cy, vx-0.5,  1);
            s_make_enemy_bullet(cx, cy, vx+0.5, -1);
            s_make_enemy_bullet(cx, cy, vx+1,    0.5);
        }
    }
}
else {
    play SMPL_HIT;   // bullet wrong type — no damage, "clink"
}
```
`cx = x + bx + bw/2`, `cy = y + by + bh/2`. Damage gating: bullet damages enemy only if `(enemy.flags & bullet.flags) != 0`. E.g. ENEMY01/02 are `SF_WAVE` only → only BULLET03 (SF_WAVE) harms them; ENEMY11/12 (`flags=0`) take no damage at all.

### 8.2 Player vs enemy / enemy bullet → `s_kill_player()` (shooter.c:887-895, 808-816)
Sets `s_player.alive=0`, explosion at player center, `player_wait=100`, plays death sound.

### 8.3 Player vs powerup (shooter.c:897-916)
```c
s_var.power_gauge ++;
if (s_var.power_gauge >= 6) {
    s_var.power_gauge = 0;
    if (s_var.power_level == 7) s_var.score += 1000000;   // already maxed → bonus
    else s_var.power_level = MIN(s_var.power_level ++, 7);
    play SMPL_HEART;
}
else play SMPL_STAR;
array_b[b].alive = 0;   // consume powerup
```
(Note the `power_level ++` inside `MIN` is the original's behavior — increments `power_level`, then `MIN(old, 7)`; effective result advances power_level toward 7.)

### 8.4 Powerup — `s_make_powerup(x,y)` (shooter.c:592-611)
`type=SO_POWERUP`, `vx=-0.5`, `vy=0`, `x=x-8`, `y=y-8`, `image=POWERUP`, `bx=by=3`, `bw=sprite_w-7`, `bh=sprite_h-7`, `movement_type=0` (straight). Spawned on enemy death with 14% chance (`rand()%100 > 85`) or always for ENEMY14.

## 9. Death / rewind handling (shooter.c:1231-1264)

When the player dies, `player_wait` counts 100→0. At `player_wait==50`:
```c
s_var.lives --;
s_var.power_gauge = 0;
if (s_var.lives == 0) {  // game over
    s_activate_sign(1, -1); s_fade_music=1; playing=0; player_wait=999999;
}
else {  // respawn + rewind level
    fade_out;
    s_var.show_score = s_var.score;
    s_reset_all_objects();                       // clears all pools + guardian_active=0
    s_var.level_counter = -40;
    s_var.level_offset  = MAX(s_var.level_offset - 8, 0);
    while (s_level[event_counter].when >= level_offset && event_counter > 0) event_counter --;
    if (s_level[event_counter].when < level_offset) event_counter ++;
    s_var.level_offset = s_level[event_counter].when;
    fade_in; s_activate_sign(0, -1);
}
```
On death (non-fatal) the script rewinds ~8 time-slots and re-aligns `event_counter` to the first event at/after the rewound offset. `player_wait==1` → `s_setup_player()` respawns the ship sliding in from `x=-30, y=30`.

## 10. Restart / difficulty loop

When the script reaches the `when=189, enemy_type=-1` marker (only after both bosses are dead → `guardian_active==0` unfreezes the clock so `level_offset` can reach 189), the dispatch loop resets `event_counter=0`, `level_offset=0`, and increments `difficulty`. Higher difficulty multiplies every enemy's `energy` (and thus quadratically its `score`). The level then replays from `when=1` indefinitely, harder each pass.

---

## Key porting cautions
1. **`s_make_enemy_wave` double-allocation aliasing** (§4): the discarded `s_make_enemy` return and the shared free-slot must be reproduced, or movement/x/y will be wrong. In practice: allocate slot, call enemy-init on the same slot, then overwrite `movement_type/x/y/vx/vy/t/d1/d2` per the switch.
2. **`vy` is amplitude, not velocity** in SIN/COS/BOSS_1 modes (can be negative to flip phase).
3. **Angle units**: `fsin/fcos` use 256/turn; `itofix(t)` makes `t` an integer count of 1/256-turns. Boss horizontal uses `t>>1` (half angular rate).
4. **`flags==0` enemies (ENEMY11/12) are invulnerable** — collision damage gate `(a.flags & b.flags)` never passes.
5. **Boss freezes the script clock** via `guardian_active`; decremented both on boss death and on boss leaving screen.
6. **`d2` is repurposed** to `e->y` (wave center) for SIN/COS at spawn, but stays as spacing/delay for STRAIGHT/GO_DELAY.
7. **score uses difficulty-scaled energy**: `score = (energy*difficulty)^2 * 1000`.
8. **Enemy bullets ignored while `KEY_SPACE` held** (debug invulnerability) — likely omit or gate behind a debug flag in the port.

Source: `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/shooter.c`, `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/shooter.h`.

---

# shooter:collision-fx

I have now read the entire file. Here is the exhaustive spec for the assigned subsystem.

---

# Alex 4 Shooter Bonus Stage — Collision, Scoring, Explosions, Signs, Name Entry

This spec covers the assigned subsystem of `shooter.c`. All line references are to `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/shooter.c`. Struct definitions are from `shooter.h`.

---

## 1. Relevant struct fields (`Tspace_object`, shooter.h lines 53–73)

```c
typedef struct {
    int type;            // SO_* category
    int energy;          // hp for enemies; damage for bullets; frame-life for explosions
    int image;           // datafile index (A45.*); for explosions, the current frame number 0..31
    int flags;           // SF_* bitmask (which bullet kinds can damage this object)
    int alive;
    int hit;             // set when struck this tick; consumed in s_update_object
    int fire_counter;    // -1 = never fire
    int score;           // points awarded when killed

    // movement
    int movement_type;   // SM_*
    double x, y;
    double vx, vy;
    int t;
    int d1, d2;
    int tx, ty;

    // bounding box specifics (offset+size INSIDE the sprite, used to find sprite center)
    int bx, by, bw, bh;
} Tspace_object;
```

Object type constants (shooter.h 30–36):
```
SO_PLAYER=1  SO_POWERUP=2  SO_ENEMY=3  SO_PLAYER_BULLET=4  SO_ENEMY_BULLET=5  SO_EXPLOSION=6  SO_SIGN=7
```

Bullet/damage flags (shooter.h 39–41):
```
SF_NORMAL=0x01  SF_ION=0x02  SF_WAVE=0x04
```

Shooter-global state used here (`Tshooter_data s_var`, shooter.h 77–97):
```
score, show_score (unsigned long), lives, power_gauge, power_level, player_wait, guardian_active, difficulty, ...
```

Object arrays (shooter.c 43–49). Each non-player array has **32** slots:
```
s_player (single), s_powerup[32], s_enemy[32], s_p_bullet[32], s_e_bullet[32], s_explosion[32], s_sign (single)
```

---

## 2. `s_check_pp_collision` — pixel-perfect collision (lines 246–305)

This is Ivan Baldo's PPCOL. Reproduce **byte-for-byte**. It operates on two Allegro `BITMAP*` sprites (`spr1`, `spr2`) at world positions `(x1,y1)` and `(x2,y2)`. The sprite's `w`/`h` are its full bitmap dimensions.

### 2.1 Bounding-box prelim (macros, lines 242–244)

```c
pp_check_bb_collision_general(x1,y1,w1,h1, x2,y2,w2,h2) :=
   !(  (x1 >= x2+w2) || (x2 >= x1+w1) || (y1 >= y2+h2) || (y2 >= y1+h1)  )
```
Called as `pp_check_bb_collision(spr1,spr2,x1,y1,x2,y2)` with `w1=spr1->w, h1=spr1->h, w2=spr2->w, h2=spr2->h`.

**If no bounding-box overlap → return 0 immediately** (line 253). Note: AABB uses full bitmap width/height, NOT the `bx/by/bw/bh` fields. The `b*` fields are only used to compute centers elsewhere.

### 2.2 Compute shift deltas (lines 256–269)

```
if (x1 > x2) { dx1 = 0;       dx2 = x1 - x2; }
else         { dx1 = x2 - x1; dx2 = 0;       }
if (y1 > y2) { dy1 = 0;       dy2 = y1 - y2; }
else         { dy1 = y2 - y1; dy2 = 0;       }
```

### 2.3 Compute overlap extent (lines 272–283)

```
if (spr1->w - dx1 > spr2->w - dx2) maxw = spr2->w - dx2; else maxw = spr1->w - dx1;
if (spr1->h - dy1 > spr2->h - dy2) maxh = spr2->h - dy2; else maxh = spr1->h - dy1;
maxw--;   // now maxw = overlap_width  - 1 (max valid index offset)
maxh--;   // now maxh = overlap_height - 1
```

### 2.4 Set up scan bounds (lines 285–290)

```
fy  = dy1;          // starting row offset into spr1
fx  = dx1;          // starting col offset into spr1
dy1 += maxh;        // bottom row offset into spr1
dy2 += maxh;        // bottom row offset into spr2
sx1 = dx1 + maxw;   // rightmost col offset into spr1   (dx1 here is the original pre-+= value)
sx2 = dx2 + maxw;   // rightmost col offset into spr2
```
Important ordering: `sx1/sx2` are computed using `dx1/dx2` *before* they get `maxw` added; only `dy1/dy2` were modified (by `+= maxh`). So `sx1 = (original dx1) + maxw`, `sx2 = (original dx2) + maxw`.

### 2.5 Per-pixel scan (lines 292–304)

```
depth = bitmap_color_depth(spr1);
if (depth == 8) {
    CHARVAR = bitmap_mask_color(spr1);   // transparent index for 8-bit = 0
    for (; dy1 >= fy; dy1--, dy2--) {                    // rows, bottom→top
        for (dx1 = sx1, dx2 = sx2; dx1 >= fx; dx1--, dx2--) {  // cols, right→left
            if (spr1->line[dy1][dx1] != CHARVAR &&
                spr2->line[dy2][dx2] != CHARVAR) return 1;     // both opaque → hit
        }
    }
}
return 0;
```

**CHARVAR / transparent index = `bitmap_mask_color(spr1)` = `0`** for an 8-bit paletted bitmap in Allegro. In the TS port, the framebuffer is 8-bit paletted; the transparent color index is **0**. A pixel is "solid" iff its palette index != 0.

### 2.6 Port notes

- `spr1->line[row][col]` is the palette index at `(col,row)` within sprite 1's bitmap (col,row both ≥0, within bitmap bounds — guaranteed by the maxw/maxh clamping).
- The loop is exhaustive over the rectangular overlap region; iteration order (reverse) does not affect the boolean result, but keep it for fidelity.
- Only the 8-bit path exists; everything in this game is 8-bit, so always take it.
- Equivalent forward-iteration TS:
  ```
  for r in 0..=maxh:
    for c in 0..=maxw:
      if spr1.idx(fx+c, fy+r) != 0 && spr2.idx(dx2+c, (dy2_orig)+r) != 0 -> return true
  ```
  where `fx=dx1_orig`, `fy=dy1_orig`, `dx2_orig`/`dy2_orig` are the spr2 starting offsets (the values of dx2/dy2 before `dy2 += maxh`). Net: pair spr1 offset `(fx+c, fy+r)` with spr2 offset `(dx2_orig+c, dy2_orig+r)`.

---

## 3. `s_check_collision` — collision matrix & effects (lines 821–922)

Signature: `s_check_collision(Tspace_object *array_a, int num_a, Tspace_object *array_b, int num_b)`. **"projectile/B is the thing that gets consumed; object A is the thing acted upon."**

### 3.1 The four calls per tick (from `s_run_shooter`, lines 1179–1182)

```
s_check_collision(s_enemy,   32, s_p_bullet, 32);   // enemies vs player bullets
s_check_collision(&s_player,  1, s_powerup,  32);   // player vs powerups
if (!key[KEY_SPACE]) s_check_collision(&s_player, 1, s_e_bullet, 32);  // player vs enemy bullets (SPACE = debug invuln)
s_check_collision(&s_player,  1, s_enemy,    32);   // player vs enemies
```
Note: KEY_SPACE held = player is invulnerable to enemy bullets (debug). Port may map this or omit.

### 3.2 Loop structure (lines 824–831)

```
for a in 0..num_a:  if array_a[a].alive:
   for b in 0..num_b: if (array_b[b].alive && !array_b[b].hit):
      if s_check_pp_collision(sprite(array_a[a].image), sprite(array_b[b].image),
                              (int)a.x, (int)a.y, (int)b.x, (int)b.y):
          ... handle by (a.type, b.type) ...
```
- B must be alive AND not already `hit` this tick (so one bullet hits at most one enemy).
- Sprites passed are the **full datafile bitmaps** at indices `a.image` / `b.image`.

### 3.3 Case: enemy (A) vs player-bullet (B) — lines 834–885

```
// 1. consume bullet visually
array_b.image = BULLET_HIT;
array_b.hit   = 1;
array_b.y    += -5 + array_b.bh/2;   // integer division
array_b.x    += 3;

// 2. damage gate: bullet only harms enemy if their flags share a bit
if (array_a.flags & array_b.flags) {
    array_a.energy -= array_b.energy;   // bullet energy = damage (1,2,3)
    array_a.hit = 1;

    if (array_a.energy <= 0) {          // enemy dies
        cx = (int)a.x + a.bx + a.bw/2;
        cy = (int)a.y + a.by + a.bh/2;  // center of enemy bounding box
        array_a.alive = 0;

        if (a.movement_type == SM_BOSS_1) {
            s_var.guardian_active--;
            play_sound_id(SMPL_E_DIE);
        }

        play_sound_id_ex(SMPL_SHOOT, 100, 600, 0);   // death sfx (vol100,freq600,pan0)
        s_make_explosion(cx, cy);                     // explosion at center

        // powerup drop: 14% base chance, OR always if star-container enemy
        if (rand()%100 > 85 || a.image == ENEMY14)
            s_make_powerup(cx, cy);

        s_var.score += array_a.score;                 // award points

        if (a.image == ENEMY08) {                     // mine: spread 4 bullets on death
            double vx = a.vx;
            s_make_enemy_bullet(cx, cy, vx-1,   -0.5);
            s_make_enemy_bullet(cx, cy, vx-0.5,  1);
            s_make_enemy_bullet(cx, cy, vx+0.5, -1);
            s_make_enemy_bullet(cx, cy, vx+1,    0.5);
        }
    }
}
else {
    play_sound_id(SMPL_HIT);   // bullet bounced (wrong flag) — clang sfx, no damage
}
```

Key details:
- **Damage gate** is `a.flags & b.flags` (bitwise AND nonzero). Enemy `flags` declare which bullet families damage it (set in `s_make_enemy`, lines 659–740). Bullet `flags` (set in `s_make_player_bullet`): BULLET01/05/06 → `SF_NORMAL`; BULLET02/07/08 → `SF_ION`; BULLET03 → `SF_WAVE`.
- **Bullet always consumed** (image→BULLET_HIT, hit=1, repositioned) on ANY pp-collision with an enemy, regardless of the flag gate. The actual removal happens next tick in `s_update_object` (lines 540–545: a hit SO_PLAYER_BULLET sets `alive=0`).
- `rand()%100 > 85` → values 86..99 → exactly **14/100 = 14%** powerup chance. ENEMY14 (star container) **always** drops a powerup.
- Integer division (`bh/2`, `bw/2`) — truncate toward zero.

### 3.4 Case: player (A) vs enemy (B) — lines 887–890

```
s_kill_player();
```
(The enemy is NOT consumed/marked here — only the player dies. The `array_b[b].hit` guard prevents nothing for the enemy because we don't set it.)

### 3.5 Case: player (A) vs enemy-bullet (B) — lines 892–895

```
s_kill_player();
```
Enemy bullet is not explicitly removed here. (It keeps flying; player dies.) Only runs if KEY_SPACE not held.

### 3.6 Case: player (A) vs powerup (B) — lines 897–916

```
s_var.power_gauge++;
if (s_var.power_gauge >= 6) {
    s_var.power_gauge = 0;
    if (s_var.power_level == 7) {        // already maxed
        s_var.score += 1000000;          // 1,000,000 bonus
    } else {
        s_var.power_level = MIN(s_var.power_level++, 7);  // increase, cap 7
    }
    play_sound_id(SMPL_HEART);
} else {
    play_sound_id(SMPL_STAR);
}
array_b.alive = 0;   // remove powerup
```

**Power gauge logic:** each powerup raises `power_gauge` by 1. When it reaches 6 it resets to 0 and increments `power_level` (capped at 7). 5 stars are shown on the status bar (gauge 0..5 ⇒ stars lit = min(gauge,5)); the 6th pickup levels up.

**Caveat on `MIN(s_var.power_level++, 7)` (line 906):** this is buggy C — `power_level++` evaluates to the old value, then post-increments, and `MIN` may evaluate its arg twice (macro). In practice with `MIN(a,b)=((a)<(b)?(a):(b))`, `MIN(power_level++, 7)` increments `power_level` either once or twice depending on branch taken. For faithful porting: when `power_level < 7`, treat the result as advancing `power_level` by 1 toward a max of 7 (i.e., `power_level = min(power_level+1, 7)`). Power_level then selects the player's weapon spread (1..7+, see lines 1008–1039, outside this subsystem).

---

## 4. `s_kill_player` (lines 808–816)

```c
void s_kill_player() {
    s_player.alive = 0;
    s_make_explosion((int)s_player.x + s_player.bx + s_player.bw/2,
                     (int)s_player.y + s_player.by + s_player.bh/2);  // explosion at player center
    s_var.player_wait = 100;            // respawn countdown
    play_sound_id_ex(SMPL_SHOOT, 100, 600, 0);   // death sfx
}
```

Player bounding box (set in init, lines 1405–1408): `bx=0, by=6, bw=spr.w-1, bh=spr.h-10`. Player sprite index = `SHIP`.

**`player_wait` lifecycle** (driven in `s_run_shooter`, lines 1231–1264):
- `s_kill_player` sets it to 100.
- It decrements every tick (lines 1263–1264). 
- When `player_wait == 50`: lose a life (`lives--`), `power_gauge=0`. If `lives==0` → game over (`s_activate_sign(1,-1)`, start music fade, `playing=0`, `player_wait=999999`). Else fade out, `show_score=score`, `s_reset_all_objects()`, rewind level counter/offset, fade back, `s_activate_sign(0,-1)`.
- When `player_wait == 1`: `s_setup_player()` (respawn at x=-30, y=30).

---

## 5. Scoring (all score-related constants)

| Event | Amount | Location |
|---|---|---|
| Enemy killed | `array_a.score` | line 869 |
| Enemy `score` value | `score = energy * energy * 1000` (computed from *base* energy × difficulty) | line 744 |
| Powerup when power_level already 7 | `+1,000,000` | line 903 |
| `show_score` ramp toward `score` | +100000 if diff>100000; else +25000 if >25000; else +10000 if >10000; else +5000 if >5000; else +1000 if show<score | lines 1224–1228 |

Enemy energy is set per-type (lines 660–737) then `energy = base_energy * s_var.difficulty` (line 743), and `score = energy * energy * 1000` is computed from that scaled energy (line 744). Base energies: ENEMY01=20, 02=30, 03=3, 04=16, 05=6, 06=6, 07=10, 08=12, 09=4, 10=4, 11=4, 12=4, 13=8, 14=4, 15=100, 16=80. Difficulty starts at 1 and increments on level restart (line 1194).

Status-bar score display (`s_draw_status_bar`, lines 376–383): `show_score` printed zero-padded to 11 digits in color 3; if `score` nonzero, `score` printed right-aligned in color 4 over it.

---

## 6. Explosions

### 6.1 Spawning — `s_make_explosion` (lines 614–634)

```c
o = s_get_free_object(s_explosion, 32);   // NULL if all 32 busy → no explosion
o->type   = SO_EXPLOSION;
o->alive  = 1;
o->vx = -0.5;  o->vy = 0;     // drifts left with the scroll
o->x = x - 16;  o->y = y - 16;  // (x,y) is center; sprite is 32x32, so top-left = center-16
o->image  = 0;               // current frame index, 0..31
o->energy = 32;              // life counter (also drives blast circles)
o->bx = o->by = 0;
o->bw = sprite(image).w - 1;  o->bh = sprite(image).h - 1;
```
`s_get_free_object` (lines 447–458) scans for first `!alive` slot in [0,max); returns NULL if none. On success it resets `hit=0, fire_counter=-1, movement_type=0`.

### 6.2 Per-tick update (in `s_update_object`, lines 583–587)

```c
if (o->type == SO_EXPLOSION) {
    o->image++;          // advance animation frame
    o->energy--;
    if (o->energy <= 0) o->alive = 0;
}
```
Also moved by default movement (movement_type 0 → default case lines 524–527: `x+=vx; y+=vy`). So it drifts left at -0.5/tick. Lifetime = 32 ticks (energy 32→0), frame 0→31.

### 6.3 Drawing — `s_draw_object` explosion branch (lines 346–353)

```c
int c = (o->energy + 8) >> 3;   // 0..5 -ish blast ring size
if (c > 1) circle(bmp, x+15, y+15, o->image + 9, c);
if (c > 2) circle(bmp, x+15, y+15, o->image + 8, c - 1);
if (c > 3) circle(bmp, x+15, y+15, o->image + 7, c - 2);
draw_trans_sprite(bmp, s_expl_frame[o->image], (int)o->x, (int)o->y);
```
- `(x+15, y+15)` = explosion sprite center.
- Outline circles of radius `image+9`, `image+8`, `image+7` (growing as animation progresses) in palette color = `c`, `c-1`, `c-2`.
- The procedurally-generated frame `s_expl_frame[image]` blitted translucently.
- **Translucency** is via Allegro `DRAW_MODE_TRANS` + `color_map = &s_blend_map` set in `s_draw_frame` (lines 416–419) around the explosion-draw loop, then `solid_mode()`.

### 6.4 Frame generation — `s_generate_explosions` (lines 1325–1364)

Called once at init. Produces 32 frames (`s_expl_frame[0..31]`), each a 32×32 paletted bitmap. Algorithm:

```c
tmp = create_bitmap(32,32);  clear(tmp);            // cleared = all index 0
circlefill(tmp, 15, 15, 10, 31);                    // initial filled disc, radius 10, color index 31

for (i = 0; i < 32; i++) {
    s_expl_frame[i] = create_bitmap(32,32);

    // in first third of animation, on ODD frames, add a random hot blob
    if (i < 10 && (i & 1)) {
        x = 10 + rand()%12;     // 10..21
        y = 10 + rand()%12;     // 10..21
        c = rand()%7 + 3;       // radius 3..9
        circlefill(tmp, x, y, c, 44);   // filled, color index 44
        circle   (tmp, x, y, c, 3);     // outline, color index 3
    }

    s_blend_frame(tmp);   // 3x3 box blur on tmp (see 6.5)

    // copy tmp → frame, reducing intensity to a small palette range
    clear(s_expl_frame[i]);                          // index 0 everywhere
    for (y=0; y<32; y++) for (x=0; x<32; x++) {
        c = MIN(_getpixel(tmp, x, y) >> 3, 4);       // 0..4
        if (c > 1) _putpixel(s_expl_frame[i], x, y, c);  // only write 2..4; leave 0/1 transparent
    }
}
return 0;
```

Notes for the port (this can be precomputed once and cached):
- The source disc is drawn in `tmp` with high color indices (31, 44); the per-frame box blur progressively softens/spreads it. The visible frame stores only quantized values `2,3,4` (anything reducing to 0 or 1 is left transparent, index 0).
- `>> 3` = divide by 8. `MIN(...,4)` clamps to 4.
- `rand()` makes the exact pixels non-deterministic; for a faithful but reproducible port, you may run the same algorithm with a seeded PRNG, or bake the frames as data. The *structure* (growing soft blobs, palette 2–4, drifting, 32 frames) is what matters.

### 6.5 `s_blend_frame` — 3×3 box blur (lines 1304–1322)

```c
for (y = 1; y < frame->h - 1; y++) {
    for (x = 1; x < frame->w - 1; x++) {
        c = sum of the 9 pixels in the 3x3 neighborhood centered at (x,y);  // _getpixel
        _putpixel(frame, x, y, c / 9);   // integer average
    }
}
```
- Skips the 1-pixel border (rows/cols 0 and h-1/w-1 unchanged).
- In-place: pixels already written this pass feed into later neighborhoods (matches Allegro behavior; preserve in port for identical output).
- Sum of 9 `_getpixel` values, integer-divided by 9.

### 6.6 Blend / translucency color map — `s_blend_map` (lines 1433–1461)

A 5×5 (only indices 0..4 used) lookup `s_blend_map.data[src][dst] → result`. Used as Allegro `color_map` during `DRAW_MODE_TRANS`. For each explosion pixel of palette value `src` over background pixel `dst`, the output palette index is:

```
         dst=0  1  2  3  4
src=0     0   1   2   3   4
src=1     1   1   2   3   4
src=2     2   2   3   4   4
src=3     3   3   4   4   4
src=4     4   4   4   4   4
```

i.e. result = a saturating "lighten/add" toward 4. (Background indices outside 0..4 aren't covered; explosions are drawn over the space background where this small ramp applies. In the port, the explosion frames only contain indices 2..4, so `src∈{2,3,4}`.)

---

## 7. Signs — `s_activate_sign` (lines 1083–1094) and rendering

```c
void s_activate_sign(int game_over, double vy) {
    BITMAP *b;
    s_sign.alive = 1;
    s_sign.type  = SO_SIGN;
    s_sign.d1    = game_over;                       // d1!=0 → "game over", else "let's go"
    b = (s_sign.d1 ? get_gameover_sign() : get_letsgo_sign());
    s_sign.x = 80 - b->w/2;    // horizontally centered (screen width 160)
    s_sign.y = 120;            // starts just below the visible area
    s_sign.vx = 0;
    s_sign.vy = vy;            // typically -1 → scrolls up into view
}
```

- `d1` selects sign bitmap: `get_gameover_sign()` vs `get_letsgo_sign()` (provided elsewhere in the engine).
- Always entered from bottom (`y=120`) moving up at `vy` (callers pass `-1`).
- The sign object is updated each tick via `s_update_object` (line 1176) with `movement_type==0` → default move (`x+=vx; y+=vy`), and dies when it leaves the screen top (`y < -40 && vy < 0` → alive=0, line 533).

**Callers of `s_activate_sign`:**
- `s_run_shooter` start (line 1132): `s_activate_sign(0, -1)` → "let's go / get ready" at game start.
- On respawn after losing a non-final life (line 1260): `s_activate_sign(0, -1)`.
- On final death / game over (line 1235): `s_activate_sign(1, -1)`.

**Rendering** (`s_draw_frame`, line 413):
```c
if (s_sign.alive)
    draw_sprite(bmp, (s_sign.d1 ? get_gameover_sign() : get_letsgo_sign()),
                (int)s_sign.x, (int)s_sign.y);
```
Drawn as an ordinary (transparent-keyed, index-0) sprite at `(x,y)`. The main loop runs `while (playing || s_sign.alive)` (line 1133), so the stage keeps drawing until the game-over sign has scrolled off.

---

## 8. Name entry — `s_get_player_name` (lines 1098–1108)

```c
void s_get_player_name(char *name) {
    clear_to_color(s_buffer, 1);                       // bg = palette index 1
    blit(s_data[BG1].dat, s_buffer, 0,0, 0,0, 160,120);// overlay space background
    textout_outline_center(s_buffer, "Congratulations,", 80, 8);
    textout_outline_center(s_buffer, "You've got",       80, 19);
    textout_outline_center(s_buffer, "a high score!",    80, 30);
    textout_outline_center(s_buffer, "Enter your name:", 80, 55);
    blit_to_screen(s_buffer);
    fade_in_pal_black(100, s_dp);
    get_string(s_buffer, name, 10, s_data[SPACE_FONT].dat, 50, 80, 4, s_var.ctrl);
}
```

- 4 centered outlined text lines at x=80 (screen center), y = 8/19/30/55.
- `get_string(buffer, name, maxlen=10, font=SPACE_FONT, x=50, y=80, color=4, ctrl)` — interactive name entry, **max 10 characters**, drawn in palette color 4 at (50,80). Uses the same control object as the game.
- `name` buffer must hold 10 chars + NUL.

### 8.1 High-score flow that calls it (`s_run_shooter`, lines 1283–1296)

After the loop ends and fade-out, **only if not quit via pause menu** (`!quit`):
```c
Thisc post;
post.level   = 0;
post.name[0] = '\0';
post.score   = s_var.score;
if (qualify_hisc_table(get_space_hisc(), post)) {   // does score make the table?
    s_get_player_name(post.name);
    enter_hisc_table(get_space_hisc(), post);
    sort_hisc_table(get_space_hisc());
    show_scores(1, get_space_hisc());               // show space high-score table
}
```
The high-score table is the dedicated "space" table (`get_space_hisc()`); `level` is fixed to 0 for shooter scores.

---

## 9. Constants reference (for this subsystem)

| Constant | Value | Source |
|---|---|---|
| CHARVAR (transparent index, 8-bit) | `bitmap_mask_color` = **0** | line 295 |
| Color depth path | only `depth==8` | line 294 |
| Explosion frame count | **32** (`s_expl_frame[32]`) | lines 40, 1338 |
| Explosion bitmap size | 32×32 | line 1339 |
| Explosion energy/life | 32 ticks | line 626 |
| Explosion vx | -0.5 | line 621 |
| Explosion center offset | sprite top-left = center − 16 | lines 623–624 |
| Blast circle size `c` | `(energy+8)>>3` | line 347 |
| Initial disc | circlefill(15,15, r=10, col=31) | line 1336 |
| Hot blob condition | `i<10 && i&1`, pos 10..21, r 3..9, fill col44 outline col3 | lines 1343–1348 |
| Frame quantize | `MIN(getpixel>>3, 4)`, write only if `>1` | lines 1357–1358 |
| Blur kernel | 3×3 box, sum/9, skip border | lines 1308–1320 |
| Blend map | 5×5 saturating-add table | lines 1433–1461 |
| Powerup drop chance | `rand()%100 > 85` (14%) | line 865 |
| Star-container guaranteed drop | `image == ENEMY14` | line 865 |
| Enemy score | `energy*energy*1000` (post-difficulty) | line 744 |
| Full-power powerup bonus | 1,000,000 | line 903 |
| Power gauge cap before levelup | 6 (`>=6` → reset, levelup) | line 900 |
| Power level cap | 7 | lines 902, 906 |
| Player death respawn timer | 100 | line 812 |
| player_wait life-loss trigger | ==50 | line 1231 |
| player_wait respawn trigger | ==1 | line 1263 |
| Starting lives | 3 | line 1423 |
| Bullet damage (energy) | NORMAL bullets=1, ION bullets=2, WAVE bullet=3 | lines 938,945,952,959,966,973,978 |
| Sign start position | x=80−w/2, y=120 | lines 1090–1091 |
| Sign scroll speed | vy=-1 (callers) | lines 1132,1235,1260 |
| Name max length | 10 | line 1107 |
| Name entry text positions | x=80 (titles), entry at (50,80) color 4 | lines 1101–1107 |
| Object array sizes | 32 each (player/sign single) | lines 43–49 |
| KEY_SPACE | debug invulnerability vs enemy bullets | line 1181 |

---

## 10. Player-bullet "hit" lifecycle (cross-reference, needed for collision correctness)

When a player bullet pp-collides with an enemy (§3.3), it is *not* removed immediately. It is mutated to `image=BULLET_HIT`, `hit=1`, and nudged (`y += -5 + bh/2; x += 3`). On the **next** `s_update_object` call (lines 540–545):
```c
if (o->hit) {
    o->hit = 0;
    if (o->type == SO_PLAYER_BULLET) o->alive = 0;   // now removed
}
```
For enemies, `hit=1` is set on damage and is consumed/reset to 0 next update (the enemy survives unless energy≤0). The `!array_b[b].hit` guard in `s_check_collision` (line 827) ensures a bullet (B in the enemy-vs-bullet pass) that already hit this tick isn't double-processed.

---

# shooter:assets

I now have the complete picture. Here is the spec.

# A45.dat Asset Catalog + Music + Background — Shooter Subsystem Spec

This document covers the **asset/datafile** subsystem of the Alex 4 shooter bonus stage: every `a45.dat` object the shooter uses, what each is, how the shooter references it, the SPACEMOD music seek, the scrolling background + starfield, and the procedurally generated explosion frames (which are NOT datafile objects).

## 1. Datafile loading and password

```c
packfile_password(get_init_string());
s_data = load_datafile("data/a45.dat");
packfile_password(NULL);
```
- Single datafile `data/a45.dat` loaded into `DATAFILE *s_data`. The shooter is the **only** user of this datafile.
- Objects are referenced as `s_data[INDEX].dat`, cast to `BITMAP*` for sprites, `FONT*` for the font, `DUH*` for the MOD.
- The constants in `a45.h` are 0-based indices into `s_data`. A generated `A45` constants object already exists in the TS port — use those names verbatim.

## 2. Complete A45 index table (from a45.h)

| Index | a45.h name | Type | Extracted in a45.frames.json (w×h) | Category / use |
|------:|------------|------|------------------------------------|----------------|
| 0 | `aaa_F1SHIP` | BMP | yes (28×25) | **UNUSED** by shooter. Leftover art. |
| 1 | `BG1` | BMP | yes (160×113) | Scrolling background; also high-score name-entry backdrop. |
| 2 | `BULLET01` | BMP | yes (10×4) | Player bullet (NORMAL, straight). |
| 3 | `BULLET02` | BMP | yes (8×10) | Player bullet (ION, straight). |
| 4 | `BULLET03` | BMP | yes (10×15) | Player bullet (WAVE, straight). |
| 5 | `BULLET04` | BMP | yes (8×8) | **Enemy** bullet (the only enemy bullet sprite). |
| 6 | `BULLET05` | BMP | yes (6×5) | Player bullet (NORMAL, up-angled). |
| 7 | `BULLET06` | BMP | yes (6×5) | Player bullet (NORMAL, down-angled). |
| 8 | `BULLET07` | BMP | yes (6×6) | Player bullet (ION, up-angled). |
| 9 | `BULLET08` | BMP | yes (6×6) | Player bullet (ION, down-angled). |
| 10 | `BULLET_HIT` | BMP | yes (5×12) | Player-bullet impact sprite (bullet swaps to this on hit). |
| 11 | `ENEMY01` | BMP | yes (35×19) | Enemy: small asteroid. |
| 12 | `ENEMY02` | BMP | yes (41×31) | Enemy: big asteroid. |
| 13 | `ENEMY03` | BMP | yes (18×21) | Enemy: squid. |
| 14 | `ENEMY04` | BMP | yes (25×37) | Enemy: space thug (3-shot spread). |
| 15 | `ENEMY05` | BMP | yes (19×17) | Enemy: up-shooter. |
| 16 | `ENEMY06` | BMP | yes (19×17) | Enemy: down-shooter. |
| 17 | `ENEMY07` | BMP | yes (26×23) | Enemy: single shooter. |
| 18 | `ENEMY08` | BMP | yes (21×21) | Enemy: mine (spreads bullets on death). |
| 19 | `ENEMY09` | BMP | yes (11×19) | Enemy: up rocket (^), used in upward swarms. |
| 20 | `ENEMY10` | BMP | yes (11×19) | Enemy: down rocket (v). **Defined/setup but never spawned by the level table.** |
| 21 | `ENEMY11` | BMP | yes (17×87) | Enemy: up pillar (^), tall. |
| 22 | `ENEMY12` | BMP | yes (17×90) | Enemy: down pillar (v), tall. |
| 23 | `ENEMY13` | BMP | yes (26×17) | Enemy: helmet squid. |
| 24 | `ENEMY14` | BMP | yes (19×15) | Enemy: star container (always drops a powerup). |
| 25 | `ENEMY15` | BMP | yes (102×36) | Boss: saucer lower part (radial burst). |
| 26 | `ENEMY16` | BMP | yes (71×37) | Boss: saucer upper part (3-shot). |
| 27 | `POWERUP` | BMP | yes (13×13) | Powerup pickup sprite. |
| 28 | `SHIP` | BMP | yes (27×24) | **Player ship** sprite. |
| 29 | `SPACE_FONT` | FONT | (fonts not in frames.json) | Shooter HUD font (score + name entry). |
| 30 | `SPACEMOD` | MOD | (music; see music.json) | Background music module. |
| 31 | `ST_LIFE` | BMP | yes (7×7) | HUD: life icon (drawn per remaining life). |
| 32 | `ST_STAR_OFF` | BMP | yes (7×6) | HUD: empty power-gauge star. |
| 33 | `ST_STAR_ON` | BMP | yes (7×6) | HUD: filled power-gauge star. |
| 34 | `STATUSBAR` | BMP | yes (160×11) | HUD: status bar background strip. |

**Extraction confirmation:** all sprite/BMP objects the shooter uses are present in `a45.frames.json`. The only catalog entries NOT in `a45.frames.json` are `SPACE_FONT` (index 29, a FONT) and `SPACEMOD` (index 30, a MOD) — expected, since the frames extractor only emits BMP sprites. `aaa_F1SHIP` (index 0) is extracted but unused by the shooter.

## 3. Player ship

- `s_player.image = SHIP` (index 28, 27×24).
- Bounding box set at init (`s_init_shooter`):
  - `bx = 0; by = 6; bw = w-1 = 26; bh = h-10 = 14`.
- Drawn via `s_draw_object` → `draw_sprite(bmp, s_data[SHIP].dat, x, y)`.
- Spawn position `s_setup_player`: `x=-30, y=30, vx=0, vy=0` (slides in from left).

## 4. Player bullets (catalog usage)

Created in `s_make_player_bullet(type)`. Each bullet's bounding box: `bx=by=0; bw=w-1; bh=h-1`. Spawn at `x = player.x+6`, `y = player.y+20 - bh/2`.

| Sprite | flags | vx, vy | energy |
|--------|-------|--------|--------|
| `BULLET01` (2) | SF_NORMAL | 3, 0 | 1 |
| `BULLET02` (3) | SF_ION | 3, 0 | 2 |
| `BULLET03` (4) | SF_WAVE | 3, 0 | 3 |
| `BULLET05` (6) | SF_NORMAL | 2, -1.5 | 1 |
| `BULLET06` (7) | SF_NORMAL | 2, 1.5 | 1 |
| `BULLET07` (8) | SF_ION | 2, -2 | 2 |
| `BULLET08` (9) | SF_ION | 2, 2 | 2 |

Power-level → which bullets fire (see `s_update_player`): L1=`01`; L2=`02`; L3=`02,06`; L4=`02,05,06`; L5=`03,05,06`; L6=`03,05,08`; L7+=`03,07,08`.

On hit, the bullet sprite is swapped to `BULLET_HIT` (index 10) and repositioned (`y += -5 + bh/2; x += 3`), then drawn one more frame before dying.

## 5. Enemy bullet

- Single sprite `BULLET04` (index 5, 8×8), created in `s_make_enemy_bullet`.
- `flags = SF_NORMAL; energy = 1`. BB: `bx=by=2; bw=w-5=3; bh=h-5=3`. Spawn centered on `(x,y)` minus `bw/2,bh/2`.

## 6. Enemy sprites & per-type setup

`s_make_enemy(type, y)` sets `image=type`, base BB `bx=by=0; bw=w-1; bh=h-1`, then per-type overrides:

| Sprite | role | energy(×difficulty) | flags | fire_counter | BB tweaks |
|--------|------|--------|-------|----|-----------|
| `ENEMY01` | small asteroid | 20 | SF_WAVE | — | — |
| `ENEMY02` | big asteroid | 30 | SF_WAVE | — | — |
| `ENEMY03` | squid | 3 | NORMAL\|ION\|WAVE | — | — |
| `ENEMY04` | space thug | 16 | ION\|WAVE | 20 | bx+=5; bw-=5 |
| `ENEMY05` | up shooter | 6 | NORMAL\|ION\|WAVE | 20 | — |
| `ENEMY06` | down shooter | 6 | NORMAL\|ION\|WAVE | 20 | — |
| `ENEMY07` | single shooter | 10 | NORMAL\|ION\|WAVE | 20 | bx+=5; bw-=5 |
| `ENEMY08` | mine | 12 | ION\|WAVE | — | bx+=3;bw-=6;by+=3;bh-=6 |
| `ENEMY09` | up rocket | 4 | NORMAL\|ION\|WAVE | — | bx+=2;bw-=4;by+=2;bh-=4 |
| `ENEMY10` | down rocket | 4 | NORMAL\|ION\|WAVE | — | bx+=2;bw-=4;by+=2;bh-=4 (never spawned) |
| `ENEMY11` | up pillar | 4 | 0 (invulnerable) | — | — |
| `ENEMY12` | down pillar | 4 | 0 (invulnerable) | — | — |
| `ENEMY13` | helmet squid | 8 | ION\|WAVE | — | — |
| `ENEMY14` | star container | 4 | NORMAL\|ION\|WAVE | — | always drops powerup |
| `ENEMY15` | boss saucer lower | 100 | NORMAL\|ION\|WAVE | 40 | radial 8-way burst |
| `ENEMY16` | boss saucer upper | 80 | ION\|WAVE | 20 | 3-shot |

(`score = energy*energy*1000` after the difficulty multiply.) `ENEMY15`/`ENEMY16` use movement `SM_BOSS_1` and increment `guardian_active`.

## 7. Powerup

- `s_make_powerup`: `image = POWERUP` (27, 13×13), `vx=-0.5`, spawn `x-8,y-8`. BB: `bx=by=3; bw=w-7=6; bh=h-7=6`.
- Dropped when a killed enemy rolls `rand()%100 > 85`, OR always when the enemy is `ENEMY14`.

## 8. Explosion base sprite — IMPORTANT: NOT a datafile object

The explosion does **not** use any a45 sprite. Frames are generated procedurally at init into `BITMAP *s_expl_frame[32]` (each 32×32) by `s_generate_explosions()`:
- Start: `circlefill(tmp,15,15,10,31)`.
- For `i<10 && i&1`: add a random `circlefill`/`circle` at `(10+rand%12, 10+rand%12)`, radius `rand%7+3`, colors 44 (fill) / 3 (outline).
- Each frame: 3×3 box-blur (`s_blend_frame`), then copy to `s_expl_frame[i]` reducing color: `c = MIN(pixel>>3, 4)`, only plot if `c>1`.
- An explosion object: `image=0` (frame index), `energy=32`, spawned at `x-16,y-16`. Per tick `image++`, `energy--`, dies when `energy<=0`.
- Drawn with additive look: `color_map = &s_blend_map; drawing_mode(DRAW_MODE_TRANS)`. In `s_draw_object` for `SO_EXPLOSION`: draws 3 expanding `circle`s (radius `c=(energy+8)>>3`, colors `image+9, +8, +7`) plus `draw_trans_sprite(s_expl_frame[image])`.
- The `s_blend_map` COLOR_MAP is a 5×5 additive-saturating table (values listed in `s_init_shooter`, lines 1433–1461) over palette indices 0–4.

TS port note: replicate the generated frames (small 5-color palette 0..4) and the blend draw; no a45 sprite is involved.

## 9. Sign sprites (get-ready / game-over) — NOT a45 objects

- `s_sign` draws `get_letsgo_sign()` (d1==0) or `get_gameover_sign()` (d1!=0). These come from the **main game** asset module, not `a45.dat`. Sign slides up from `y=120` at `vy=-1`; `x = 80 - b->w/2`.

## 10. Background (BG1) + starfield

**Background** `BG1` (index 1, 160×113), `s_draw_frame`:
```c
blit(s_data[BG1].dat, bmp, 0,0, -(game_count % 160), 0, 160,120);
blit(s_data[BG1].dat, bmp, 0,0, 160-(game_count % 160), 0, 160,120);
```
- Horizontally wrapping scroll keyed to global `game_count` (50Hz tick counter); two blits seam the wrap. Source height is 113 but blit height requested is 120 (Allegro clamps to source bounds).
- `BG1` is reused as the static backdrop on the high-score name-entry screen (`s_get_player_name`).

**Starfield** (`Tspace_star s_star[64]`, NOT a datafile object — raw pixels):
- `s_make_random_star`: `x=rand%160; y=rand%120; color=rand%2+2` (palette index 2 or 3); `dx = (color==2 ? -2 : -3)`.
- Per tick: `x += dx`; when `x<0`, re-randomize and set `x=159`.
- Drawn with `_putpixel(bmp, x, y, color)` for all 64, before sprites.

## 11. HUD (status bar) sprites + font

`s_draw_status_bar(bmp, 0, 109)`:
- `blit(s_data[STATUSBAR].dat, bmp, 0,0, 0,109, 160,11)` — bar background.
- Lives: for each life, `draw_sprite(s_data[ST_LIFE].dat, x+3+i*8, y+3)` (index 31).
- Power gauge: 5 stars, `draw_sprite(s_data[i < power_gauge ? ST_STAR_ON : ST_STAR_OFF].dat, x+36+i*8, y+3)` (indices 33 / 32).
- Score: 11-char zero-padded string via `SPACE_FONT` (index 29), `textprintf_right(... x+160, y+2, color 3, padded)`; overlay non-padded in color 4 if score nonzero.

`SPACE_FONT` is also used for high-score name entry (`get_string(..., s_data[SPACE_FONT].dat, ...)`).

## 12. Music — SPACEMOD

- `s_duh = (DUH *)s_data[SPACEMOD].dat;` (index 30) locked at init.
- Started in `s_run_shooter` via `s_start_music(0)` → **`dumb_it_start_at_order(s_duh, 2, 0)`**. The shooter seeks to **pattern order 0** (the only `dumb_it_start_at_order` call; `startorder=0`). Stereo (2 channels), volume from config `sound/music_volume` (default 255 → 1.0).
- On game-over (`lives==0`): `s_fade_music=1`, then each tick `s_music_vol *= 0.98` with `al_duh_set_volume`.
- `music.json` maps `SPACEMOD` → `SPACEMOD.mod`. TS port: load `SPACEMOD.mod`, start at order 0, support per-tick volume fade.

## 13. A45 index list the TS port needs

Required (used by shooter):
```
BG1=1
BULLET01=2, BULLET02=3, BULLET03=4, BULLET04=5, BULLET05=6,
BULLET06=7, BULLET07=8, BULLET08=9, BULLET_HIT=10
ENEMY01=11 … ENEMY16=26   (note: ENEMY10=20 is set up but never spawned)
POWERUP=27
SHIP=28
SPACE_FONT=29
SPACEMOD=30
ST_LIFE=31, ST_STAR_OFF=32, ST_STAR_ON=33, STATUSBAR=34
```
Not needed: `aaa_F1SHIP=0` (unused). Generated separately (no a45 object): the 32 explosion frames + `s_blend_map`, and the 64-star starfield. Sign sprites come from the main game's asset module (`get_letsgo_sign`/`get_gameover_sign`), not a45.

**Source files referenced:** `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/data/a45.h`, `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/shooter.c`, `/Users/tomasvaliunas/Documents/GitHub/alex-game/alex4src/src/shooter.h`, `/Users/tomasvaliunas/Documents/GitHub/alex-game/web/public/assets/a45.frames.json`, `/Users/tomasvaliunas/Documents/GitHub/alex-game/web/public/assets/music.json`.

---

# Implementation Plan

I now have a complete picture of the engine surface. `drawSpriteTinted` is the `draw_character` flash analog, `timer.game_count` is the bg scroll clock, and the generator-per-tick pattern is established. Here is the implementation plan.

---

# Shooter Bonus Stage — TypeScript Implementation Plan

Faithful port of `shooter.c`/`shooter.h` onto the existing `web/src` engine. Entered from level-select via the F1 secret (`-101`), runs as a 50 Hz generator screen, returns to the menu. All numeric tables/constants are reproduced verbatim from the specs; the existing engine modules are reused (no Allegro shims beyond what's listed in §6/§7).

## 1. Module layout (`web/src/shooter/`)

```
web/src/shooter/
  types.ts        SO_*, SF_*, SM_*, ENEMY*/BULLET* re-exports, TspaceObject, TspaceStar, TshooterData, TshooterEvent
  objects.ts      object pools, getFreeObject, resetAllObjects, factory fns
  waves.ts        s_level[] table, makeEnemy, makeEnemyWave, updateObject (movement + fire + cull)
  collision.ts    checkPpCollision (BITMAP.line[]), checkCollision matrix, killPlayer
  explosions.ts   generateExplosions(), blendFrame(), the 32 frames + blendMap, draw helper
  player.ts       setupPlayer, updatePlayer, makePlayerBullet, makeEnemyBullet, makePowerup
  render.ts       drawFrame, drawObject, drawStatusBar, starfield draw, blend draw of explosions
  shooter.ts      runShooter() generator, init/uninit, state singleton, level pump, lifecycle, hi-score, music wiring
  data.ts         (optional) thin accessors: spr(idx), A45 re-export, sfx ids
```

### Exported types (`types.ts`)

```ts
export const SO_PLAYER=1, SO_POWERUP=2, SO_ENEMY=3, SO_PLAYER_BULLET=4,
             SO_ENEMY_BULLET=5, SO_EXPLOSION=6, SO_SIGN=7
export const SF_NORMAL=0x01, SF_ION=0x02, SF_WAVE=0x04
export const SM_STRAIGHT=1, SM_GO_DELAY=2, SM_SIN_WAVE=3, SM_COS_WAVE=4, SM_BOSS_1=5

export interface TspaceObject {
  type:number; energy:number; image:number; flags:number; alive:number; hit:number
  fire_counter:number; score:number; movement_type:number
  x:number; y:number; vx:number; vy:number
  t:number; d1:number; d2:number; tx:number; ty:number
  bx:number; by:number; bw:number; bh:number
}
export interface TspaceStar { x:number; y:number; dx:number; color:number }
export interface TshooterData {
  level_offset:number; level_counter:number; event_counter:number
  guardian_active:number; difficulty:number
  score:number; show_score:number; lives:number
  power_gauge:number; power_level:number; player_wait:number
  ctrl: Tcontrol
}
export interface TshooterEvent {
  when:number; enemy_type:number; movement_type:number; num:number
  x:number; y:number; vx:number; vy:number; d1:number; d2:number
}
```

`energy`/`score` use plain JS `number` (the `long unsigned int` score never exceeds 2^53; `+1,000,000` and `(energy*diff)^2*1000` are safe). `image` stores an **A45 datafile index** for normal objects and a **frame index 0..31** for explosions — exactly as in C.

A `newObject()` factory returns a zeroed `TspaceObject` so pool slots are stable objects (mutated in place, never reallocated), matching the C struct-array model and avoiding GC churn.

## 2. Object-pool model + `runShooter()` generator

### Pools (`objects.ts`)

```ts
export const s_player: TspaceObject = newObject()
export const s_sign:   TspaceObject = newObject()
export const s_powerup   = Array.from({length:32}, newObject)
export const s_enemy     = Array.from({length:32}, newObject)
export const s_p_bullet  = Array.from({length:32}, newObject)
export const s_e_bullet  = Array.from({length:32}, newObject)
export const s_explosion = Array.from({length:32}, newObject)
export const s_star      = Array.from({length:64}, (): TspaceStar => ({x:0,y:0,dx:0,color:0}))

export function getFreeObject(arr: TspaceObject[]): TspaceObject | null {
  for (const o of arr) if (!o.alive) { o.hit=0; o.fire_counter=-1; o.movement_type=0; return o }
  return null   // pool full -> caller silently drops (matches NULL)
}
export function resetAllObjects(): void {
  for (const a of [s_powerup,s_enemy,s_p_bullet,s_e_bullet,s_explosion])
    for (const o of a) o.alive=0
  s_var.guardian_active = 0
}
```

Pools are module singletons, recreated logically by `resetAllObjects()`/re-init each entry (cheap; arrays persist, only `alive` flags cleared). `s_var` lives in `shooter.ts`.

### CRITICAL aliasing fidelity (waves §4)
`makeEnemyWave` must reproduce the double-allocation: grab slot `o = getFreeObject(s_enemy)` (does NOT set `alive` yet), then call `makeEnemy(type,y)` which **independently** calls `getFreeObject(s_enemy)` and returns the *same* slot (first `!alive`). Implement `makeEnemy` to return the object it allocated; in `makeEnemyWave` ignore that return and keep operating on `o` (they are the same reference), then overwrite `movement_type/x/y/vx/vy/t/d1/d2` per the SM switch. Net effect = identical to C.

### `runShooter()` — replaces the blocking `s_run_shooter`

A generator that **yields once per rendered frame**, draining all owed logic ticks first (mirrors `selectStartingLevel`/`play` in `flow.ts`). The 50 Hz cadence and `timer.game_count` are driven by `main.ts` (it calls `tick()` + advances the generator each rAF/interval), so the shooter does NOT own a timer; it consumes `timer.game_count` for bg scroll and yields like every other screen.

```ts
export function* runShooter(swap: BITMAP, a: Assets): Generator<unknown, number, unknown> {
  if (!initShooter(a)) { uninitShooter(); return -1 }       // load font/mod refs, gen explosions, reset s_var
  s_var.ctrl = game.ctrl
  let playing = 1, quit = 0
  setupPlayer()
  startSpaceMusic(0)                  // SPACEMOD order 0
  fadeMusic = 0
  drawFrame(swap, a); present(swap)
  yield* fadeInPal(100)
  timer.game_count = 0                // reset bg-scroll clock (C zeroes game_count here)
  activateSign(0, -1)                 // "Let's go"

  while (playing || s_sign.alive) {
    // ---- one logic tick ----
    if (fadeMusic) tickMusicFade()
    moveStars()
    if (s_player.alive) playing = updatePlayer(a) ? playing : playing  // updatePlayer never ends game directly
    for (const o of s_enemy)     if (o.alive) updateObject(o, a)
    for (const o of s_p_bullet)  if (o.alive) updateObject(o, a)
    for (const o of s_e_bullet)  if (o.alive) updateObject(o, a)
    for (const o of s_powerup)   if (o.alive) updateObject(o, a)
    for (const o of s_explosion) if (o.alive) updateObject(o, a)
    if (s_sign.alive) updateObject(s_sign, a)

    checkCollision(s_enemy, s_p_bullet, a)          // enemies vs player bullets
    checkCollision([s_player], s_powerup, a)        // pickups
    if (!key[KEY.SPACE]) checkCollision([s_player], s_e_bullet, a)  // debug invuln
    checkCollision([s_player], s_enemy, a)          // body hits

    pumpLevel()                                      // §11 event engine
    animateScore()
    playing = lifecycle(swap, a, playing)            // §15 player_wait + returns updated `playing`

    if (key[KEY.ESC]) { key[KEY.ESC]=false; const r = yield* pauseMenu(swap)
      if (r < 0) { playing=0; quit=1; s_sign.alive=0 } }
    // F12 screenshot: optional; skip or wire to existing screenshot helper

    // ---- render once ----
    drawFrame(swap, a); present(swap)
    yield
  }

  stopSpaceMusic()
  yield* fadeOutPalBlack(100)
  if (!quit) yield* doHiScore(swap, a)               // §7
  // restore palette for caller (menu re-fades in itself)
  return 0
}
```

**Logic/render coupling:** the C loop drains `cycle_count` owed ticks then renders. Because `main.ts` already advances exactly one logical step per `yield`, we run **one logic tick per yield** (the established pattern in this port — `play()` does the same). This is bit-equivalent at steady 50 Hz; we do not attempt sub-frame catch-up (the rest of the port doesn't either). `timer.game_count` increments once per tick in `main`, matching `game_count%160` bg scroll.

## 3. Movement modes + full wave table

### `s_level` (`waves.ts`) — transcribe the entire table verbatim

```ts
import { A45 } from '../game/data-index'
const { ENEMY01,…,ENEMY16 } = A45
export const s_level: TshooterEvent[] = [
  {when:1, enemy_type:ENEMY03, movement_type:SM_SIN_WAVE, num:5, x:160, y:20, vx:-0.5, vy:10, d1:2, d2:24},
  … // all rows from shooter:waves §2, in order, including the two boss rows
  {when:188, enemy_type:ENEMY15, movement_type:SM_BOSS_1, num:1, x:160, y:42, vx:-0.5, vy:20, d1:90,  d2:0},
  {when:188, enemy_type:ENEMY16, movement_type:SM_BOSS_1, num:1, x:173, y:20, vx:-0.5, vy:20, d1:103, d2:0},
  {when:189, enemy_type:-1, movement_type:0, num:0, x:0,y:0,vx:0,vy:0,d1:0,d2:0},   // restart marker
  {when:9999, enemy_type:0, movement_type:0, num:0, x:0,y:0,vx:0,vy:0,d1:0,d2:0},   // sentinel
]
```

(All ~150 rows copied exactly; helper script may generate this from the spec to avoid transcription error, then committed as static data.)

### `updateObject(o, a)` movement switch (`waves.ts`)

Use the engine fixed-point helpers (`fsin/fcos/itofix/fixtoi/ftofix/fixtof` from `engine/fixed.ts`, already 256/turn). Reproduce exactly:

```ts
switch (o.movement_type) {
  case SM_STRAIGHT: o.x+=o.vx; o.y+=o.vy; break
  case SM_GO_DELAY:
    if (o.x>o.d1 || o.d2===0) { o.x+=o.vx; o.y+=o.vy } else o.d2--
    break
  case SM_SIN_WAVE:
    o.x+=o.vx
    o.y = o.d2 + fixtoi(fmul(ftofix(o.vy), fsin(itofix(o.t)))); o.t+=o.d1
    break
  case SM_COS_WAVE:
    o.x+=o.vx
    o.y = o.d2 + fixtoi(fmul(ftofix(o.vy), fcos(itofix(o.t)))); o.t+=o.d1
    break
  case SM_BOSS_1:
    if (o.x>o.d1) { o.x+=o.vx; o.t=0; o.ty=o.y; o.tx=o.x }
    else {
      o.y = o.ty + fixtoi(fmul(ftofix(o.vy), fsin(itofix(o.t))))
      o.x = o.tx - fixtoi(10 * fsin(itofix(o.t>>1)))   // int*fixed, then fixtoi truncates
      o.t++
    }
    break
  default: o.x+=o.vx; o.y+=o.vy
}
```

**`fmul`** is not in `fixed.ts` — add it: `export const fmul = (a:number,b:number) => Math.floor(a/65536*b)` (16.16 multiply with C truncation toward zero; match Allegro `fixmul` semantics — implement as `(a*b)/65536` then truncate). For `10 * fsin(...)` the C does plain `int * fixed`; replicate as `10 * fsin(...)` then `fixtoi` (= `Math.floor(.../65536)`); note C `fixtoi` rounds — but here the original uses `fixtoi` which in Allegro **rounds**, not truncates. **Decision:** match Allegro `fixtoi` (round to nearest) by defining a separate `fixtoiRound`, and audit whether the existing `fixtoi` (currently `Math.floor`) is used elsewhere in a way that must round. Use `fixtoiRound` inside shooter movement to bit-match wave Y; keep the existing `fixtoi` untouched for other callers. (See Risk §1.)

Off-screen cull, boss-leave guardian decrement, hit-handling, firing, and explosion-advance: implement exactly per shooter:waves §6.7–6.11 (firing patterns by `image` for ENEMY04/05/06/07/15/16; ENEMY15 ring uses angles `i-6` for `i=0,32,…,224`, reload `200+rand()%50`; default reload `100+rand()%50`). `rand()` = engine LCG (`engine/rand.ts`).

### `makeEnemy` / `makeEnemyWave`
Transcribe shooter:waves §4–5 tables exactly (per-type energy/flags/fire_counter/bb tweaks; tail `energy*=difficulty; score=energy*energy*1000; y=y`). Sprite w/h via `spr(image).w/.h` (the a45 BITMAP). Phase stagger `t = 2*i*spr(image).w` for SIN/COS.

## 4. Pixel-perfect collision (`collision.ts`) — exact reuse of `BITMAP.line[]`

Port `s_check_pp_collision` byte-for-byte against `BITMAP` (transparent index = 0):

```ts
export function checkPpCollision(s1:BITMAP, x1:number, y1:number,
                                 s2:BITMAP, x2:number, y2:number): boolean {
  // AABB on FULL bitmap dims (not bb fields)
  if (x1>=x2+s2.w || x2>=x1+s1.w || y1>=y2+s2.h || y2>=y1+s1.h) return false
  let dx1, dx2, dy1, dy2
  if (x1>x2){dx1=0;dx2=x1-x2}else{dx1=x2-x1;dx2=0}
  if (y1>y2){dy1=0;dy2=y1-y2}else{dy1=y2-y1;dy2=0}
  let maxw = Math.min(s1.w-dx1, s2.w-dx2) - 1
  let maxh = Math.min(s1.h-dy1, s2.h-dy2) - 1
  // forward-iteration equivalent (spec §2.6): pair (fx+c,fy+r) with (dx2+c,dy2+r)
  const fx=dx1, fy=dy1
  for (let r=0;r<=maxh;r++){
    const l1=s1.line[fy+r], l2=s2.line[dy2+r]
    for (let c=0;c<=maxw;c++)
      if (l1[fx+c]!==0 && l2[dx2+c]!==0) return true
  }
  return false
}
```

`maxw/maxh` clamping guarantees in-bounds `line[]` access. Positions passed are `(int)o.x,(int)o.y` (use `Math.trunc`/`|0`).

### `checkCollision(arrayA, arrayB, a)` — the matrix (collision-fx §3)
Loop A alive × B (alive && !hit). On `checkPpCollision(spr(A.image),Ax,Ay, spr(B.image),Bx,By)`, branch on `(A.type,B.type)`:

- **ENEMY × PLAYER_BULLET:** set `B.image=A45.BULLET_HIT; B.hit=1; B.y += -5 + (B.bh>>1); B.x += 3` (consume always). If `A.flags & B.flags`: `A.energy -= B.energy; A.hit=1`; on `energy<=0` compute center `cx=Ax+A.bx+(A.bw>>1)`, `cy=Ay+A.by+(A.bh>>1)`, `A.alive=0`; if BOSS_1 → `guardian_active--`, `playSoundId(SMPL_E_DIE)`; `playSoundIdEx(SMPL_SHOOT,100,600,0)`; `makeExplosion(cx,cy)`; powerup drop if `rand()%100>85 || A.image===ENEMY14`; `score+=A.score`; if `A.image===ENEMY08` spawn 4 spread enemy bullets. Else `playSoundId(SMPL_HIT)`.
- **PLAYER × ENEMY / PLAYER × ENEMY_BULLET:** `killPlayer(a)`.
- **PLAYER × POWERUP:** `power_gauge++`; if `>=6`: reset 0; if `power_level===7` `score+=1_000_000` else `power_level = Math.min(power_level+1, 7)` (faithful net of the buggy `MIN(power_level++,7)`); `playSoundId(SMPL_HEART)` else `playSoundId(SMPL_STAR)`; `B.alive=0`.

Integer divisions use `>>1` / `Math.trunc` (truncate toward zero — C semantics; all values here ≥0 so `>>1` is exact).

`killPlayer(a)`: `s_player.alive=0`; `makeExplosion(playerCx,playerCy)`; `player_wait=100`; `playSoundIdEx(SMPL_SHOOT,100,600,0)`.

## 5. Procedural explosion frames + blend map (`explosions.ts`)

We have **no Allegro translucency table / COLOR_MAP / DRAW_MODE_TRANS**. Specify the exact equivalents:

### Generation (`generateExplosions`) — once at init
Allocate 32 `BITMAP(32,32)` (index 0 = transparent). Build into a scratch `tmp = BITMAP(32,32)`:
1. `clearBitmap(tmp)`; `circlefill(tmp,15,15,10,31)`.
2. For `i=0..31`: if `i<10 && (i&1)`: `x=10+rand()%12; y=10+rand()%12; c=rand()%7+3; circlefill(tmp,x,y,c,44); circle(tmp,x,y,c,3)`. Then `blendFrame(tmp)` (3×3 box blur, in-place, skip border, `sum9/9` integer). Then build frame: `clearBitmap(frame)`; for each pixel `c=Math.min(getpixel(tmp,x,y)>>3,4)`; `if(c>1) putpixel(frame,x,y,c)`.

`rand()` = engine LCG. Because frames depend on RNG, **seed the LCG to a fixed value at init** (`srand(SOME_CONST)`) so explosions are deterministic and reproducible, then restore the prior seed — OR simply accept the shared global LCG state (C also shares it). **Decision:** generate at init *before* any gameplay rand calls, using whatever LCG state exists; do not reseed (matches C, which generated from the live `rand()`). Frames are cached for the whole session and regenerated on each shooter entry.

`blendFrame` must be **in-place** (later pixels read already-updated neighbors) to match C output.

### The blend map (no COLOR_MAP available)
Define the 5×5 saturating-add LUT verbatim as a `Uint8Array[5]` indexed `[src][dst]`:
```
0 1 2 3 4 / 1 1 2 3 4 / 2 2 3 4 4 / 3 3 4 4 4 / 4 4 4 4 4
```
Explosion frames only contain src ∈ {2,3,4}; the framebuffer background under them is space bg + stars (indices fall in the 0..4 ramp where defined).

### Translucent draw (replaces `draw_trans_sprite` + COLOR_MAP)
Add a dedicated `drawTransSpriteBlend(dst, frame, dx, dy, blend)` in `explosions.ts` (NOT a generic blit shim): for each frame pixel `src!==0`, read `dst` pixel `d`, write `blend[src][min(d,4)]` (clamp `d` to 0..4 for table lookup; if `d>4`, treat as `4` — i.e. already-bright stays bright, the saturating-add semantics). This exactly reproduces Allegro `DRAW_MODE_TRANS` with `s_blend_map` for the value ranges that occur. The 3 expanding outline `circle`s (radii `image+9/8/7`, colors `c/c-1/c-2`, `c=(energy+8)>>3`) are drawn in **solid** mode with the existing `circle()` before the blended sprite, exactly per collision-fx §6.3.

## 6. Music (SPACEMOD) + SFX wiring

### SPACEMOD as a second module
The audio backend (`engine/audio.ts`) currently loads only `MSC_GAME`. Extend it minimally:
- Load `music.json.SPACEMOD` (`SPACEMOD.mod`) bytes alongside `MSC_GAME` at `initAudio`.
- Add a backend method `startMusicModule(which:'game'|'space', order:number)` (or a second player instance). Simplest faithful approach: keep a second `ChiptuneJsPlayer` (or swap `moduleBytes`) for SPACEMOD; on `startSpaceMusic(order)` → play SPACEMOD bytes, `setOrderRow(order,0)`. The C calls `dumb_it_start_at_order(s_duh, 2, 0)` → **order 0**, stereo. So `startSpaceMusic(0)`.
- Expose `setMusicVolume(v)` so the game-over fade can multiply by 0.98/tick.
- `AudioBackend` interface in `sound.ts` gains `startMusicModule`/`setMusicVolume` (optional methods; the shooter calls thin wrappers `startSpaceMusic`/`stopSpaceMusic`/`tickMusicFade` added to `sound.ts`).

`tickMusicFade()`: `musicVol *= 0.98; setMusicVolume(musicVol)`. Init `musicVol = MUSIC_VOLUME/255` at `startSpaceMusic`.

On exit: `stopSpaceMusic()` then the menu restarts `MOD_MENU_SONG` on the main module.

### SFX
All ids already exist in `sound.ts`: `SMPL_SPIT` (player fire), `SMPL_SHOOT` (death, via `playSoundIdEx(...,100,600,0)`), `SMPL_HIT` (bullet bounce), `SMPL_E_DIE` (boss death), `SMPL_STAR`, `SMPL_HEART`. Use `playSoundId` / `playSoundIdEx` from `sound.ts` directly. `SMPL_SHOOT` exists and maps to obj 17 in the backend — confirmed available.

## 7. Entry from flow.ts (F1 / -101) + return + hi-score

### F1 secret in `selectStartingLevel`
Add F1 handling so it returns the sentinel `-101 + 1 = -100`? Match the existing convention: `selectStartingLevel` returns `startLevel`, and the caller does `level = (yield* selectStartingLevel()) - 1`. The C secret is `start_level -100 -> -101`. Implement: inside `selectStartingLevel`'s key loop add `if (c === KEY.F1-code) return -100` (so caller computes `level = -101`). Concretely, detect F1 via the `key[]` array (function keys aren't ASCII from `readkey`): `if (key[KEY.F1]) { key[KEY.F1]=false; playSound(SMPL_MENU); return -100 }`. Returning `-100` makes `level === -101` in `doMainMenu`.

### Dispatch in `doMainMenu`
Replace the stub comment:
```ts
level = (yield* selectStartingLevel(swap, a)) - 1
yield* fadeOutPal(100)
if (level === -2) { gameStatus = status = GS_QUIT_GAME }
else if (level === -101) {
  yield* runShooter(swap, a)          // blocks until game-over/quit, runs own hi-score
  startMusic(MOD_MENU_SONG)
  yield* fadeInPal(100)               // back to title/menu
  gameStatus = status = GS_QUIT_GAME  // fall out of campaign loop -> back to menu top
}
```
`runShooter` self-contains its fades, music, and hi-score; after it returns we restart menu music and let `doMainMenu` fall through to the menu (set status so the campaign `while` doesn't run a level). Verify the exact `status` value that routes cleanly back to the title — use the same path the ESC-quit (`GS_QUIT_GAME`) uses, which the existing code already handles by exiting to scores/menu.

### Hi-score (`doHiScore` in `shooter.ts`) — reuses `hiscore.ts` "space" table
```ts
const post: Thisc = { level: 0, name: '', score: s_var.score }
if (qualify(hiscores.space, post)) {
  post.name = yield* getPlayerName(swap, a)     // reuse flow.ts name entry (export it)
  enterTable(hiscores.space, post)
  sortTable(hiscores.space)
  saveHiscores(hiscores)
  yield* showScores(swap, a, hiscores.space)    // reuse existing score-table screen
}
```
`hiscores.space` already exists (`hiscore.ts` `Hiscores.space`, seeded `Lola 3000000`). `getPlayerName` and the score-display screen live in `flow.ts`; **export** `getPlayerName` (and the scores view) or factor a small shared `nameEntry`/`showScores` helper so `shooter.ts` can call them without duplicating. C uses `SPACE_FONT` for name entry; for parity, parameterize `getPlayerName` to accept the font (`fonts.get('SPACE_FONT')`) and bg (`a45.get('BG1')`), defaulting to the campaign font/bg. `level` is fixed 0 for shooter scores (the space table's `drawHiscTable` is called with `showLevel:false`).

## 8. Render (`render.ts`) — `drawFrame` order (assets §10, core §11)

1. **Background** `BG1` (a45) scrolling: `blit(BG1, swap, 0,0, -(timer.game_count%160),0, 160,120)` then `blit(BG1, swap, 0,0, 160-(g%160),0, …)`. (`blit` already clamps source to 113 h.)
2. **Stars:** 64× `putpixel(swap, x, y, color)`.
3. Powerups, enemies, player (if alive), player bullets, enemy bullets — via `drawObject`.
4. **Sign** (if alive): `drawSprite(swap, sign.d1 ? gameOverSign : letsGoSign, x, y)`. The "let's go"/"game over" banners come from the **main game** asset module (`get_letsgo_sign`/`get_gameover_sign`); reuse the existing accessors used by `showLetsGo`/`showGameOver` in `flow.ts` (export/share them).
5. **Explosions:** for each alive, draw 3 outline circles (solid) + `drawTransSpriteBlend(swap, explFrame[image], x, y, blendMap)`.
6. **Status bar** at (0,109): `blit(STATUSBAR, …,0,109,160,11)`; lives icons `ST_LIFE` at `3+i*8,112`; 5 stars `ST_STAR_ON/OFF` at `36+i*8,112` (`i<power_gauge`); score via `SPACE_FONT`: zero-padded 11-wide in color 3 with `textprintfRight(…,160,111,…)`, overlaid by non-padded actual `show_score` in color 4 if nonzero. Use `textprintfRight` from `engine/text.ts`.

`drawObject`: explosion branch as above; otherwise `if (!o.hit || o.type===SO_PLAYER_BULLET) drawSprite(swap, spr(o.image), x, y)` else `drawSpriteTinted(swap, spr(o.image), x, y, 4)` (this is the `draw_character(...,4)` white-flash — `drawSpriteTinted` is the exact analog).

`spr(idx)` = `a.a45ByIndex[idx]!`.

## 9. Player (`player.ts`)
`setupPlayer`, `updatePlayer` (bounds `bx1=0,by1=-6,bx2=130,by2=85`; static `shoot_delay` held as a module-scope `let`; friction `vx*=0.8` etc.; firing pattern by `power_level` → `makePlayerBullet`), `makePlayerBullet`, `makeEnemyBullet`, `makePowerup`, `makeExplosion`, `activateSign` — all transcribed verbatim from core §6/§7/§15 and waves §7. Player bb set once in `initShooter`: `image=SHIP; bx=0; by=6; bw=spr.w-1; bh=spr.h-10; type=SO_PLAYER; alive=1`. `is_up/down/left/right/fire/jump` via `pollControl(s_var.ctrl)` + the `isUp…` helpers from `control.ts`.

## 10. Lifecycle (`shooter.ts`, core §9 death/respawn)
`lifecycle(swap,a,playing)` implements the `player_wait` countdown: at `==50` lose life + `power_gauge=0`; if `lives===0` → `activateSign(1,-1); fadeMusic=1; playing=0; player_wait=999999`; else `yield`-based fades around `resetAllObjects()` + rewind (`level_counter=-40; level_offset=max(level_offset-8,0)`; back up `event_counter` to the matching `when`; re-`activateSign(0,-1)`). At `==1` → `setupPlayer()`. Then `if(player_wait) player_wait--`. Because this contains `fadeOut/fadeInPalBlack` generators, `lifecycle` is itself a generator (`yield*`-ed from `runShooter`) — acceptable, fades pause the action exactly as C's blocking fades do.

## 11. Level pump (`pumpLevel`, core §9 / waves §3)
```ts
if (!s_var.guardian_active) s_var.level_counter++
if (s_var.level_counter >= 80) {
  s_var.level_counter = 0
  while (s_level[s_var.event_counter].when === s_var.level_offset) {
    const e = s_level[s_var.event_counter]
    if (e.enemy_type < 0) { s_var.event_counter=0; s_var.level_offset=0; s_var.difficulty++ }
    else { makeEnemyWave(e); s_var.event_counter++ }
  }
  s_var.level_offset++
}
```

## 12. Risk list (concrete mitigations)

1. **Fixed-point trig exactness (highest risk).** The existing `fixed.ts` `fixtoi = Math.floor`, but Allegro `fixtoi` **rounds to nearest** (`(x+0x8000)>>16` for positive, with proper handling of sign). Wave Y (`d2 + fixtoi(fmul(...))`) and boss X (`tx - fixtoi(10*fsin(...))`) depend on rounding; using `floor` will shift sprites by up to 1px and accumulate visible phase drift. **Mitigation:** add `fixtoiRound` and `fmul` (Allegro `fixmul` = `(int64)(a)*(b) >> 16` truncating) and use them *only* in shooter movement; unit-test against a few known `(t,vy)` pairs. Do **not** change the shared `fixtoi` (other ported code may rely on its current behavior). `fsin/fcos` already match (round). Validate ENEMY15 ring angles `i-6` produce the same 8 velocity pairs.
2. **Explosion blend without translucency tables.** No COLOR_MAP exists. Replicated via the explicit 5×5 LUT + custom `drawTransSpriteBlend`. Risk: background pixels with palette index >4 under an explosion (the table only defines 0..4). C's `s_blend_map` is uninitialized for those and Allegro would index out of the 5×5 region (garbage) — but in practice explosions overlay the space bg/stars which sit in 0..4. **Mitigation:** clamp `dst` to 4 for the lookup (`blend[src][min(d,4)]`), giving the saturating-bright result; visually correct for the space scene. Note explosion frames themselves only carry 2..4. Accept minor divergence on rare bright-bg overlaps.
3. **Collision coordinate math.** `checkPpCollision` uses **full bitmap w/h** for AABB and `BITMAP.line[]` for pixels — `bx/by/bw/bh` are only for centers. Easy to mistakenly use bb in AABB. **Mitigation:** the ported function takes only `(spr,x,y)` pairs, never bb; centers computed separately at call sites. Positions truncated with `|0` (C `(int)` cast = truncate toward zero; all positions can be negative for off-screen spawns, so use `Math.trunc`, not `Math.floor`).
4. **The boss (`SM_BOSS_1` + `guardian_active`).** Two halves; the script clock freezes while `guardian_active>0`. Decrement on both death (collision) **and** off-screen leave (`updateObject`). If a decrement is missed, the level freezes forever. **Mitigation:** centralize the decrement; assert `guardian_active>=0`; the restart marker (`when=189`) only reachable once both bosses gone. Also reproduce the `tx/ty` latch-during-approach precisely (they update every approach tick, so they hold the final anchor when `x<=d1`).
5. **`makeEnemyWave` double-allocation aliasing.** Documented; if `makeEnemy` is refactored to not re-grab the same slot, movement params land on the wrong object. **Mitigation:** keep `makeEnemy` allocating via `getFreeObject` and return that ref; `makeEnemyWave` operates on the pre-grabbed `o` (identical ref) and overwrites the SM fields after.
6. **`vy` is amplitude (not velocity)** in SIN/COS/BOSS_1 and can be negative; **`d2` repurposed** to `e.y` for waves. Easy to mis-map in the table/factory. **Mitigation:** the `s_make_enemy_wave` switch sets these explicitly per spec §4.
7. **ENEMY11/12 `flags=0` are invulnerable** (`A.flags & B.flags` always 0). Don't "fix" it.
8. **Second music module + per-tick volume fade.** The backend wasn't built for two modules; adding SPACEMOD risks racing the existing `MSC_GAME` player. **Mitigation:** dedicated second `ChiptuneJsPlayer` for SPACEMOD or full stop/swap of `moduleBytes` on entry/exit; ensure `stopSpaceMusic` + menu `startMusic(MOD_MENU_SONG)` cleanly hand back.
9. **Score as `number`.** `(100*diff)^2*1000` grows with difficulty; at diff ~15 boss score ≈ 2.25e9 — still exact in `number`. Safe well beyond any reachable difficulty.

### Files to touch outside `src/shooter/`
- `web/src/game/flow.ts`: F1 in `selectStartingLevel`, `-101` dispatch in `doMainMenu`, export `getPlayerName` + score-view + `get_letsgo/gameover_sign` accessors.
- `web/src/engine/fixed.ts`: add `fmul`, `fixtoiRound`.
- `web/src/engine/sound.ts` + `web/src/engine/audio.ts`: SPACEMOD second module, `startMusicModule`/`setMusicVolume`, wrappers `startSpaceMusic`/`stopSpaceMusic`/`tickMusicFade`.
- `web/src/game/hiscore.ts`: already has `space` table — no change beyond using it.