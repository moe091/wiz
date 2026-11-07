# wiz

Online multiplayer 2D platformer PvP (spell combat, movement abilities). Server-authoritative netcode with client prediction; browser (Phaser) + Electron/Steam.

## Layout
- `packages/sim` — deterministic simulation. No Phaser, DOM or Node APIs. Shared by client and server.
- `packages/maps` — map data (`MapEntry`: sim `def` + presentation-only `labels`). Shared by client and server.
- `packages/game` — the client (Phaser 4 + Vite). Owns no gameplay logic. Layers, enforced by eslint `no-restricted-imports`:
  - `core/` — framework-free (typechecked without DOM via `tsconfig.core.json`): `Session` interface, `LocalSession`, `GameLoop`, `FixedStepper`, `RenderView` (interpolated, in px), `EventQueue` (dedupes re-simulated events).
  - `input/` — devices → `InputFrame` per local slot (`KeyboardDevice` latches taps, `KeyboardSource` + `bindings`, `LocalInputs`). No Phaser, never reads game state.
  - `render/` — Phaser only here: `GameScene` (thin), `WorldRenderer`, `CameraController` (frames all local players). Reads `RenderView`, never a `Simulation`.
  - `debug/` — optional `SceneLayer`s: overlay, HUD, hotkeys, tuning panel. Nothing imports it except `main.ts`.
  - `main.ts` — composition root; the only place that picks session and input sources. `?players=2` = local 2P on one keyboard.
- Planned: `packages/protocol`, `packages/server`, `apps/desktop`. Online play = an `OnlineSession` implementing `Session` (predict locally, send inputs, reconcile); input and render code don't change.

## Commands
- `npm run dev` — game client at http://localhost:5173 (`?players=2` for local 2P)
- `npm run check` — typecheck + lint + tests
- `npx vitest run` — tests only

Local Node is 22.11, below Vite 8's minimum (22.12), so `packages/game` pins Vite 6.

## Sim rules (enforced by eslint where possible)
- All state is int32 in `SimState`; positions in units of 1/256 px (`SUBPX`), velocities in units/tick, timers in ticks (60 Hz).
- No `/` (use `idiv`), no `Math.sin/sqrt/random/...`, no `Date`/`performance`, no `**`. Floats only in `fixed.ts` authoring helpers.
- Randomness only via `rng.ts` (state lives in `SimState.rng`).
- Player input is `InputFrame { buttons, aim }` (wire format `encodeInput`/`decodeInput`, 4 bytes); untrusted input goes through `sanitizeInput`.
- New state fields: add to the interface AND `PLAYER_FIELDS` (compile error otherwise), bump `STATE_VERSION`.
- Moving hazards/platforms are pure functions of the tick (`PathDef`), not state.
- The core never rolls back on its own; rollback = `restore(snapshot)` + `step()` in the netcode layer.
- `test/__snapshots__` holds golden replay hashes. If a change intentionally alters sim behaviour, regenerate with `npx vitest run -u` and say so in the commit.
