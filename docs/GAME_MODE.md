# Ascendancy: the main game mode, proof of concept

*"Ascendancy" is a working title; it is one line in `packages/game/src/core/modes.ts`. In code the mode is `shrines`.*

Two or more sides fight over shrines for five short rounds. Between rounds everyone picks upgrades, so each player ends the match with a build nobody had before.

This is the smallest version that can tell us whether the idea is fun. The rules are agreed. What is built so far is under [Building it](#building-it). **Every number is a starting guess**, to be changed by playtesting, so keep them together as settings. Specific spells, equipment and talents are not listed here: we design those together next.

## What it has to prove
1. Fighting over a shrine is more fun than hunting for the nearest player.
2. Picking upgrades makes people want another match, to get a better build.
3. It works with 2 to 6 people, with bots in the empty places.

## A match at a glance

| Step | Length |
|---|---|
| Room: join by link, pick sides, host starts | as long as needed |
| First upgrades | 30 s |
| Round, until a side has enough points | 3 to 5 min |
| Break: results, then upgrades | 10 s + 30 s |
| … five rounds, four breaks | about 20 to 30 min in all |
| Final results, then back to the room | as long as you like |

## Sides
- A match has 2 to 5 sides with 1 to 3 players each, at most 6 players: 1v1, 2v2, 3v3, 2v2v2, or 3 to 5 players each on their own.
- **There is one set of rules.** A free-for-all is a match where every side has one player.
- Places may stay empty, so 1v2 or 2v3 is possible. Nothing may assume that sides are equal.
- You can't hurt your own side. Teammates pass through each other, as all players do.
- Each side has a colour, used on its players, shrine progress and score.

## Rounds

### Team points
The first side with **200 team points** wins the round at once. There is no time limit. When everybody is on their own (1v1, or 3 to 5 solo players) it is **80**, since single players score far slower than teams.

| | Points for the side |
|---|---|
| Claiming a shrine | 50 (30 when everybody is on their own) |
| Killing an enemy | 5 |
| Damage to enemies | 1 per 20, counted over the whole side |

A kill is worth about 10 with its damage included, so one shrine equals about five kills.

If two sides get there at the same moment, the one with more points wins. If those are level too, the side with more shrines wins, then the one with more kills. Still level: nobody wins the round.

### Shrines
**Where.** Each level has three shrine areas, and only one is active at a time.

**When.** The first activates 25 s into the round. After each claim, the next one activates 25 s later, chosen at random but never the same twice in a row. Its place and a countdown are shown to everybody for the whole wait, so there is time to get there and set up.

**Claiming.** The active zone has a progress bar that starts neutral. It moves in pulses, one every 3 s:

| In the zone | Each pulse |
|---|---|
| One side has more players than any other | 10% towards that side for each player more than the next largest side |
| The largest sides are level | Nothing moves |
| Nobody | 3% back towards neutral |

- Progress belongs to one side at a time. Another side first has to push it back to neutral, then fill it with its own colour. With two sides this is a tug of war. With more it works the same way, so solo players need no extra rules.
- One player alone claims a neutral shrine in 30 s, two in 15 s and three in 12 s.
- A pulse uses the average number of players over its 3 s, so stepping in at the last moment doesn't count in full.
- Dead players don't count.
- A shrine stays active until it is claimed. Unfinished progress is worth nothing when the round ends.

**Reward**, when the bar is full:
- 50 team points (30 when everybody is on their own).
- The whole side gets a **simple buff for 30 s**, such as movement speed, 10% lifesteal or 1 health per second.
- Each player of that side **in the zone at that moment** gets a random piece of equipment. It is usually a small bonus and very rarely a great one. This may turn out to be too much, so it must be easy to switch off.

**Equipment won in a fight** is put on without asking: if its slot is empty, or if it is of higher quality than what is there. Otherwise it is lost. No menus while playing.

### Death
You respawn after a wait that grows evenly from 4 s at the start of the round to 10 s after 3 minutes, and then stays there, so late kills open a real chance to take the shrine. You come back outside the active zone, away from enemies and within about 10 s of the fight.

### Winning the match
Round wins are worth **1, 1, 2, 2 and 3**. The side with the most wins the match, so comebacks stay possible and finished builds matter most.
- The match ends early once nobody can catch the leader: after round 4 at the soonest, with a lead of 4 or more and only 3 points left to win.
- At the end a screen shows who won, how each round went, and everybody's totals and builds. It stays until you close it; the room is behind it.
- If it is level at the end, team points from all rounds decide.

## Builds

### What a player carries

| | Slots | At the start |
|---|---|---|
| Movement ability | 1, always filled | Dash |
| Main spell | 1 | One that can be cast freely, like fireball |
| Secondary spell | 1 | Any kind: a shield with a cooldown, a weak area attack, a team heal charged by dealing damage… |
| More spells | 3 | Empty, and may stay empty |
| Equipment | 5: shoes, armor, staff, cloak, amulet | Empty |
| Talents | No limit | None |

- Four spells is probably the ideal number, and five the most anyone can manage.
- **Any spell can go in any slot.** During breaks players can swap them around, for example to put a spell that is drawn on the right mouse button.
- Everybody starts with fireball and Slash. Icicles were too strong for a starting spell, so they are one to pick.
- Your build lasts for the whole match, and the next match starts from nothing.

### Upgrades between rounds
Before the first round and in each break everyone makes **2 picks**, one after the other: 10 in a full match. Each pick is one choice from **3 to 8 options**.

An option can be anything:
- a new spell or movement ability
- an improvement to one you have
- a piece of equipment
- a talent: something specific or situational
- a buff for the next round only

**More options for playing well.** Everybody gets 3. Your player score in the last round adds up to 5 more (before the first round there is none, so everybody gets the same). The number of picks is always the same: playing well gives more choice, not more upgrades.

**Rarity.** Each option is common, rare, epic or legendary; the chances are in `UPGRADES.md`. At least one option in the last break is rare or better.

**Luck with a nudge.** One option in each pick fits something you already have. The rest are fully random. Good combinations should turn up often enough to chase, but not on demand.

**Small rules**
- A new spell with all five slots full replaces one you choose. New equipment replaces what is in its slot.
- You are never offered something you can't use, such as an improvement to a spell you don't have.
- When time runs out, a random option is picked for you. Once everybody has picked, the round starts after 2 s.
- The scoreboard shows everybody's build, so you can see what you are up against.

### Placeholders
To get the structure working, the first upgrades are plain ones that stack: +5% movement speed, +5% mana regeneration, +10 health, 5% less damage taken, 1 health per second, 5% lifesteal, 10% shorter dash cooldown. They will be replaced.

### What a good upgrade looks like
For when we design them:
- It changes how you play or what a spell does, rather than only making a number bigger.
- Others can see it. A strong build should be obvious in a 5 second clip.
- It combines with at least two others.
- Big damage bonuses are rare: they make deaths faster and more confusing.

## The room
- **Create Match** in the menu opens a room and gives you a link. Anyone with the link can join.
- The room shows the sides. You start on the emptiest one and can switch until the match starts.
- The host chooses the format, adds and removes bots side by side, and starts the match. There is no ready button: friends are talking to each other anyway. It takes at least two sides with somebody on them.
- **Bots make room for people.** Joining or switching to a full side replaces a bot there.
- If the host leaves, whoever has been there longest takes over.
- **Joining during a match:** you get an empty place, or take over a bot with its build and place. With neither, the match is full.
- **Leaving during a match:** a bot takes over your place and build.
- After the match everybody returns to the room, ready for another. An abandoned match stays for a minute, so that someone who lost the connection finds it again.

## The level
**Built: Triad** (`packages/maps/src/triad.ts`), 4600 × 2400 px, smaller than Sanctum. The areas form a triangle, each with its own colour of light:
- **Court** (bottom left, orange): a floor to brawl on, with a gallery above it.
- **Well** (bottom right, blue): a tower in a basin. Height counts, but on top everybody sees you.
- **Crown** (top, white): islands without a floor, so being knocked off costs you the shrine.
- Between them are a crossing in the middle with a lift, a tunnel below, and terraces on the roofs. The first two sides start on the terraces, which mirror each other. The third starts below the crossing, the fourth in the Court and the fifth in the Well.

What such a level needs:
- **Three shrine areas**, each a little larger than one screen (about 1700 × 1000 px; a screen shows 1600 × 900). The whole area is the zone.
- Each is **mostly open**, with a few platforms and one or two walls, and can be entered from at least three sides and two heights. Never a closed room.
- Each looks different enough to name, and is clearly highlighted while active.
- Getting from one to the next takes 5 to 12 s (measured with bots), so nobody misses a shrine because of where they were.

## What players need to see
- **Shrine:** where the next one is and when it opens, who is ahead, how many are inside, and an arrow when it is off screen. The area itself is purple and only turns a side's colour once that side has half the progress; the progress is a bar at the top (blue to the left, red to the right, or one bar for all with more than two sides).
- **Score:** team points, how many win the round, and rounds won.
- **Death:** what killed you, by whom, and how long until you are back.
- **Upgrades:** each option readable in about 2 seconds, with its type and rarity.

## Not in this version
- Queues, matchmaking and room passwords
- Requesting a zerg (below)
- Chests, shops and currency
- Anything kept from one match to the next: accounts, levels, unlocks
- More than 6 players
- More than one level for this mode

Today's free-for-all stays as it is. A 1v1 duel mode may come later.

## Later: requesting a zerg
A comeback for runaway matches, and a way for the winners to show off. Try it only if the balance calls for it.
- **Who and when:** the side that is behind can request it before a round. First idea: only after losing the first three rounds. Perhaps simply before every round but the first, since nobody has to use it.
- **The winning side votes,** and more than half of it has to agree.
- **What they get:** 2 extra upgrade picks each before the next round, and a random buff for all of that round. Noticeable, not insane: 10% lifesteal, 35% more mana regeneration, or a 20% chance for spells to do 50% more damage.
- **To settle then:** the vote has to fit into the break; what bots vote; which side is asked when there are more than two.

## How it fits the code
The rules in `ARCHITECTURE.md` apply, including the checklist in section 6.

| Part | Where | Notes |
|---|---|---|
| Sides | Sim | Decides who can be hurt and who counts in a zone, so it is sim state |
| Shrine | Sim | Built: `shrines.ts`, switched on by the mode through `SimConfig.rules`. Timers, active area and progress. The client shows progress and claims only from snapshots, because it can't know where others really are |
| Team points, round winner | Game server | From sim events, like today's `Scoreboard` |
| Match: rounds won, builds, breaks | Game server | Built: `MatchLobby` goes from phase to phase, `MatchScore` and `Drafts` hold the rules. A `Round` stays one fresh sim |
| Upgrade options and picks | Game server | Built: `Drafts` rolls the options and checks each pick. Clients only send "option 2" |
| Builds during a round | Sim | Built for upgrades: the state holds their ids and `statsOf` derives the stats. Equipment and buffs change mid-round, so they go the same way |
| Rooms | Main server and game server | Built: `Room` (who sits where), `MatchLobby`, signed tickets. See `ARCHITECTURE.md`, sections 2 and 3 |
| Bots | Game server | Built: they go for shrines (`Navigator.plan` with an area), leave teammates alone and pick upgrades. To come: any spell they are given |

**Upgrades are one general system, not a special case each.** Most change a stat. The rest react to an event (hit, kill, taking damage, dash). See "Things to watch" in `IDEAS.md`.

## Building it
Each step ends in something to play.

1. **Rooms and sides. Built.** Create a match, share the link, pick sides, add bots, start. Team colours, no damage to your own side, points for kills and damage.
2. **The whole match. Built.** Five rounds, the match score, and the upgrade screen before each with the placeholder upgrades. Everybody has their own stats. Not in yet: rarity and the option that fits your build.
3. **The level with its three shrine areas,** and places for each side to start together. **Built.**
4. **Shrines,** and bots that play for them. **Built,** without the rewards of step 6. The numbers are in `packages/sim/src/rules.ts` (timing, progress) and `packages/server/src/GameMode.ts` (points, respawn wait). *Test with friends: is fighting over a shrine fun?*
5. **Real upgrades:** spell slots, spells, equipment and talents, designed together. The first set and its own steps are in `UPGRADES.md`. *Test: do people ask for another match?*
6. **Shrine rewards:** equipment and side buffs, using the same system.

If a test fails, change the rules before adding content.

## Still open
- **Player score:** what earns it, separately from team points. For now 15 for being in a shrine when your side claims it, 5 per kill, 3 per assist and 1 per 20 damage, and every 15 is one more option (about 1 or 2 kills). Time spent defending or contesting a shrine earns nothing yet.
- **Does playing well snowball?** Up to 8 options against 3 is a real advantage, and so is shrine equipment. If leaders run away with matches, narrow the range first, then reduce the equipment.
- **Are the zones the right size?** If players can hide in a corner of a zone and still count, make it smaller than the area around it.
- **Are shrines claimed often enough?** Hard bots, 3 min rounds, 6 rounds each, average claims per round at 10% / 15% / 20% per pulse: 1v1 0.8 / 1.5 / 1.7, 2v2 0.8 / 1.3 / 2.2, 3v3 1.8 / 2.0 / 3.2, 2v2v2 0.2 / 0.5 / 0.7, five solo 0 / 0 / 0.3. We hoped for about three. It is at the agreed 10% until people have played it. With more than two sides more is needed than a faster bar.
- **How long are rounds?** Average with hard bots: 2v2 4.8 min, 3v3 2.7, 2v2v2 5.1; to 80 points 1v1 4.4, three solo 5.3, four 4.5, five 4.1.
- **Shrines with many solo players.** With three or more on their own, bots almost never claim one: two are level nearly all the time, so nothing moves, and kills decide the round.
- **The starting secondary spell**, and all specific upgrades.
