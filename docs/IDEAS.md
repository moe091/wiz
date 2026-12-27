# Ideas

Things we might build later. Nothing here is decided or scheduled; what is decided goes in `ARCHITECTURE.md`, or in `GAME_MODE.md` for the main mode. Where this file differs from those, they win. Numbers are starting points.

⚠ marks an idea with a netcode or balance catch, explained under [Things to watch](#things-to-watch).

## Levels
- A bigger, more dynamic level with more verticality.
- Different kinds of areas: open ones, and closed-off ones with corridors, corners and obstacles.
- Built on level-design practice from FPS and other combat games (see [Level design](#level-design)).
- More obstacles and dynamic elements.
- Powerups and pickups placed in the level.

## Progression

**Within a round**
- Powerups in the level, either temporary or lasting the whole round.
- One or two empty spell slots, filled with spells picked up or bought.

**Points**
- Earned for kills, assists, damage and placement.
- Pickups and powerups that give points, or change how they are earned.
- Spent between rounds on equipment, new spells, upgrades to spells you have, movement abilities and consumables.

## Equipment

**Boots**
- Move faster
- Jump higher
- Levitate faster
- Shorter dash cooldown

**Armor**
- An armor amount on top of health

**Rings**
- More maximum mana
- Faster mana regeneration
- Mana back on damage dealt
- Negate X% of damage, draining mana instead of health

**Spellbooks**

| Type | Effect |
|---|---|
| Spells | Fireballs shoot out mini fireballs when they hit a surface ⚠ |
| Spells | Ice spikes spawn extra spikes ⚠ |
| Spells | Freeze you apply slows by 50% instead of 30% |
| Movement | Direct fireball hits take 1 s off the dash cooldown |
| Movement | Two dash charges, each with the normal cooldown |
| Damage | Lifesteal |
| Damage | More damage the more mana you have |
| Damage | More damage the lower your health |
| Damage | Fireballs do extra damage to opponents in the air |
| Damage | Each kill: +4% damage until you die ⚠ |
| Defence | Less damage taken the lower your mana |
| Defence | Freeze on you lasts 50% shorter |
| Defence | Each death: 4% less damage taken |

## Movement abilities
Bought or upgraded like spells.
- **Teleport**
- **Spring jump**
- **Flash:** a dash of only 0.1 s, very fast, short cooldown
- **Fly:** lasts long; levitating is faster and costs less mana

## Consumables
- **Health potion, mana potion**
- **Berserker potion:** +20% damage for 20 s
- **Tempo potion:** resets all cooldowns at once
- **Mines:** placed, invisible, explode or freeze on contact ⚠
- **Smoke bomb:** a puff of smoke, then invisible for 2 s or until you attack ⚠

## Spells
- **Status effects** and spell elements (frozen, burning…): planned, see "Known gaps" in `ARCHITECTURE.md`.
- **Ice spikes in waves:** three waves per point, about 0.5 s apart, to control an area.

---

*Below: notes on the ideas above, not ideas in themselves.*

## Level design
- **Loops, not dead ends.** Every area has at least two ways out, ideally at different heights.
- **Height is an advantage that costs something.** The top sees more and rains spikes, so make it exposed and reachable from several sides.
- **Something worth fighting over.** Put the best pickup in a risky, central spot, on a timer everybody can learn.
- **Mix the distances.** Open areas suit fireballs, low ceilings block spikes, corridors reward splash damage. Moving between them should change who has the edge.
- **Cover breaks up long views,** and no spot covers everything.
- **Spawns are spread out,** out of sight of the main fights, with two exits.
- **Landmarks.** Each area looks different enough to name.
- **Sized for the player count.** Too big feels empty: the time from respawning to the next fight should be about 5 to 10 s.
- **Grey boxes first.** Play it in flat shapes until it is fun, then decorate.

## Things to watch
- **Build one modifier system, not thirty special cases.** Most equipment changes a stat (speed, damage, cooldown, mana). The rest reacts to an event (hit, kill, death, surface hit). Player stats are one shared `PlayerConfig` now, so they would have to become per player, in the sim, and predicted.
- **Snowballing.** Bonuses for kills, plus points for kills, let the leader run away with the match. Counter with catch-up income, bounties on the leader, or upgrades that add options rather than power.
- **Invisible things.** Every client is sent every player's position, so a modified client would see invisible players and mines. The server must stop sending what a player can't see.
- **More projectiles** cost bandwidth, since each is sent to everyone. Cap them per player.
- **Shop time.** The break between rounds is 15 s, which is short for shopping. Offering three random choices is faster than a full shop.
- **Matches need an arc.** Buying between rounds only pays off when several rounds belong together, such as five short rounds with a final winner.
