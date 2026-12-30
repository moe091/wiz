# Upgrades, items and spells

The first real set for the main mode (`GAME_MODE.md`, step 5), the design of the code under it, and the order to build it in. More ideas, undecided, are in `IDEAS.md`.

**How to read this:** what is written plainly was decided by the user. *(default)* marks a gap filled in with a guess, to be changed freely. Every number is a starting point.

**Status: steps 1 to 5 are built.** Mark each step under [Building it](#building-it) when it is done.

## Words
- **Upgrade:** anything you can pick between rounds. There are four kinds:
  - **Talent:** changes you.
  - **Spell upgrade:** changes one spell. Only offered if you have that spell.
  - **Item:** goes in an equipment slot, and replaces what was there.
  - **Spell:** goes in the next free spell slot.
- **Icicles** is the name of the spell that was called ice spikes.

## Rarity
Four levels: common, rare, epic, legendary. Spells have none for now.

- Rarer options turn up less often: common 60, rare 25, epic 12, legendary 3 out of 100. Spells are as likely as a rare one. *(default)*
- For now the chances are the same in every round. **Later,** with more upgrades to choose from, early rounds get fewer of the rarer ones.

### Ranks
Some upgrades come in ranks, such as Revenge 1 to 3. Each rank is an upgrade of its own with its own rarity.
- You can be offered any rank straight away.
- Ranks don't stack: a higher one replaces a lower one.
- You are never offered a rank at or below the one you have, nor two ranks of the same thing at once. *(default)*

## The first set

### Talents
| Name | Effect | Rarity |
|---|---|---|
| Deep Freeze | Your freeze slows by 50% instead of 30%, and lasts 0.5 s longer (3 s) | Epic |
| Revenge 1 | 20% lifesteal for 3 s after taking damage | Common |
| Revenge 2 | 25% lifesteal for 3.5 s after taking damage | Rare |
| Revenge 3 | 30% lifesteal for 4 s after taking damage | Epic |

- **Revenge:** taking damage again starts the time over; it doesn't add up. *(default)*
- **How Revenge looks:** a red glow around the player, with vertical red bars streaming upwards from them, like the Super Saiyan effect in Dragon Ball Z but red. The player's own colour stays as it is, because it shows their side. One side is red (Crimson), so the aura must be recognisable by its shape and movement, in a deeper red. Everybody sees it: it tells opponents to back off.

### Spell upgrades
| Name | For | Effect | Rarity |
|---|---|---|---|
| Hail | Icicles | All icicles fall at once instead of one at a time | Rare |
| Shatter | Fireball | 40% more damage to frozen players, but ends the freeze | Epic |
| Split Fire | Fireball | Three fireballs at slightly different angles, like a shotgun. Each is half the size and deals 12 damage instead of 20 | Legendary |

- **Split Fire,** the parts not decided *(default)*: 8° between them; one mana cost and cooldown for all three; splash damage 9 instead of 15; each pushes a third as hard, so that a fireball jump is as strong as before. All three hitting is 45 damage, for being that close.
- **Split Fire's explosions** reach as far as a normal fireball's, or the jump would get weaker. *(default)*
- **Shatter** needs a direct hit: splash damage neither breaks the freeze nor gets the bonus. Breaking a freeze sends chunks of ice flying.
- **Shatter with Split Fire:** for 50 ms after a freeze is broken, direct hits still get the bonus, so all three balls do.

### Items
| Name | Slot | Effect | Rarity |
|---|---|---|---|
| Common Boots | Shoes | 6% move speed | Common |
| Rare Boots | Shoes | 12% move speed | Rare |
| Epic Boots | Shoes | 20% move speed | Epic |
| Escapist Boots | Shoes | 35% move speed for 2.5 s after taking damage | Epic |
| Common Amulet | Amulet | 10% more maximum mana | Common |
| Rare Amulet | Amulet | 20% more maximum mana | Rare |
| Epic Amulet | Amulet | 30% more maximum mana | Epic |
| Wizard's Amulet | Amulet | 15% more maximum mana, 15% faster mana regeneration | Epic |
| Vampiric Cloak | Cloak | 10% lifesteal | Rare |

- **Amulet is a new equipment slot,** next to shoes, armor, staff and cloak.
- **Move speed** is running, on the ground and in the air. It doesn't change dashing, jumping or levitating up. *(default)*
- **The plain boots and amulets are ranks,** so you aren't offered worse ones than you wear. Escapist Boots and the Wizard's Amulet are not: they can be swapped with the epic ones either way. *(default)*
- **Lifesteal adds up:** Vampiric Cloak with Revenge 3 is 40%.
- When Escapist Boots run out, levitating keeps the extra speed for a while, like a fireball jump does. See how it plays.

### New spells

**Slam**
- You shoot straight down at once, slightly faster than a dash, until you hit a surface.
- Hitting an opponent on the way deals 30 damage and pushes them away from you, in the direction they are from you. Each opponent is hit once per slam. *(default)*
- **On the way down:** a glowing white V around the player, 4 times as wide as they are and 2.5 times as tall. That is also what it hits.
- **On landing:** a white shockwave, 125 px to either side and two players high, with bits of rock flying up. It deals 20 damage at the centre, falling off to nothing at its edges and the same at any height, with a small push up. The look is free to change if something else looks better.
- *(default)* Rare. 6 s cooldown, 20 mana; only in the air; it lands on one-way platforms too; it can't be steered or stopped, and you can't dash or cast during it.
- Somebody hit on the way down gets the push of the shockwave, but not its damage as well. *(default)*
- **Immune** on the way down and for 0.3 s after landing, so that it is useful for defence too: hits still push, but don't hurt or freeze. A bubble shows it, and *Immune* in white appears instead of a damage number.
- The first version was too weak: everything got 2.5 times as big, and the immunity made it feel great. **Settled.**

**Gravity Well**
- A purple orb appears at the cursor. It starts as a dot and takes about 0.75 s to grow to full size; only then does it do anything.
- For 2 s it pulls opponents towards its core, more strongly the closer they are. How strong is to be found by playing.
- Then it explodes: 15 damage to somebody touching the orb, falling off quickly with distance. Its reach is slightly bigger than a fireball's explosion: 170 px against 144. *(default)*
- *(default)* 10 s cooldown, 25 mana; up to 700 px away; the pull reaches 260 px, never affects you or your side, and can be escaped by dashing.

**Arcane Lance**
- 0.5 s cast time, during which you can't move. A thin purple line shows where you are aiming; you can still adjust it, and it is final only when the cast completes.
- Then a solid purple laser, 12 to 15 px thick, that hits at once.
- 16 to 32 damage, more the further away the target is. The most at the edge of the screen at the default zoom: 800 px. *(default: the same distance in every direction)*
- *(default)* Rare, 5 s cooldown, 20 mana. Goes through players, stops at walls. You fall while casting in the air.
- The others see the aim about 0.1 to 0.2 s late, so a flick at the last moment can't be dodged. That is fine: it is a skill of its own. Look at it again if it feels too strong.

**Arcane machine gun** (no name yet), a spell to pick, not a starting one
- Hold the button to shoot small arcane bolts, starting at once: first one every 400 ms, quickly speeding up to one every 125 ms.
- The bolts are faster than fireballs but can be dodged; that is the point of it, after the laser.
- Aimed like the laser: it turns after the pointer with a top speed and some weight, but slower than the laser does. A thin, faint purple line shows where it points.
- *(default)* Bolts at 750 px/s (a fireball: 528), 4 damage each, full speed after 1.5 s, 45° a second. At full speed that is 32 damage a second if everything hits, against 38 for fireballs.
- The turning is already there (`BEAM` in `fieldShapes.ts`); the line can be seen by everybody, so it is a warning too.

**Slash (built, the second starting spell)**
- A short swing, 83 ms, then a blue crescent flies off towards the pointer: 80 px tall (a player: 36), 644 px/s, 165 px far. It began at 52 and 120, which made it too hard to land. The caster's own speed is added, so it reaches as far while running.
- 20 damage to everybody in its way, each of them once. It stops at walls. 15 mana, 6 s cooldown.
- Whoever it hits stops dead and is staggered for 0.5 s: they can't run, jump, levitate, dash or slam, but can still cast and be pushed. Stopping them alone would cost a runner only about 15 px. Not somebody under the shield of a slam.
- It destroys every enemy projectile it touches, without an explosion, so a well-timed one parries a fireball. Destroying something halves the cooldown of that slash, to 3 s (`parryRefundPct`), however much it destroys. Two slashes destroy each other, which doesn't count. Which spells it can't destroy may be decided later, per spell.
- A parry also charges the one who did it: they glow purple until they cast a fireball. That one is purple, 30% faster, 15% bigger and deals 25% more damage, direct and splash (`parryCharges`, `charged…Pct`). It lasts until used or until they die, and doesn't add up. Its blast reaches as far as any.
- For: getting away from somebody close behind, and parrying.
- **Later:** more upgrades that reward a parry, for example 10 health back.

**Arcane Laser (built, not in the game at the moment)**
- Didn't work out: too strong, above all with bots, and it felt impossible to dodge. Its code is kept, as with the torrent below.
- Channeled like the cone: hold the button, for up to 3 s, standing still. Pressing any movement key or casting anything else ends it. 3 mana per hit, and the 1 s cooldown begins when it ends. No blast at the end.
- A beam from the caster towards the pointer, 1000 px long (past the corner of the screen) and 30 px thick. It hits everybody along it, stops at walls and goes through ledges. Only its middle, 8 px, is stopped by walls, so it can be fired along the ground.
- It hurts everybody in it every 0.2 s: 4, 5, 6, then 7 for every hit in a row on the same player. All 3 s on one player are 99, just short of all their health. Being out of it for one hit starts them over.
- It follows the pointer at up to 75° a second, and takes a tenth of a second to get to that speed or to stop. Light enough not to feel clumsy, but it can't be flicked onto somebody. At 400 px that is two and a half times as fast as people run; a dash still gets out, and close up they can run around it.

**Arcane Torrent (built, not in the game at the moment)**
- It was the starting spell before the laser. Its code, look, bot tactic and tests are all kept and share most of the laser's: to have it back, put it in `DEFAULT_LOADOUT` or let an upgrade give it.
- Channeled: hold the button, for up to 3 s. Pressing any movement key or casting anything else ends it. The 1 s cooldown begins when it ends.
- A cone of purple arcane energy with its tip at the cursor, opening away from the player: 180 px long, and 180 px wide at its far end (100 was too hard to hit with, 150 still a bit). It can't be moved once started.
- It fills from the tip outwards over the first third of a second. It is drawn as spiralling particles that surge with every hit and fill just what hurts, fading out right past its edge. Energy gathers at the tip first, sparks fly off whoever is hurt (more each time), and it falls apart when called off.
- It hurts everybody in it every 0.2 s, more with every hit in a row on the same player: 4, 5, 6, 7, then 8 each time. Being out of it for one hit starts them over. 3 mana each time.
- Kept up for 1 s or more, it ends in a blast: 0.2 s after letting go (or when its time or the mana is up) everybody in the cone takes 15 and is thrown away from its tip *(default: the numbers, and the same all over the cone)*. Moving or casting while still holding calls it off without a blast; running in the moment of letting go doesn't. The caster is free during the 0.2 s; if they die, there is no blast.
- *(default)* Up to 500 px away; with a wall in between it starts at the wall, but the cone itself reaches through walls, like a fireball's blast. You fall while channeling in the air. Keys already held when it starts don't end it: you stop, and run on afterwards.
- Icicles are now a spell to pick (Rare). Hail, Deep Freeze and Shatter are only offered to somebody who has them.

### The plain upgrades we have
Swiftness, Clarity, Vitality and the others stay as commons for now. *(default)* A match has 10 picks, and the new set has only 10 or so different things to take once ranks and slots replace each other: without them the options would run out.

## Spell slots and keys
Everybody starts with fireball and Slash.

| Slot | Key | At the start |
|---|---|---|
| Movement ability | Shift | Dash |
| 1 | Left click | Fireball |
| 2 | Right click | Slash |
| 3 | Q, or the back button of the mouse | Empty |
| 4 | E, or the forward button | Empty |
| 5 | R | Empty |

- A spell you pick goes in the next free slot. With all five full, no more spells are offered. *(default)*
- **Later:** choosing and rearranging slots. So which spell is in which slot is kept as its own piece of data, never worked out from the order of picks.
- **Spells on Q, E and R aim with the mouse.** Fireball on F still aims with the direction keys, as do all casts of two players on one keyboard.

## The bar at the bottom
- All icons larger, and the movement ability clearly the largest, on the left.
- Under each icon the key it is bound to: "Shift", a mouse with the left or right button lit up, "Q" with the side button of a mouse below it. It comes from the actual key bindings, not from fixed text, so it stays right when keys can be changed.
- Fireball has an icon too. What comes back within a second always shows as ready, or it would flicker.
- Empty slots show as faint frames. *(default)*

## Later: the build screen
Wanted by the user, not scheduled: worth building once there are more upgrades and spells. For players who like to push one or two numbers as high as they go.

**What it shows,** for each player:
- The equipment slots and what is in them.
- A detailed list of their talents, spell upgrades and spells. Hovering over anything shows more about it.
- What is active right now, such as Revenge while it lasts.
- Stat totals, for example: 115% move speed, 110 health, 2 health/s, 120 mana, 105% mana regeneration, 20% lifesteal, 110% damage, 15% crit chance, 50% crit damage. (Damage and crits aren't stats yet.)

**Where:**
- On the upgrade screen, next to the options. Hovering over an item there highlights the equipment slot it goes in, so you see what you would replace.
- In the Tab menu, the same or a similar view, to check your build during a match.

**For the code:** one component fed with data for both places. The totals come from `statsOf`, what is active from the player's `statuses`, and what an item replaces from `replacedBy`, so the screen can't disagree with the game.

## Dev mode (`DEVGOD`)
A setting of the game server, off unless set to true. While it is on, a player whose name ends in `_dev` also gets a list of every upgrade on each upgrade screen, and can take what they like from it.
- It comes on top of the normal options and doesn't use up a pick. *(default)*
- The server checks both the setting and the name for every request. The client can only ask.
- Names aren't protected: while it is on, anybody who knows the ending can use it. **Turn it off before strangers play.**

## How the code should work

### What we have
Good to build on: upgrades are data, the state holds only the ids a player has picked, and `statsOf(p)` works out the rest and remembers it. Nothing extra to predict or roll back.

What is missing:

| Now | Needed for |
|---|---|
| Only projectiles and drawn paths exist in the world | Gravity Well |
| Every upgrade is always on offer, equally likely | Rarity, ranks, slots, "only if you have the spell" |

### The parts
Rule for all of it: **an upgrade is an entry in a table, never an `if` with its name somewhere in the game.** Code knows about effects ("while this status is on, lifesteal is higher"), not about Revenge.

1. **Upgrade catalogue** (`sim/catalogue.ts`, built). Each entry: kind, rarity, group, and a list of effects, and the spell it needs, if it changes one. A player has one upgrade of each group: that covers equipment slots as well as ranks, where the rarer one is the higher rank. Only the effects are part of the game's config; the rest is about picking. There are four sorts of effect:
   - change a player stat (exists)
   - change a number of one spell (exists)
   - give a status when something happens: you took damage (exists), you hit somebody, you killed somebody
   - give a spell (exists)

2. **A player's derived numbers.** `statsOf(p)` has a sibling, `spellOf(p, spell)` (built): the spell as this player casts it. Same method: worked out from the ids and remembered. The pure functions `canTake` and `addToBuild` (built) hold the rules for ranks and slots, so server and client can't disagree.

3. **Statuses** (`sim/statuses.ts`, built). A table of statuses, each with stat changes while it lasts. A player has a short list of (status, the tick it ends, strength): *frozen*, *vengeful* (Revenge) and *fleeing* (Escapist Boots). The same one never adds up: the stronger one counts, and an equal one starts over. *Immune* (Slam) keeps out damage and freezing. Later: burning.

4. **One way to deal damage** (`applyDamage`, built). Every source goes through a single function with attacker, target, amount and spell. In order: bonuses against the target's statuses (Shatter), damage taken, lifesteal, triggers. All new damage gets everything for free.

5. **Projectiles have a number** within their cast (`shot`, built), so several can appear in one tick. It is part of their identity on client and server.

6. **Special movement** (`sim/motions/`, built): dash and Slam, a file each. This is also where teleport and other movement abilities will go.

7. **Fields** (`sim/fields.ts`, built): things that stay in a place for a time. Arcane Torrent was the first, then Arcane Laser, next Gravity Well; walls, pools and shrine powers can follow.

8. **What is on offer** (`server/Drafts.ts`, built): what this build can take, then a draw of the rarity and of an upgrade that has it. The chances are `rarityWeights` in the match rules; per round comes later.

9. **Client:** names and texts per upgrade as now, plus colours per rarity. Auras are drawn from the player's statuses, never from events, so they also survive corrections and work for remote players. The upgrade screen, scoreboard and ability bar read the same data.

### Online
- **Gravity Well** goes against the advice in `ARCHITECTURE.md` section 6 to avoid continuous pulling, since the one being pulled can't predict it. Here they can: the well is part of the state and takes 0.75 s to grow, longer than the news takes to arrive. So their own game already pulls them at the right moment. It must act on present positions, with no rewind, as people react to it where it is drawn.
- **Slam** is predicted by its caster like a dash. The others see its shockwave when they see the caster land, a moment late like everything other players do: it is drawn from the player's state, not from an event. Its hits check where opponents were on the caster's screen, with the same rewind as projectiles.
- **Statuses from being hit** arrive with the server's word, like damage. Your own speed changes a moment late: once, by less than 12 px with a 120 ms ping. After that it is predicted exactly, the end included, since the state holds the tick a status ends.
- **Arcane Torrent** is a field, too: only where, which way and since when are state, its size follows from the tick. Everybody simulates it, so your own game shows the same cone, at the same moment and against your own position, as the server uses. It acts on present positions, with no rewind. The news takes a trip to arrive, during which the cone is still small. When it is called off, others see it for a trip longer, but damage only ever comes from the server.
- **Slash** is announced by its swing: the others usually know of it before it leaves, and their games stagger them at the right moment. Fireballs are drawn where the server has them, so a parry works when it looks like it should. With 100 ms ping the thrower can still see their fireball explode for a moment, since their game shows the hit before it can know of the slash. Only the look is wrong: damage comes from the server. As soon as their game hears of the parry, it blows that explosion away, and rings of light burst out of the one who parried (everybody sees those). Waiting for certainty would make all hits feel late.
- **Arcane Lance** hits at once, so it uses the rewind that projectiles use, with the view delay at the moment it fires. The wind-up is its warning. The aim while winding up is already in the state.
- **Shatter and Split Fire** change nothing about who decides hits.
- Every step gets its tests over the simulated network, as usual.

### Bots
They pick at random. How they use a spell is its tactic, a file each in `server/src/bots/tactics/`; the bot itself only knows movement and asks the tactics of the spells it has ready. A new spell needs one (compile error otherwise).

## Building it
Each step ends in something to play, and is finished and tested before the next.

1. **Upgrades as a system, with items. Built.** The catalogue, rarity, ranks, equipment slots and what is on offer; the upgrade screen shows rarity and kind; `DEVGOD`. *To play with:* the plain boots and amulets, the Wizard's Amulet and the Vampiric Cloak. They only change numbers, so they test the system and not themselves.
2. **Five spell slots and the new bar. Built.** Keys 1, 2 and 3 (now Q, E and R) with mouse aim, larger icons with their keys. Rename ice spikes to icicles.
3. **Statuses. Built.** Freezing moved over, then *Revenge, Deep Freeze, Escapist Boots*.
4. **Spell upgrades. Built.** Numbers per player's spell, several projectiles at once, bonuses against statuses: *Hail, Split Fire, Shatter*.
5. **Slam. Built,** with dash moved out into its own file first, and picked spells going into the next free slot. Bots use it.
6. **Arcane Torrent,** the first field, and then **Arcane Laser** as the starting spell. **Built,** but neither stayed: the starting spell is now **Slash (built)**. Bots can use all three, and have a tactic per spell.
7. **Gravity Well,** the second field. Bots use it.
8. **Arcane Lance.** Bots use it.

Then play it, tune the numbers, and make rarity depend on the round.
