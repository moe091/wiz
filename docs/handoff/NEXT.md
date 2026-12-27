# Where we are and what is next

Last updated 2026-12-27, at the commit that added this file.

## Works today
- Movement: run, jump, levitate (shares mana with spells), dash with a cooldown.
- Two spells: fireball (left click) and ice spikes (hold right click, draw a line, let go).
- Free-for-all rounds with scoreboard, end screen and intermission. Live rounds are 3 minutes.
- One level, `level1`. It is really the movement test course: long, mostly flat.
- Bots (easy, medium, hard) that fill the lobby up to 3 players and leave as people join.
- Menu with a controls list; clock with place and kills; ping; damage numbers for your own hits; red edge pulse when hurt; "You killed" and "Killed by" messages.
- Deployed with `npm run deploy`. The user plays there, soon with friends.

## Next, in order
The goal is a first session with friends that makes them want to play again.

1. **A new level** (the user's stated next step). Bigger, more vertical, with open areas and tight ones. Plain shapes first, played and adjusted, then decorated. See "Levels" in `DESIGN.md`.
2. **The rest of game feel** (agreed):
   - Sound: there is none at all. Casts, explosions, hits dealt and taken, dash, kills, plus a volume setting. Play it from de-duplicated `SimEvent`s, like the effects.
   - A small kill feed.
   - A respawn countdown.
3. **Playtest with 2 to 4 friends,** then choose the first progression feature. Likely powerups in the level.

## Later, already discussed
- Health pickups come with the real map; regeneration and lifesteal come with upgrades. **No health recovery until then:** the user's decision.
- Status effects as a general system, starting with *frozen* (`ARCHITECTURE.md`, section 7).
- A full level editor, for the user to build and adjust levels.
- Equipment, points, shop, consumables: `docs/IDEAS.md`.
- Before real players: the **[launch]** items in `ARCHITECTURE.md` section 7.

## Open questions for the user
- How many players should the new level suit? Suggested: 4 to 8.
- Is there a game whose maps it should feel like?
- Should everyone see the same height of the world? Now a larger window shows more. Suggested: yes, together with the level, since it decides how big rooms should be.

## Settled, don't reopen
- Ice spikes have no limit on hits per cast. All ten landing is rare and should be rewarded.
- Fireballs push their caster but don't hurt them.
- Players may zoom 40% either way: it is easy to hack in, so everyone gets it.
- Players pass through each other.
- The branch is called `master`.
