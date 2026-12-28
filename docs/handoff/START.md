# Start here

For a new chat taking over this project. Read this file and `NEXT.md`, then stop reading: open the rest only when the task needs it.

**wiz** is a commercial indie game: an online PvP 2D platformer with Spellbreak-like spell combat and fast movement, in the browser now and on Steam later. TypeScript, Phaser 4, a deterministic integer sim shared by client and server, server-authoritative netcode with prediction. It is a playable prototype, deployed on one AWS machine.

## Read when needed

| Before you… | Read |
|---|---|
| do anything | `CLAUDE.md` (already in your context in Claude Code): code layout, commands, sim and netcode rules |
| pick up work | `docs/handoff/NEXT.md`: current state, what is next, open questions |
| change anything players do or see online | `docs/handoff/NETCODE.md` (short), then the section of `docs/ARCHITECTURE.md` it points to |
| add a spell, ability or mechanic | also the checklist, `docs/ARCHITECTURE.md` section 6. Answer it before writing code |
| change how the game feels or looks, or build a level | `docs/handoff/DESIGN.md` |
| test, commit, deploy, or write to the user | `docs/handoff/WORKING.md` |
| work on the main game mode: sides, shrines, rounds, upgrades | `docs/GAME_MODE.md`. The rules are agreed, the numbers are guesses |
| work on upgrades, items or spells | `docs/UPGRADES.md`: the agreed first set, the code design, the steps |
| look for ideas for spells, equipment or consumables | `docs/IDEAS.md`. Undecided; don't build from it unasked |
| need a URL option, key or setting | `docs/CHEATSHEET.md` |
| set up or fix a server | `docs/DEPLOY.md` |

Search these files for a heading rather than reading them whole.

## The rules that matter most
1. **Netcode quality comes first.** A feature that can't feel right online gets redesigned, not shipped with an exception.
2. **One general rule, no per-feature hacks.** The user has rejected special cases (a rewind percentage per spell). Proven techniques only, nothing experimental.
3. **Gameplay lives in `packages/sim`,** in integers, deterministic. The client never decides outcomes.
4. **Do what was asked, then stop.** Suggest more; don't build it.
5. **Commit, push and deploy only when the user asks.**

## Getting started
1. Read `NEXT.md`.
2. Run `git status` and `git log --oneline -5`. If `node_modules` is missing, run `npm install`. Then run `npm run check`; everything should pass.
3. Tell the user you are ready, in a few lines: where the project stands, what you would do next, and the open questions from `NEXT.md` that block it. Don't start building until they answer.

## Keeping this useful
When a decision or the plan changes, update the matching file in the same commit. Keep these files short: replace what is outdated, don't append a history (git has it).
