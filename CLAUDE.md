# wiz

Online multiplayer 2D platformer PvP (spell combat, movement abilities). Server-authoritative netcode with client prediction; browser (Phaser) + Electron/Steam.

## Layout
- `packages/sim` — deterministic simulation. No Phaser, DOM or Node APIs. Shared by client and server.
- `packages/maps` — the levels (`MapEntry`: sim `def` + presentation-only `theme` id, `labels` and `lamps`). Shared by client and server. New level: one file plus an entry in `MAPS`; load it with `?map=<id>` or the server's `MAP`.
- `packages/protocol` — binary wire messages (`encodeClient`/`decodeServer`…, `ProtocolError` on anything malformed), `Connection` transport interface, `LoopbackNetwork` (seeded in-memory network with latency/jitter/loss). Designed for unreliable delivery: inputs sent redundantly by tick, snapshots carry their tick, only the handshake is reliable.
- `packages/server` — `Match` (authoritative, runtime-agnostic: no sockets/timers; per-player `InputBuffer`, rate limits, bots) typechecked without Node types; `src/main.ts` + `src/node/` are the Node WebSocket host (`tsconfig.node.json`).
- `packages/game` — the client (Phaser 4 + Vite). Owns no gameplay logic. Layers, enforced by eslint `no-restricted-imports`:
  - `core/` — framework-free (typechecked without DOM via `tsconfig.core.json`): `Session` interface (`pump`, `tick`, `view`, `clockScale`), `LocalSession`, `OnlineSession` (prediction + reconciliation, clock nudging to keep input slack ≥ measured jitter, remote players interpolated from snapshots, all projectiles drawn at the predicted present with remote casts blended in from the caster, fills `viewDelay`; hit/death/respawn events come from snapshot diffs), `GameLoop`, `FixedStepper`, `RenderView` (interpolated, in px), `EventQueue` (dedupes re-simulated events by `eventKey`).
  - `input/` — devices → `InputFrame` per local slot (`KeyboardDevice`/`PointerDevice` latch taps, `KeyboardSource` + `bindings` with optional mouse aim via an injected `AimOrigin`, `LocalInputs`). No Phaser, never reads game state.
  - `render/` — Phaser only here: `GameScene` (thin; loads atlases in `preload`; `aimOrigin()` for mouse aim), `WorldRenderer` (composes the level's art from its theme, or `DebugTerrain` flat collision polygons — `players/` bodies — `SpriteBodies` from a character atlas or `DebugBodies` hitbox boxes, chosen by `?gfx=debug` or a missing atlas — `world/ProjectileRenderer`, `players/Nameplates` bars), `EffectsRenderer` (explosions, damage numbers, KOs from events), `spellLooks.ts` (colours and light per `SpellId`), `CameraController` (frames all local players). Reads `RenderView`, never a `Simulation`.
  - `render/deco/` — the level's look, generated in code (no art files): `palette.ts` (colour scheme, `EMERALD`), `materials.ts` (canvas-painted tileable textures), `edges.ts` (pure: which outline parts face open air and get gold trim). Terrain never draws outside a solid's collision shape.
  - `render/world/themes/` — what a map's `theme` id looks like: a `LevelTheme` picks palette, terrain, scenery and default look (`emerald.ts`). `THEMES` must cover every `ThemeId`. `WorldRenderer` knows no particular theme.
  - `render/world/scenery/` — decoration around the terrain, one `Scenery` per file: `Hall` (parallax arches, optional stained glass), `PatternWall` (alternative background), `PitLight` (haze from pits found by `findPits`), `Lamps` + `Lighting` (dark level lit by the map's `lamps`: light and ground shadows baked per change of settings by the pure `deco/light.ts`, multiplied over the terrain but below players and spells, so darkness never hides them), `Dust`, `RailCaps`. Options still being compared are listed in `look.ts` and switched from the debug "Level look" panel (keys 1–5, plus light sliders). Updated after the camera (`WorldRenderer.updateScenery`) so nothing lags the view.
  - `render/anim/` — pure (no Phaser, lint-enforced): `CharacterDef` data (atlas, feet anchor, scale, clips per `PlayerAnim`) and `pickPlayerLook` (animation from state only, never events, so it survives rollback and works for remote players; returns a preference list so missing art falls back).
  - `net/` — transports and hosts: `WebSocketConnection`, `SimulatedServer` (real `Match` in-page over `LoopbackNetwork`).
  - `debug/` — optional `SceneLayer`s: overlay, HUD (incl. net stats), hotkeys, tuning panel (offline only). Nothing imports it except `main.ts`.
  - `launch.ts` — `GameOptions` (mode, level, graphics, autopilot) and `optionsFromUrl`, the only code that reads the URL. A menu would build the same object.
  - `main.ts` — composition root: `startGame(options)` picks session and input sources and returns a function that ends the game.
  - `art/<category>/<asset>/<animation>/*.png` — source art (frames in file-name order, optional `pack.json` `{downscale, padding}`); `npm run art` packs it into trimmed atlases in `public/assets/<category>/<asset>.{png,json}` (Phaser JSON hash, frames `<animation>/<i>`). Commit both; output is deterministic. Packer: `scripts/pack-art-lib.mjs` (pure, tested) + `scripts/pack-art.mjs` (CLI).
- Planned: WebTransport transport (start with `@fails-components/webtransport`, Go/Rust gateway as plan B), delta snapshots, `apps/desktop`.

## Commands
- `npm run dev` — game client at http://localhost:5173. URL modes: `?players=2` local 2P · `?net=sim&rtt=120&jitter=20&loss=5&bots=2` in-page server over a simulated network · `?server=ws://localhost:8787` real server
- `npm run dev:lan` — same, reachable from other devices on the LAN (PowerShell strips a bare `--`, so use this rather than `npm run dev -- --host`)
- `npm run dev:server` — Node match server (env: `PORT`, `MAP`, `BOTS`, `SNAPSHOT_INTERVAL`)
- `npm run art` — repack `packages/game/art` into `packages/game/public/assets` after adding or changing art
- `npm run check` — typecheck + lint + tests
- `npx vitest run` — tests only

Local Node is 22.11, below Vite 8's minimum (22.12), so `packages/game` pins Vite 6.

## Sim rules (enforced by eslint where possible)
- All state is int32 in `SimState`; positions in units of 1/256 px (`SUBPX`), velocities in units/tick, timers in ticks (60 Hz).
- No `/` (use `idiv`), no `Math.sin/sqrt/random/...`, no `Date`/`performance`, no `**`. Floats only in `fixed.ts` authoring helpers.
- Randomness only via `rng.ts` (state lives in `SimState.rng`).
- Player input is `InputFrame { buttons, aim, viewDelay }` (wire format `encodeInput`/`decodeInput`, 5 bytes); untrusted input goes through `sanitizeInput`.
- Trig only via `sinA`/`cosA` (committed table in `trig-table.ts`, regenerate with `node packages/sim/scripts/gen-trig.mjs`).
- Spells are data: `SpellDef` (flat ints, part of `SimConfig`, serialized + hashed), listed in `spells.ts` by `SpellId` (append only).
- Buttons cast slots, not spells: `SPELL_SLOTS` ties a button to the `PlayerState` fields for the equipped spell and its cooldown. `addPlayer(id, loadout)` equips; `config.loadout` is the default. `casting.ts` runs the behaviour for the spell's `SpellKind`.
  - New spell: `SpellId` + `SpellDef` in `spells.ts`, a look in `render/spellLooks.ts`, put it in a loadout. New kind: a behaviour in `casting.ts`. New slot: a row in `SPELL_SLOTS`, its button and state fields, an action in `input/bindings.ts`.
- Player stats are data too (`PlayerConfig`), one set for everybody until there are classes.
- Projectiles, damage, death and respawn live in `combat.ts`; step order is platforms → movement → casting → projectiles → history.
- Lag compensation: projectiles store `rewind = min(viewDelay × rewindPct / 100, maxRewindTicks)` at spawn and test hits against targets' `hx/hy` position history (`HISTORY_TICKS`).
- State has entity tables (`players`, `projectiles`). Projectile identity is (owner, spawnTick, slot) — identical on client and server.
- New state fields: add to the interface AND `PLAYER_FIELDS` (compile error otherwise), bump `STATE_VERSION`.
- Moving hazards/platforms are pure functions of the tick (`PathDef`), not state.
- The core never rolls back on its own; rollback = `restore(snapshot)` + `step()` in the netcode layer.
- `test/__snapshots__` holds golden replay hashes. If a change intentionally alters sim behaviour, regenerate with `npx vitest run -u` and say so in the commit.

## Netcode rules
- Tick T means "apply inputs labelled T, produce state T+1" on both client and server.
- Never trust the client: everything decoded goes through `decode*` + `sanitizeInput`; servers must survive any bytes (see fuzz test in `packages/protocol/test`).
- Netcode behaviour is tested in-process over `LoopbackNetwork` with a fake clock (`packages/game/test/online.test.ts`); add a test there for any netcode change.
