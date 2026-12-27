# Netcode in one page

The standard every change is held to. Full reasoning and numbers: `docs/ARCHITECTURE.md` (section in brackets).

## The model
- 60 Hz fixed-step sim, the same code on both sides. Clients send inputs, never outcomes. [5]
- **You: predicted.** Inputs apply at once; each snapshot is restored and unconfirmed inputs replayed. [5]
- **Others: interpolated** slightly in the past, by a delay that adapts to jitter. Never extrapolated. [5]
- **Projectiles: simulated to the present** on every client, so what you dodge is where it is. [5]
- **Hits: full rewind,** up to 8 ticks, the same for every spell. [5]
- **Damage, deaths, health, scores: only from the server.** Never show a kill and take it back. [5]
- Messages are safe to lose or reorder, apart from the few that are sent once. [4]
- Rules and scores live in the server's `GameMode` and `Scoreboard`, never in the sim. [3]

## Never
- Gameplay state or decisions in the client or in Phaser.
- Floats, `Math.random`, `Date` or trig functions in `packages/sim`.
- A special netcode rule for one spell.
- Players colliding with each other, or continuous pulling of another player: neither can be predicted.
- Instant hits without a wind-up or travel time to react to.
- Trusting anything from a client: range, cost, cooldown and target are checked by the sim.
- Effects or sounds on hitting a player straight from prediction. Follow `isNewBlast` / `showMissedBlasts` in `OnlineSession`.
- Heavy work during play. Building a level's art freezes the page for ~375 ms (`Stage.prepare` does it between rounds).

## Every change
1. Go through the checklist. [6]
2. New per-player state is sent to everyone 60 times a second: derive what you can. Bandwidth is the main known gap. [7]
3. Bump the right version: `STATE_VERSION` for state, the config version for config, `PROTOCOL_VERSION` for the wire.
4. Add a case to `packages/game/test/online.test.ts`, over the simulated network.
5. Play it at `?net=sim&rtt=150&jitter=20&loss=5&bots=2`. On a steady link the debug HUD should show next to no mispredictions.
