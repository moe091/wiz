# Where we are and what is next

Last updated 2026-12-27, when the level for the main mode was built.

## Works today
- Movement: run, jump, levitate (shares mana with spells), dash with a cooldown.
- Two spells to start with: fireball (left click) and Slash (right click), which stops people and parries projectiles. Arcane Torrent (a cone) and Arcane Laser were there before it; the code of both is kept but not in the game. Icicles and Slam are picked during a match.
- **Create Match:** a private room with an invite link, sides, formats from 1v1 to 3v3 and 5-way, and bots. The host starts a match of five rounds with team colours and team points, with an upgrade screen before each round (placeholder upgrades) and a results screen at the end. Then everybody returns to the room. Sides fight over shrines that open one at a time, and bots play for them too. These are steps 1 to 4 of the main mode, "Ascendancy" (working title).
- The test lobby: free-for-all rounds with scoreboard, end screen and intermission. Live rounds are 3 minutes.
- Three levels. `triad` is the one of the main mode, with three shrine areas. `sanctum` is the one of the test lobby: 5600 × 2600 px, rooms, an open hall, a vertical shaft, tunnels below and islands above. A first version for testing combat, not final. `level1` is the old movement test course (`MAP=level1`).
- Bots (easy, medium, hard) that fill the lobby up to 8 players and leave as people join. They find their way around any level.
- Menu with a controls list; clock with place and kills; ping; damage numbers for your own hits; red edge pulse when hurt; "You killed" and "Killed by" messages.
- Deployed with `npm run deploy`. The user plays there, soon with friends.

## Next, in order
The goal is a first session with friends that makes them want to play again.

1. **The main game mode:** sides, shrines, five rounds and upgrades between them. Rules and build order are in `docs/GAME_MODE.md`. Steps 1 to 4 are done; next is step 5, real upgrades. How often shrines get claimed still needs a look after playing ("Still open" there). The first set is agreed and split into six steps in `docs/UPGRADES.md`; steps 1 to 5 are built, step 6 (Arcane Torrent, the first field and the new starting spell in place of icicles) is built; Gravity Well is next, then Arcane Lance. Later upgrades are designed together with the user: ask, don't invent a set.
2. **The rest of game feel** (agreed), alongside it:
   - Sound: there is none at all. Casts, explosions, hits dealt and taken, dash, kills, plus a volume setting. Play it from de-duplicated `SimEvent`s, like the effects.
   - A small kill feed.
3. **Playtest with friends** now that shrines work, and again once real upgrades do.

## Later, already discussed
- Health pickups come with the real map; regeneration and lifesteal come with upgrades. **No health recovery until then:** the user's decision.
- Status effects as a general system, starting with *frozen* (`ARCHITECTURE.md`, section 7).
- A full level editor, for the user to build and adjust levels.
- More equipment, spells and consumables: `docs/IDEAS.md`.
- Before real players: the **[launch]** items in `ARCHITECTURE.md` section 7.

## Open questions for the user
- None right now.

## Settled, don't reopen
- Icicles have no limit on hits per cast. All ten landing is rare and should be rewarded.
- Fireballs push their caster but don't hurt them.
- Everybody sees equally much of the level, whatever their screen.
- Players may zoom 40% either way: it is easy to hack in, so everyone gets it.
- Players pass through each other.
- The branch is called `master`.
