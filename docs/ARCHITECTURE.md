# wiz: online architecture and netcode

The agreed design for everything online, and why. Read it before changing the
server, protocol, match flow, or anything a player can do (movement, spells,
effects). If a decision changes, change this file in the same commit.
Code layout, commands and sim rules are in `CLAUDE.md`; not repeated here.

Status: **[built]** in the code · **[next]** agreed, not started · **[launch]** required before real players.

## 1. Priorities

1. **Netcode quality comes first.** Own actions feel instant, hits feel fair, bad links degrade gently. A feature that can't be made to feel right online gets redesigned, not shipped with an exception.
2. The server decides everything that matters; clients send inputs, never outcomes.
3. Indie scale: a few processes, no Kubernetes. Every piece must allow growing to more machines and regions without a rewrite.

## 2. Processes

```
menu ──HTTP──► main server (one, worldwide) ──► database [next]
  │               ▲ heartbeat: url, lobbies
  │               └──────────────┐
  └──WebSocket──────────► game servers (1+ per region) ── many lobbies each
```

| Process | Package | Owns | Must not |
|---|---|---|---|
| Main server | `packages/main-server` | Lobby list, joining, creating private lobbies; later matchmaking, accounts | Carry gameplay traffic or know game rules |
| Game server | `packages/server` | Lobbies, rounds, the authoritative sim | Touch the database |
| Client | `packages/game` | Prediction, drawing, menus | Decide outcomes or scores |

Decisions:
- **One main server for all regions.** Menu latency doesn't matter. Only game servers are regional.
- **Main server is its own process**, so updating or crashing it never interrupts matches: if it is down, menus fail and games continue.
- **Many lobbies per game server process**, not one process each. Measured (Ryzen 7700X, no socket cost): a 10-player lobby is 0.4% of a core, 20 lobbies 7.5%; a bare process is ~100 MB. Start with a cap of ~20 lobbies per process, one process per core.
- **A failing lobby closes alone.** `GameServer` catches errors per lobby. An endless loop still takes the process down; accepted.
- **A lobby doesn't know where it runs** (no sockets, timers, process or env access), so it can move to its own process or a worker later.
- **The live lobby list is never stored in the database.** Game servers report it by heartbeat and the main server keeps it in memory, dropping servers that go quiet. After a restart it refills by itself. The database is for what must last: accounts, stats, match results, character choices.

### Joining
1. `GET /lobbies`, then `POST /lobbies/:id/join` on the main server.
2. Reply: `{ url, ticket }`, the game server's address and a pass for that lobby.
3. The client opens `url` and sends `hello { protocol, ticket, name }`.

**Creating a match [built].** `POST /lobbies` picks the game server with the fewest lobbies and answers with a new, unguessable lobby id and a **signed ticket** that is good for a minute. The game server opens the lobby when that ticket arrives. The order travels with the first player, so the main server never has to reach a game server, wherever that runs. Friends join by the id, which is in the link (`?match=<id>`). Private lobbies are left out of `GET /lobbies`. A game server opens at most `MAX_LOBBIES` this way.

The client treats the ticket as opaque. For a lobby that is running it is just the lobby id **[built]**. **[launch]** it becomes signed by the main server, short-lived and single-use, and carries account id, lobby, team and loadout, so the game server trusts it without calling anyone.

### How planned features fit
- **Queues (FFA, 1v1, 2v2, 3v3):** main server collects players and gives each a ticket for a new match, with their side in it. The match itself is the one friends play.
- **Character customization / classes:** choices stored per account, delivered in the ticket, validated by the server, applied through `addPlayer(id, loadout)`. Cosmetics go in the roster; anything affecting play goes in sim state or config.
- **Results and stats:** the game server reports each finished round to the main server, which writes the database.

## 3. Lobby, round, mode (`packages/server`)

