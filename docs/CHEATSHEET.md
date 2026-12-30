# Cheat sheet

## Commands (run in the project folder)

| Command | What it does |
|---|---|
| `npm run dev` | Everything: game, main server, game server |
| `npm run dev:lan` | Same, and other devices on your network can join at `http://<your-ip>:5173` |
| `npm run dev:client` | Only the game (enough for the sandbox and simulated server) |
| `npm run dev:main` | Only the main server (port 8786) |
| `npm run dev:server` | Only the game server (port 8787) |
| `npm run check` | Type checks, lint and all tests |
| `npm run art` | Repack sprites after adding or changing art |
| `npm run sounds` | Make the generated sounds again after changing a recipe. To use a recording instead, put it in `packages/game/sounds/recorded` (see the README there) |
| `npm run deploy` | Puts the game on the server. `deploy:fast` skips the checks, `deploy:rollback` undoes it, `deploy:logs` shows its output. First time: `docs/DEPLOY.md` |

Stop with Ctrl+C.

## Test lobby settings

Set these before the command, in the same PowerShell window:

```powershell
$env:BOTS=3; $env:ROUND_SECONDS=60; npm run dev
```

| Setting | Default | What it does |
|---|---|---|
| `MIN_PLAYERS` | 8 | Bots fill the test lobby up to this many while anybody plays, and leave as people join. 0: never |
| `BOTS` | 0 | Bots that are always in the test lobby |
| `BOT_DIFFICULTY` | medium | `easy`, `medium` or `hard` |
| `ROUND_SECONDS` | 300 | Match length in the test lobby, in seconds |
| `MATCH_POINTS` | 200, or 80 when everybody is on their own | Team points that win a round in matches made with Create Match |
| `MATCH_MAP` | `triad` | Which level matches among friends play |
| `MATCH_RESULTS_SECONDS` | 10 | How long the results of each of those rounds stay up |
| `DRAFT_SECONDS` | 30 | Time to pick upgrades before each of those rounds |
| `DEVGOD` | false | `true`: in those matches, players whose name ends in `_dev` can also take any upgrade they like, for testing. Anybody can use such a name, so not while strangers play |
| `MAX_LOBBIES` | 20 | How many matches can run at the same time |
| `INTERMISSION_SECONDS` | 15 | End screen length |
| `MAP` | `sanctum` | Which level the test lobby plays: `sanctum`, `triad`, `level1` (the old test course), or `all` to play them in turn |
| `SNAPSHOT_INTERVAL` | 1 | Server updates every N ticks (1 = 60 per second, 2 = 30) |

They stay set until you close the window. To clear one: `Remove-Item Env:BOTS`

## URLs

| URL | What it opens |
|---|---|
| http://localhost:5173 | Menu |
| `http://localhost:5173/?match=…` | Menu, with a button to join a friend's match. Create Match gives you this link |
| http://localhost:5173/?offline=1 | Solo sandbox with the tuning panel |
| http://localhost:5173/?players=2 | Two players on one keyboard |
| http://localhost:5173/?net=sim&rtt=0&jitter=0&bots=3 | Private match with 3 bots, no lag |
| http://localhost:5173/?net=sim&rtt=150&jitter=20&loss=5&bots=3 | Same, on a bad connection |
| http://localhost:5173/?net=sim&bots=3&round=20&break=5 | Same, with 20 s matches and 5 s breaks |
| http://localhost:5173/?server=ws://localhost:8787 | Straight into the test lobby, no menu |
| http://localhost:5173/?clean=1 | Menu, then the real lobby without debug UI, for recording |
| http://localhost:5173/?rtt=150&jitter=20&loss=5 | Menu, then the real lobby with added lag |

`?net=sim` runs its own server inside the page, so it only needs `dev:client`, and nobody else can join. To see what a connection stall is like, run `wizServer.link.stall({ ms: 2000, drainPerMs: 0.2 })` in the browser console there: 2 s without packets, then the backlog, 0.2 packets per ms.

## URL options (combine with `&`)

| Option | What it does |
|---|---|
| `bots=3` | Number of bots. Only with `net=sim`; for the test lobby use `MIN_PLAYERS` or `BOTS` |
| `difficulty=easy` | `easy`, `medium` (default) or `hard`: the bots of `net=sim`, and the autopilot. For the test lobby use `BOT_DIFFICULTY` |
| `rtt=150` | Added ping in ms |
| `jitter=20` | Random variation in ping, ms |
| `loss=5` | Lost packets, % |
| `round=20`, `break=5` | Match and end screen length in seconds (`net=sim` only) |
| `map=level1` | Which level, `sanctum` by default (offline and `net=sim`; alone it opens the sandbox) |
| `name=moe` | Player name |
| `auto=1` | Plays for you; `auto=move` never shoots |
| `clean=1`, `clean=0` | Without or with debug UI. Local default: with. Deployed: only if `"debug": true` in `deploy/config.json`, and hidden until you add `?clean=0` or press U. Works with every URL here |
| `gfx=debug` | Hitboxes instead of art |

A second browser window with `?server=ws://localhost:8787&name=dummy&auto=1` gives you an opponent that shoots back.
Keep it visible: browsers pause hidden and minimized windows.

## Keys

| Key | What it does |
|---|---|
| Left click | Fireball, at the mouse |
| Right click | Slash, towards the mouse: short range, stops people in their tracks and destroys fireballs in its way. 6 s cooldown, 3 s if it destroys something, which also makes your next fireball stronger (you glow purple until then) |
| Q, E, R | Spells in slots 3 to 5, once you have any. Aimed with the mouse. The side buttons of the mouse do the same as Q (back) and E (forward) |
| Space (hold), or L | Levitate |
| (once picked) hold + drag | Icicles: draw a line and let go (hold for at least 0.13 s), they fall from ten points along it |
| - and + | Volume (also a slider in the menu) |
| Tab (hold) | Scoreboard |
| Esc | Leave to the menu. In full screen, the first press only leaves full screen |
| Alt+Enter | Full screen on or off (also a button in the menu) |
| U | Hide or show all debug UI. While hidden, the debug keys below are off, so you can't hit one by accident |
| P / N / M | Pause / step one tick / slow motion (sandbox) |
| Backspace | Reset (sandbox) |
| H / T / V | Hitboxes (players blue, spells red; a red box stays for a moment where a spell hit) / trails / velocity lines |
| Mouse wheel | Zoom |
| 5–9 | Level look switches |
