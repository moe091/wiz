# wiz

Online multiplayer 2D platformer PvP (spell combat, movement abilities). Server-authoritative netcode with client prediction; browser (Phaser) + Electron/Steam.

**Before touching anything online, or adding any spell, ability or mechanic, read `docs/ARCHITECTURE.md`**: the agreed server design (main server, game servers, lobbies, rounds), the netcode model, and a checklist every new mechanic must pass. Netcode quality is the project's top priority. Keep that file up to date with decisions. Ideas for later (equipment, powerups, points, levels) are in `docs/IDEAS.md`: nothing there is decided. New to the project: start with `docs/handoff/START.md`; keep `docs/handoff/` up to date when plans or decisions change.

## Layout
- `packages/sim` — deterministic simulation. No Phaser, DOM or Node APIs. Shared by client and server.
- `packages/maps` — the levels (`MapEntry`: sim `def` + presentation-only `theme` id, `labels` and `lamps`). Shared by client and server. New level: one file plus an entry in `MAPS`; load it with `?map=<id>` or the server's `MAP`. Helpers in `authoring.ts`.
- `packages/protocol` — binary wire messages (`encodeClient`/`decodeServer`…, `ProtocolError` on anything malformed), `Connection` transport interface, `LoopbackNetwork` (seeded in-memory network with latency/jitter/loss), `mainServerApi.ts` (the main server's HTTP/JSON types and validators). Designed for unreliable delivery: inputs sent redundantly by tick, snapshots carry round and tick; what is sent once (handshake, roster, scores, round start/end) is reliable.
- `packages/server` — game server. `GameServer` (many lobbies, routes a ticket to its lobby, contains failures) → `Lobby` (members, names, bots, round → intermission → round) → `Round` (fresh `Simulation` + `Scoreboard`), with rules in a `GameMode` (`freeForAll`). `bots.ts`: `BotBrain`, one simple opponent (easy, medium, hard: the numbers in `SKILLS`) used by server bots and by the client's autopilot (`?auto=1`). `navigation.ts`: `NavGrid` (a level as a grid, made once per map) and `Navigator` (one bot's way to its target, or to a random spawn so that they spread out). `ClientLink` decodes and rate-limits one client. All runtime-agnostic (no sockets/timers) and typechecked without Node types; `src/main.ts` + `src/node/` are the Node WebSocket host (`tsconfig.node.json`), which reports to the main server.
- `packages/main-server` — main server (HTTP): `LobbyDirectory` (lobbies known from game server heartbeats, in memory), join replies `{ url, ticket }`. Never carries gameplay traffic.
- `packages/game` — the client (Phaser 4 + Vite). Owns no gameplay logic. Layers, enforced by eslint `no-restricted-imports`:
  - `core/` — framework-free (typechecked without DOM via `tsconfig.core.json`): `Session` interface (`pump`, `tick`, `view`, `clockScale`), `LocalSession`, `LobbyClient` (the connection to a lobby: names, scores, results, clock; outlives rounds), `OnlineSession` (one round, created by `LobbyClient`: prediction + reconciliation, clock nudging to keep input slack ≥ measured jitter, remote players interpolated from snapshots at the time given by `PlaybackClock` (delay adapts to how unevenly snapshots arrive), all projectiles drawn at the predicted present with remote casts blended in from the caster, fills `viewDelay`; hit/death/respawn events come from snapshot diffs), `GameLoop`, `FixedStepper`, `RenderView` (interpolated, in px), `EventQueue` (dedupes re-simulated events by `eventKey`).
  - `input/` — devices → `InputFrame` per local slot (`KeyboardDevice`/`PointerDevice` latch taps, `KeyboardSource` + `bindings` with optional mouse aim via an injected `AimOrigin`, `LocalInputs`). No Phaser, never reads game state.
  - `render/` — Phaser only here: `GameScene` (thin; loads atlases in `preload`; `aimOrigin()` for mouse aim), `WorldRenderer` (composes the level's art from its theme, or `DebugTerrain` flat collision polygons — `players/` bodies — `SpriteBodies` from a character atlas or `DebugBodies` hitbox boxes, chosen by `?gfx=debug` or a missing atlas — `world/ProjectileRenderer` (balls; `SpikeRenderer` for looks with `shape: 'spike'`), `world/StrokeRenderer` (paths of drawn spells), `players/DashTrails` (aurora and after-images, from state), `players/Chills` (frost on slowed players, from state), `players/Nameplates` bars), `EffectsRenderer` (explosions sized from the splash radius, numbers for damage the local player deals (gold) and takes (red), KOs from events), `Fire` (particle trails and bursts in a spell's colours), `textures.ts` (small painted textures), `spellLooks.ts` (shape, colours, drawn radius, light and icon per `SpellId`), `CameraController` (frames all local players). Reads `RenderView`, never a `Simulation`.
  - `render/deco/` — the level's look, generated in code (no art files): `palette.ts` (colour scheme, `EMERALD`), `materials.ts` (canvas-painted tileable textures), `edges.ts` (pure: which outline parts face open air and get gold trim). Terrain never draws outside a solid's collision shape.
  - `render/world/themes/` — what a map's `theme` id looks like: a `LevelTheme` picks palette, terrain, scenery and default look (`emerald.ts`). `THEMES` must cover every `ThemeId`. `WorldRenderer` knows no particular theme.
  - `render/world/scenery/` — decoration around the terrain, one `Scenery` per file: `Hall` (parallax arches, optional stained glass), `PatternWall` (alternative background), `PitLight` (haze from pits found by `findPits`), `Lamps` + `Lighting` (dark level lit by the map's `lamps`: light and ground shadows baked per change of settings by the pure `deco/light.ts`, multiplied over the terrain but below players and spells, so darkness never hides them), `Dust`, `RailCaps`. Options still being compared are listed in `look.ts` and switched from the debug "Level look" panel (keys 1–5, plus light sliders). Updated after the camera (`WorldRenderer.updateScenery`) so nothing lags the view.
  - `render/anim/` — pure (no Phaser, lint-enforced): `CharacterDef` data (atlas, feet anchor, scale, clips per `PlayerAnim`) and `pickPlayerLook` (animation from state only, never events, so it survives rollback and works for remote players; returns a preference list so missing art falls back).
  - `net/` — transports and hosts: `WebSocketConnection`, `SimulatedServer` (real `GameServer` in-page over `LoopbackNetwork`), `MainServerClient` (lobby list, joining).
  - `ui/` — menus and match UI as plain DOM fed with data: `Menu` (with the controls list; keep it in step with `input/bindings.ts`), `MatchUi` (clock, place and kills, ping in clean view, scoreboard on Tab, end screen), `AbilityBar` (cooldown icons for the dash and spells whose look has an `icon`, in every mode), `HurtPulse` (red screen edge when you take damage), `fullscreen.ts` (Alt+Enter and the menu button), `KillBanner` ("You killed…", "Killed by…").
  - `debug/` — optional `SceneLayer`s: overlay, HUD (incl. net stats), hotkeys, tuning panel (offline only); `cleanView.ts` hides all of it (U, `?clean=1`; a built page has debug UI only with `"debug": true` in the deploy config, and starts with it hidden). Nothing imports it except `startGame.ts`.
  - `launch.ts` — `GameOptions` (mode, name, graphics, autopilot) and `optionsFromUrl`, the only code that reads the URL. No game in the URL means the menu.
  - `startGame.ts` — composition root of a game: picks session and input sources, `Stage` keeps the scene while the map stays the same and builds the next map during the intermission, returns a function that ends the game. `main.ts` — entry: goes between the menu and a game.
  - `art/<category>/<asset>/<animation>/*.png` — source art (frames in file-name order, optional `pack.json` `{downscale, padding}`); `npm run art` packs it into trimmed atlases in `public/assets/<category>/<asset>.{png,json}` (Phaser JSON hash, frames `<animation>/<i>`). Commit both; output is deterministic. Packer: `scripts/pack-art-lib.mjs` (pure, tested) + `scripts/pack-art.mjs` (CLI).
- Planned: WebTransport transport (start with `@fails-components/webtransport`, Go/Rust gateway as plan B), delta snapshots, `apps/desktop`.

## Commands
Short version for the user: `docs/CHEATSHEET.md`. Update it when commands, URL options or keys change.
- `npm run dev` — client at http://localhost:5173 plus the main server (8786) and a game server (8787). The page opens the menu. URL modes that skip it: `?offline=1` sandbox with tuning panel · `?players=2` local 2P · `?net=sim&rtt=120&jitter=20&loss=5&bots=2` in-page server over a simulated network (`&round=20&break=5` for short rounds) · `?server=ws://localhost:8787` straight to a game server
- `npm run dev:lan` — same, reachable from other devices on the LAN (PowerShell strips a bare `--`, so use this rather than `npm run dev -- --host`)
- `npm run dev:client`, `dev:main` — one of the three alone
- `npm run dev:server` — game server alone (env: `PORT`, `MAIN_URL`, `PUBLIC_URL`, `SERVER_KEY`, `MAP`, `MIN_PLAYERS`, `BOTS`, `BOT_DIFFICULTY`, `ROUND_SECONDS`, `INTERMISSION_SECONDS`, `SNAPSHOT_INTERVAL`; all but `PORT` also work with `npm run dev`)
- `npm run deploy` (`deploy:fast`, `deploy:rollback`, `deploy:logs`, `deploy:setup`) — one Linux machine over SSH: `scripts/deploy.mjs` builds the client and bundles both servers into single files here, `deploy/*.sh` run there (systemd services behind Caddy; page, `/api`, `/play` on one port). Settings in the git-ignored `deploy/config.json`. Guide: `docs/DEPLOY.md`. Only deploy when the user asks
- `npm run art` — repack `packages/game/art` into `packages/game/public/assets` after adding or changing art
- `npm run check` — typecheck + lint + tests
- `npx vitest run` — tests only

Local Node is 22.11, below Vite 8's minimum (22.12), so `packages/game` pins Vite 6.

## Sim rules (enforced by eslint where possible)
- All state is int32 in `SimState`; positions in units of 1/256 px (`SUBPX`), velocities in units/tick, timers in ticks (60 Hz).
- No `/` (use `idiv`), no `Math.sin/sqrt/random/...`, no `Date`/`performance`, no `**`. Floats only in `fixed.ts` authoring helpers.
- Randomness only via `rng.ts` (state lives in `SimState.rng`).
- Player input is `InputFrame { buttons, aim, viewDelay, pointX, pointY }` (wire format `encodeInput`/`decodeInput`, 9 bytes; point = world px under the pointer); untrusted input goes through `sanitizeInput`.
- Trig only via `sinA`/`cosA` (committed table in `trig-table.ts`, regenerate with `node packages/sim/scripts/gen-trig.mjs`).
- Spells are data: `SpellDef` (flat ints, part of `SimConfig`, serialized + hashed), listed in `spells.ts` by `SpellId` (append only).
- Buttons cast slots, not spells: `SPELL_SLOTS` ties a button to the `PlayerState` fields for the equipped spell and its cooldown. `addPlayer(id, loadout)` equips; `config.loadout` is the default. `casting.ts` runs the behaviour for the spell's `SpellKind`.
  - New spell: `SpellId` + `SpellDef` in `spells.ts`, a look in `render/spellLooks.ts`, put it in a loadout. New kind: a behaviour in `casting.ts`. New slot: a row in `SPELL_SLOTS`, its button and state fields, an action in `input/bindings.ts`.
- Drawn spells (`SpellKind.Drawn`, `strokes.ts`): hold the button to trace a path with the pointer (`SimState.strokes`), letting go casts it: `drawCount` projectiles appear along it one by one. Free until then.
- A projectile has two hitboxes: `size` vs players (bigger than it is drawn, so near misses hit) and `terrainSize` vs terrain (narrower than a player, or shots would hit a wall their caster touches).
- Player stats are data too (`PlayerConfig`), one set for everybody until there are classes.
- Projectiles, damage, death and respawn live in `combat.ts`; step order is platforms → movement → casting → strokes → projectiles → history.
- Lag compensation: projectiles store `rewind = min(viewDelay, maxRewindTicks)`, the same for every spell, at spawn and test hits against targets' `hx/hy` position history (`HISTORY_TICKS`).
- State has entity tables (`players`, `projectiles`, `strokes`). Projectile identity is (owner, spawnTick, slot) — identical on client and server.
- New state fields: add to the interface AND `PLAYER_FIELDS` (compile error otherwise), bump `STATE_VERSION`.
- Moving hazards/platforms are pure functions of the tick (`PathDef`), not state.
- The core never rolls back on its own; rollback = `restore(snapshot)` + `step()` in the netcode layer.
- `test/__snapshots__` holds golden replay hashes. If a change intentionally alters sim behaviour, regenerate with `npx vitest run -u` and say so in the commit.

## Netcode rules
- Scores and rules live in the server (`Scoreboard`, `GameMode`), never in the sim or client.
- Tick T means "apply inputs labelled T, produce state T+1" on both client and server.
- Never trust the client: everything decoded goes through `decode*` + `sanitizeInput`; servers must survive any bytes (see fuzz test in `packages/protocol/test`).
- Netcode behaviour is tested in-process over `LoopbackNetwork` with a fake clock (`packages/game/test/online.test.ts`); add a test there for any netcode change.