| | Lifetime | Responsibility |
|---|---|---|
| `GameServer` | process | Accepts connections, routes a ticket to its lobby, contains failures |
| `Lobby` | until closed | Members (players and bots), their connections and names, and running one round and its results. Two kinds decide the rest: |
| – `DropInLobby` | always | The test lobby. Round after round, people come and go, `fill` bots make up the numbers |
| – `MatchLobby` | until empty for a minute | A match among friends: room → (draft → round → results) × 5 → room. `Room` holds who is on which side, the format and the host; `MatchScore` what each round is worth and whether anybody can still catch up; `Drafts` everybody's upgrades and what they can pick from |
| `Round` | one round | A fresh `Simulation` on one map, plus its `Scoreboard` |
| `GameMode` | constant | When a round ends (time, `pointsToWin`, or both), ranking, winner |

- **Rules stay out of the sim.** Scores come from the authoritative `SimEvent`s, so a new mode can't break prediction. If a mode needs a world object that players interact with (a flag, a capture zone), that object belongs in the sim and its scoring here.
- **Sides are in the sim** (`PlayerState.side`), since they decide who a spell can hurt and that is predicted. What a side's shrines, kills and damage are worth is the mode's (`teamPoints`).
- **Shrines are in the sim** (`SimState.shrine`, `shrines.ts`), since they decide where players may respawn and depend on who is where at each tick. A mode switches them on and sets their timing with `GameMode.config` (`SimConfig.rules`), so other modes on the same level have none. Clients show them only from the newest snapshot, and get openings and claims by comparing snapshots (`shrineEvents`): a prediction can't know who else is inside.
- **Upgrades are ids in the sim state** (`PlayerState.upgrades`), data in the config (`UPGRADES`), and `statsOf` derives a player's stats from the two. So prediction, rollback and joining late need nothing extra, and the server decides what an upgrade is worth. Health has a fractional part (`hpFrac`), or small percentages would be rounded away.
- **A place in a match outlives its player.** When someone leaves, a bot gets the same player id, body and score; whoever joins takes over a bot the same way. In a drop-in lobby players simply appear and disappear.
- **Players stay connected between rounds** and keep their player id. Ids are handed out in rotation, so a projectile in flight never belongs to a newcomer.
- **Players who disappear are removed.** The page hangs up when it is left. A connection can also die without notice, so the server drops one that sends nothing for 10 s, or no inputs for 60 s of play (a hidden tab).
- **Every round starts a new sim at tick 0.** Snapshots and inputs carry the round number; anything from another round is ignored.
- At the end the world freezes, the final standings are sent once, and after the intermission the next round starts (next map in the lobby's list).

FFA rules: 5 minute rounds and 15 s intermissions unless the server's settings say otherwise. Rank by kills, then fewest deaths, then most damage; still tied means a draw. Assist: damaged the victim within 10 s before the death, and someone else got the kill. Damage counts health actually removed. Leaving forfeits your score; rejoining starts at zero. Joining mid-round is allowed.

## 4. Protocol (`packages/protocol`)

Binary, for unreliable unordered delivery, even though WebSocket is reliable today. WebTransport later should only mean a new `Connection`.

| Message | Channel | When |
|---|---|---|
| `hello` → `welcome` / `reject` | reliable | once |
| `command` (pick a side or an upgrade; for the host: format, bots, start) | reliable | a click. A pick names the offer it is from, so a double click takes one |
| `room` (host, format, mode, map) | reliable | on entering the room and on changes; `match` or `roundStart` leaves it |
| `match` (rounds played, what each is worth, points per side, winner) | reliable | when a match starts, after every round |
| `matchEnd` (winner, every round's score, totals and builds) | reliable | after the last round's results, before `room`. Clients keep showing it until it is closed |
| `draft` (your options, who still has to pick, time left) | reliable | when a draft starts and on every pick; each player gets their own |
| `roster` (ids, names, sides, bots, upgrades) | reliable | someone joins, leaves, changes sides or picks an upgrade |
| `roundStart` (round, map, mode, sim config + hash, end tick, points to win) | reliable | each round, and on joining |
| `scores` (already ranked, and team points) | reliable | on change, at most 4 per second |
| `roundEnd` (standings with names, winning player or side, what follows and in how many ms, next map) | reliable | round over, and on joining in an intermission |
| `input` (round, last 8 ticks) | unreliable | every tick |
| `snapshot` (round, tick, state) | unreliable | every tick (`snapshotInterval`) |
| `ping` / `pong` | unreliable | every second |

Rules:
- Something shown once or that changes rarely: its own reliable message. Something that changes every tick and matters to gameplay: sim state. Don't put names or scores in snapshots.
- An unreliable message must be safe to lose, repeat or reorder. New reliable types must be added to `channelOf`.
- A backed-up socket drops unreliable messages only; if reliable ones pile up too, the client is disconnected.
- Any wire change bumps `PROTOCOL_VERSION`. Client and server deploy together.
- Clocks: send the tick or the remaining time once and let the client count down. Never stream a timer.

## 5. Netcode model [built]

**Timing.** 60 Hz sim, fixed step. Tick T applies inputs labelled T and produces state T+1, on both sides. Server snapshots at 60 Hz.

**Own player: predicted.** Inputs apply locally at once and go to the server with the previous 7 repeated, so a lost packet costs nothing. Each snapshot is restored and our unconfirmed inputs replayed on top. Visual error under 64 px is smoothed out over a few frames; larger is a teleport and snaps.

**Clock.** The client runs ahead so inputs arrive just before the server needs them (`targetSlack` ≥ 2 ticks, raised to cover measured jitter, which carries over between rounds) by running up to 10% fast or slow (25% slow when far too early, to be done with it). A missing input repeats the last one, for at most half a second; after that the player stands still. When (re)starting from a snapshot, the lead is the *full* round trip plus slack: the snapshot is already one trip old.
- *After a freeze* (over 150 ms without a frame): the backlog of snapshots is skipped, prediction restarts from the newest one, and timings measured across the freeze are thrown away.
- *Inputs late 5 snapshots in a row* (the connection got slower): skip ahead by the shortfall at once. Easing the clock there would take a second or more of corrections.
- *A stall* (packets lost, and TCP holds back everything after them, then delivers it faster than it was sent): inputs arrive over 12 ticks late, but ever less so. That says nothing about our timing or jitter, so it is ignored and we wait for the backlog to clear. Skipping ahead there left the client seconds ahead of the server long after. Only if it would take over 2 s to clear, or doesn't, do we skip ahead.

**Telling the player.** `ConnectionWatch` notices a stall in either direction (400 ms without a word from the server, or our inputs that late there), and `ConnectionWarning` says so in flashing red. It only watches. Freezes of the page itself don't count.

- *Explosions* are predicted, but on players that rests on a guess of where they are, redone with every snapshot. Each is identified by caster and spawn tick and shown once; if the projectile turns out to have flown on, or ended without us predicting it, the snapshots settle it (`isNewBlast`, `showMissedBlasts` in `OnlineSession`). Any new effect tied to hitting a player needs the same treatment.

**Loading.** Building a level's art freezes the page for ~375 ms, so never do it during play. The scene is kept while the map stays the same; `roundEnd` names the next map, and a different one is built behind the end screen (`Stage.prepare`).

**Remote players: interpolated**, as little behind the newest snapshot as the link allows (`PlaybackClock`). Each frame measures how old the newest snapshot is; the delay covers 98% of the last 3 s. So it follows jitter, loss and the snapshot rate, not ping: a steady 100 ms needs no more smoothing than a steady 10 ms. Compared with the fixed 3 ticks before, it saves about 30 ms on steady links and 15 to 20 ms on bad ones. Never extrapolated: direction changes are too sharp here. Players pass through each other, so remote players can't cause mispredictions of our movement. Keep it that way.

**Projectiles: deterministic, drawn at the present.** They are sim entities launched by the same code on both sides, with identity (owner, spawnTick, slot, shot).
- Our own appear on the tick we cast; no waiting for the server.
- Remote ones arrive late, already some way out. They are simulated to the predicted present, so what you dodge is where it really is, and drawn blending from the caster's hand onto the true path.

**Parrying** (`SpellDef.parries`, `parry` in `combat.ts`). A projectile that parries destroys opponents' projectiles it touches, checked before anything moves and on present positions, as that is where everybody is shown them. The caster's state lists what was destroyed (`parried`, until their next one), so that the others don't take it for an explosion they missed. The thrower may still be shown one: they predict the hit before they can know of the parry. So each parry is also a 'parry' event with the shotId of what was destroyed, predicted by the one parrying and taken from the newest snapshot by everybody else (`showParries` in `OnlineSession`), never later when that player is drawn doing it. `EffectsRenderer` uses it to take away exactly that explosion.

**Charged spells.** A parry gives its caster the status `Charged` (`parryCharges`), which lasts until used (`UNTIL_USED`). The next projectile spell with any `charged…Pct` uses it up: its projectiles carry `charged` and fly and hit as `chargedSpell(def)`. Whoever needs the numbers of a projectile goes through `asReleased(spellOf(owner), projectile)`, never `spellOf` alone. Everything drawn (the glow, colours, the light, the explosion by the event's `charged`) follows from that state, so it is predicted for yourself and the same for everybody.

**Drawn spells** (`strokes.ts`, icicles). Every input carries the world position under the pointer (`pointX/pointY`, whole px). While the button is held the sim itself records the path in `SimState.strokes`: predicted at once for the one drawing, visible to the others while it is being drawn, and never a list of points a client claims. The server clamps every point to the spell's range. Letting go casts it, and mana and cooldown are taken then; letting go within `drawMinTicks`, or with the ends less than `drawMinSpan` apart, costs nothing. The line stays grey until letting go would cast it (`isCastable`), with a circle of that size shown to the one drawing. The path stops growing after `drawMaxTicks`, which bounds the state. Only the raw path is state; the drop points and their timing are derived (`strokeDrops`, `dropDelay`). Its projectiles are rewound like any other, by the caster's view delay when they appear. They hit players from the first tick, which can be before anyone has drawn them, so `explode` marks where they broke. One that appears inside terrain has `terrainGraceTicks` to fall out. They are not blended in from the caster.

**Fields** (`fields.ts`; shapes in `fieldShapes.ts`: the cone of Arcane Torrent and the beam of Arcane Laser). Spells that stay in one place: `SimState.fields` holds only where, which way and since when, and the shape at any tick follows from that. Everybody simulates them at the predicted present and tests positions of the present, with no rewind. So whoever is hurt was in it on their own screen (tested online), and the news arrives while it is still small. The price: at its edge the caster may see somebody in it who no longer is. When it is called off, others see it a trip longer, but damage only comes from the server. Its blast goes off `burstDelayTicks` after letting go, and `burstTick` is state: the news gets to everybody before the blast does, so they are thrown at the right moment on their own screen (tested online), and the wait is the warning. A field stays in the state for a few ticks after its blast, so that a client that hears late still shows it. A beam moves, and others hear of its caster's aim late. So it turns with a top speed and some weight, both part of the state (`angle`, `turn`): where it will be in the next tenth of a second follows mostly from what everybody knows already. How far it gets before a wall is worked out once, in the simulation, and stored (`length`); damage and drawing both use that.

**Lag compensation: full rewind, one rule for every spell.** Each input says how far in the past its player saw others (`viewDelay`). A projectile stores `rewind = min(viewDelay, maxRewindTicks)` (cap 8 ticks, 133 ms) at launch and tests hits against targets' position history: what touches on the caster's screen hits, up to the cap. Knockback on the caster is never rewound. 

It was 50% before. No setting is right for both players, it only divides the error, and a hit that didn't count is far more noticeable than being hit from a little further away. Two bots, real hitboxes, target seen 9 ticks (150 ms) ago, direct hits only:

| Rewind | Caster saw it touch, no hit | Target hit without being touched (typical gap) |
|---|---|---|
| Fireball 0 / 50 / 100% | 17 / 11 / 4, of ~47 hits | 0 / 25 / 31 (0 / 15 / 34 px) |
| Spikes 0 / 50 / 100% | 312 / 196 / 47, of 340 to 490 hits | 0 / 139 / 269 (0 / 11 / 25 px) |

The error itself is the view delay, so shortening that helps both sides: about 40 ms at 0 ping, 105 ms at 60, 145 ms at 100 (in-process, 60 fps). The cap bounds how far behind a target can be hit, and is the one number to lower if dodging feels unfair. Never give a spell its own percentage.

**What the client may show early:**

| Predicted, shown at once | Only from snapshots |
|---|---|
| Own movement, own casts, mana, cooldowns | Damage, hits, deaths, respawns, anyone's health |
| Explosions on terrain | Scores, round start and end |

Showing a kill and taking it back is worse than showing it 50 ms late.

**Events.** Effects come from `SimEvent`s, de-duplicated by `eventKey` so replayed ticks don't repeat them. Animation is picked from state, not events, so it survives rollback and works for remote players.

**Sounds** follow the state shown too (`audio/GameSounds.ts`): casts, jumps and dashes exist as events only for our own player, so they are heard when the state drawn changes, for everybody alike and from where they are drawn. Explosions, parries, damage, deaths and shrines come from the de-duplicated events. An explosion that turns out to have been parried is cut short, as its picture is swept away.

## 6. Checklist for every new spell, ability or mechanic

Answer these before writing code; put the answers in the PR or commit.

1. **Is it all in the sim?** Deterministic, integer, state in `SimState`, randomness from `rng.ts`. Timers in ticks, never wall time.
2. **What does the caster see on the tick they press?** Must be instant and predicted. If the effect depends on another player (hook, stun, swap), the caster sees only a wind-up or projectile until the server confirms.
3. **What does the target see?** They learn of it one trip late. Anything strong needs a visible warning: a wind-up (`castTicks`) or travel time. Avoid instant hits; if one is needed, give it a wind-up and decide its rewind explicitly.
4. **Does it move or disable someone else?** Forced movement can't be predicted by the target, so it always causes a correction for them. Prefer one impulse to continuous pulling, and check how it looks at 150 ms.
5. **Which position does it hit?** Projectiles use the stored rewind. Beams and melee need the same rule. Persistent areas (walls, pools) test the present: people react to them where they are drawn.
6. **Does it create an entity?** Stable identity from (owner, spawnTick, slot, shot), so prediction and server agree. Bounded lifetime and count per player.
7. **Does it add state?** Every int per player is sent 60 times a second to everyone. Derive what you can.
8. **Can a modified client abuse it?** The server must check range, cost, cooldown and target itself. Never add an input that says "I hit X".
9. **Tested online?** A case in `packages/game/test/online.test.ts` over a simulated network, then played at `?net=sim&rtt=150&jitter=20&loss=5`. Watch mispredictions and correction size in the debug HUD: a steady link should show 0 mispredictions.

## 7. Known gaps

- **[launch] Bandwidth.** Snapshots hold everyone's full state, including 10 ticks of position history: ~56 KB/s per player with 10 players. In order of value: stop sending history (the client only needs its own hits predicted, or can keep its own), then delta snapshots against the last one acknowledged, then lower rates for far-away players. This also decides hosting: choose one with traffic included.
- **[launch] Signed tickets for joining too** (only opening a lobby needs one now), HTTPS/WSS, a real `SERVER_KEY`, limits on connections, joins and created matches per address.
- **[launch] Updates without interrupting games:** a draining game server takes no new lobbies and exits when its last one empties.
- **[next] Hidden information.** Every client receives every player's exact position and state, so wallhacks are possible. Send less if stealth or fog of war ever matters.
- **[next] Predicted events that never happened** aren't cancelled (`EventQueue`); rare with the split in section 5.
- **[idea] Hiding latency behind the cast.** Instead of rewinding, a spell with a wind-up can start its animation at once and appear in the same delayed time in which the caster sees everyone else. Then caster and target agree on what touched, without rewind. The wind-up must cover the view delay (0.15 to 0.2 s for most links). Icicles: a short delay before the spikes start falling. Fireball: a short casting animation (`castTicks` exists), but its own launch and knockback must still feel instant, so try spikes first. Build it as one rule for all wind-up spells, not per spell, and only if full rewind turns out not to feel good enough.
- **[next] Reconnecting** to the same score after a dropped connection. Needs the account id from signed tickets.
- **[next] WebTransport** (`@fails-components/webtransport`; Go or Rust gateway as plan B). WebSocket stalls everything behind one lost packet; this is the biggest win for players on lossy links.
- **[next] First join.** The level is still built while the first round is already running, costing 15 to 30 mispredictions while the page loads. Loading before saying `hello` would remove it; that needs the map id in the main server's join reply.
