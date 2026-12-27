# Working on it

## With the user
- They design and playtest; you build. They judge by feel, so make it easy to try: give the URL or command.
- Explain in plain words, without code, unless asked. Say what changed, what to expect in play, and any side effect.
- Small tuning requests are frequent. Make the change, say the old and new number.
- Give suggestions with a recommendation, separate from the work. Say so when an idea would hurt the netcode.

## Checking
- `npm run check` before calling anything done. Also look at visible changes in the browser.
- Quickest full test, no servers needed: `http://localhost:5173/?net=sim&rtt=60&jitter=5&bots=3`. Add `auto=1` to have the game play itself.
- In development the console has `wiz`, `wizLobby` and `wizServer`.
- The user may have `npm run dev` running (ports 5173, 8786, 8787). Leave it; use other ports for your own and stop them after.
- For balance questions, run bots against each other in a throwaway test and count, rather than guessing.
- `online.test.ts` uses its own arena with spawns side by side, so changing a level doesn't break it.
- The golden replay fails when sim behaviour changes. If that was intended, `npx vitest run -u`, and say so in the commit.

## Git and deploying
- Commit to `master`, when asked. Subject in the imperative, then a few bullets on what and why.
- `npm run deploy` checks, builds, uploads and restarts, which ends matches in progress. `deploy:fast` skips the checks, `deploy:rollback` undoes. Commit first, so the release is named after a real commit.
- After deploying, join a match on the live page once and leave again.
- Two files are not in git, and only the user can bring them to a new computer: `deploy/config.json` (server address, key path, live settings) and the SSH key it names. Never commit either, or put the address in a doc.
- The user works on two computers: pull before starting, and remind them to push at the end.

## Traps
- Local Node 22.11 is why Vite is pinned to 6.
- PowerShell drops a bare `--`, so `npm run dev -- --host` fails: use `npm run dev:lan`.
- A deployed page has no debug UI unless `"debug": true` is in the deploy config. `npm run dev` always has it.
- `npm run dev` fills the lobby with bots up to 3. `$env:MIN_PLAYERS=0` turns that off.
