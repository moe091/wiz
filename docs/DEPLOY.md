# Putting the game on a server

One small Linux machine runs everything. Your PC builds the game and sends only
the finished files, so the machine never compiles anything.

```
browser ──► port 80: Caddy ──► the page (client)
                           ├──► /api   main server (8786, not public)
                           └──► /play  game server (8787, not public)
```

| Command | What it does |
|---|---|
| `npm run deploy` | Type checks and tests, then build, upload, switch over |
| `npm run deploy:fast` | Same without the checks (well under a minute) |
| `npm run deploy:rollback` | Back to the version before |
| `npm run deploy:logs` | Live output of the servers (Ctrl+C to stop) |
| `npm run deploy:setup` | Prepares the machine: once, or after changing `site` |

- **It deploys the files on your PC**, committed or not. Uncommitted ones get `-edited` in the version name.
- **Players are thrown back to the menu** when you deploy. They should refresh the page, so they don't play on with the old version.
- **A version that doesn't start is undone** automatically. The last 5 are kept.

## First time

### 1. Look at your instance
[AWS console](https://console.aws.amazon.com/ec2/) → **EC2** → **Instances**. Nothing there? Try other regions, top right.
Click the instance and note:

- **Public IPv4 address**. If it is stopped: Instance state → Start.
- **Key pair name** (under Details). You need that `.pem` file; AWS can't give it to you again.
- **Platform details / AMI name.** It must be Ubuntu 22.04 or newer, Debian 12, or Amazon Linux 2023.

Launch a new one instead if the key is lost, the system is older, or something else you care about runs on it:
**Launch instances** → Ubuntu Server 24.04 → type `t3.micro` (enough for a lobby of friends) → **Create new key pair** (`.pem`) and keep the file in `C:\Users\<you>\.ssh`.
Pick the region closest to your players before you launch: distance is most of their ping.

### 2. Open the right ports
Instance → **Security** tab → click the security group → **Edit inbound rules**. There should be exactly:

| Type | Source | Why |
|---|---|---|
| SSH (22) | My IP | You, deploying. Choose "My IP" again when your home address changes |
| HTTP (80) | Anywhere-IPv4 | Players |

Not 8786 or 8787: those stay inside the machine.

### 3. Tell the project about it
Copy `deploy/config.example.json` to `deploy/config.json` (git ignores it) and fill it in:

| Field | Value |
|---|---|
| `ssh` | `ubuntu@<ip>`, or `ec2-user@<ip>` on Amazon Linux, `admin@<ip>` on Debian |
| `key` | Path of the `.pem` file, with `/` instead of `\` |
| `site` | `http://<ip>`: what players type |
| `debug` | `true` to have debug panels, keys and hitboxes on the deployed page (U shows them). `false` for players |
| `game` | Test lobby settings from `CHEATSHEET.md`: `MIN_PLAYERS`, `BOTS`, `BOT_DIFFICULTY`, `ROUND_SECONDS`, `MAP`… |

### 4. Go
```powershell
npm run deploy:setup
npm run deploy
```
Then open `http://<ip>`.

## If something goes wrong

| Message | Fix |
|---|---|
| `Connection timed out` during setup | Wrong IP, instance stopped, or port 22 not open to your current IP |
| `Permission denied (publickey)` | Wrong key, or wrong user name before the `@` |
| `UNPROTECTED PRIVATE KEY FILE` | Move the `.pem` into `C:\Users\<you>\.ssh` |
| `port 80 is already used` | Something else runs there. Stop it or use another port in `site` |
| Runs on the server, but can't be reached | Port 80 isn't open in the security group |

## Good to know

- **The IP changes when you stop and start the instance** (not on reboot). An **Elastic IP** (EC2 → Elastic IPs → Allocate, then Associate) stays the same. After a change, update `config.json` and run `npm run deploy`.
- **Cost.** Traffic is the part that grows: about 56 KB/s per player in a 10-player lobby, so 2 GB per hour for all ten. AWS includes some each month and charges for the rest. Set an alarm under Billing → Budgets.
- **Anyone with the address can play.** There are no accounts, and connections aren't limited yet (see "Known gaps" in `ARCHITECTURE.md`).
- **HTTPS later:** point a domain at the IP, open port 443, set `site` to `https://play.example.com`, then `deploy:setup` and `deploy`. Caddy gets the certificate by itself.

## Measuring real performance

- **In the game**, the panel top left: `rtt` (ping), `jitter`, `remote` (how far in the past others are drawn), `mispredict` (should hardly rise).
- **On the server**, `npm run deploy:logs` prints for every player: `slack` (how many ticks early their inputs arrive) and `missed` (inputs that came too late).
