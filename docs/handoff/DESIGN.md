# Design and look

## What it should feel like
- **You are a wizard with the freedom to do cool stuff.** Expressive spells, skill shots, big moments worth clipping.
- **Movement is half the fight.** Fast, precise, forgiving (coyote time, jump buffer), with momentum. Fireball jumps are a feature.
- **Competitive and fair.** Skill decides; a hit you saw should count.
- **Readable.** You can always tell what hit you, what you hit and where danger is. Effects never hide players.
- Matches of 6 to 16 players in the end, about 10 typical. Moving hazards, and later terrain that can be destroyed, created or dropped on people.

## Look
- Dark halls in emerald green and gold, with purple light; magic is the brightest thing on screen. Colours in `render/deco/palette.ts`.
- Effects are vivid but short and not too bright. The user has repeatedly asked for trails and glows to be toned down: start subtle.
- Level art is generated in code, no image files. Characters are sprites.
- The darkness never covers players or spells.
- UI: small and quiet, ivory on dark green with gold. Gold is good for you (damage dealt, leading), red is bad (damage taken, death).

## Tuning
- The pace is one factor over all speeds; the comment above `DEFAULT_PLAYER_CONFIG` says how to scale it. The current pace was chosen after slowing everything by 10%.
- Hitboxes against players are a little larger than drawn, so near misses hit.
- Numbers live in `packages/sim/src/config.ts` and `spells.ts`. Try them in the tuning panel at `?offline=1`.

## Levels
Principles are in `docs/IDEAS.md` under "Level design". Sizes to build with, from the current config (recheck if it changed):

| | px |
|---|---|
| Player | 20 × 36 |
| View at default zoom on a 1920 × 1080 window | about 1700 × 960 |
| Jump: quick tap / full, without levitating | about 60 / 100 |
| Dash distance | 338 |
| Height reached holding jump on into levitation, with full mana | about 630 |
| Running for 1 s | 223 |
| Steepest walkable slope | 50° |
| Fireball splash radius | 144 |
| Furthest an ice spike can be drawn | 1000 |

Practical notes:
- A level is one file in `packages/maps/src` plus an entry in `MAPS`. Solids are convex polygons and can be one-way or follow a path. Coordinates in px through helpers, as in `level1.ts`.
- The server plays all of `MAPS` in turn unless `MAP` is set, so adding a level puts it in rotation.
- Spawns: at least 400 px apart and safe to stand on for good (tested). Rounds fill them in order, so put neighbours far apart in the list. Have at least as many as expected players.
- `Hall` lines its backdrop up with the first spawn, so make that one stand on the main floor.
- **Bots know nothing about the level:** no path finding. Expect them to get stuck in corridors and tall areas, and plan for that along with the level.
