# Design and look

## What it should feel like
- **You are a wizard with the freedom to do cool stuff.** Expressive spells, skill shots, big moments worth clipping.
- **Movement is half the fight.** Fast, precise, forgiving (coyote time, jump buffer), with momentum. Fireball jumps are a feature.
- **Competitive and fair.** Skill decides; a hit you saw should count.
- **Readable.** You can always tell what hit you, what you hit and where danger is. Effects never hide players.
- The main mode is for 2 to 6 players (`docs/GAME_MODE.md`); larger matches of up to 16 may come later. Moving hazards, and later terrain that can be destroyed, created or dropped on people.

## Look
- Dark halls in emerald green and gold, with purple light; magic is the brightest thing on screen. Colours in `render/deco/palette.ts`.
- Effects are vivid but short and not too bright. The user has repeatedly asked for trails and glows to be toned down: start subtle.
- Level art is generated in code, no image files. Characters are sprites.
- The darkness never covers players or spells.
- UI: small and quiet, ivory on dark green with gold. Gold is good for you (damage dealt, leading), red is bad (damage taken, death).

## Tuning
- The pace is one factor over all speeds; the comment above `DEFAULT_PLAYER_CONFIG` says how to scale it. The current pace was chosen after slowing everything by 10%, and later by another 15% (December 2026) to leave room for speed upgrades. Running was then made 10% faster again. Cooldowns were left alone. On 2026-12-30 everything was slowed by another 8%, except levitating upwards, which stays as it was. The dash was weakened on top of that (12% slower, 0.55 s instead of 0.65 s, 3.5 s cooldown); it is now slower than the fastest fall.
- Being thrown sideways by your own fireball is a way to travel: while levitating (or holding jump) that speed fades slowly, `levitateDrag`. A dash leaves only half of its extra speed, `dashCarryPct`, or dashing and gliding would be too fast.
- Hitboxes against players are a little larger than drawn, so near misses hit.
- Numbers live in `packages/sim/src/config.ts` and `spells.ts`. Try them in the tuning panel at `?offline=1`.

## Levels
Principles are in `docs/IDEAS.md` under "Level design". Sizes to build with, from the current config (recheck if it changed):

| | px |
|---|---|
| Player | 20 × 36 |
| View at default zoom on a 1920 × 1080 window | about 1700 × 960 |
| Jump: quick tap / full, without levitating | about 60 / 100 |
| Dash distance | 235 |
| Height reached holding jump on into levitation, with full mana | about 630 |
| Running for 1 s | 192 |
| Steepest walkable slope | 50° |
| Fireball splash radius | 144 |
| Furthest an icicle can be drawn | 1000 |

Practical notes:
- A level is one file in `packages/maps/src` plus an entry in `MAPS`. Solids are convex polygons and can be one-way or follow a path. Coordinates in px through the helpers in `authoring.ts`, as in `sanctum.ts`.
- The test lobby plays `DEFAULT_MAP_ID` unless `MAP` names another level or is `all`; matches play `DEFAULT_MATCH_MAP_ID` unless `MATCH_MAP` does.
- A level can also have `starts` (one group of places per side) and `shrines` (the areas of the main mode).
- Everybody sees equally much of the level, 1600 × 900 px on a 16:9 screen and the same area in other shapes, whatever the size of the window (`render/viewport.ts`).
- Spawns: at least 400 px apart and safe to stand on for good (tested). Rounds fill them in order, so put neighbours far apart in the list. Have at least as many as expected players.
- `Hall` lines its backdrop up with the first spawn, so make that one stand on the main floor.
- **Bots find their way in any level** (`packages/server/src/navigation.ts`), on a 40 px grid and without using moving platforms. So make openings at least 100 px, climbs at most 540 px, and never let a mover be the only way. A test checks that every spawn can reach every other.
