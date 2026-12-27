# Prepares a Linux machine (Ubuntu, Debian, Amazon Linux 2023) to run wiz. Run by
# `npm run deploy:setup`, as root, with PORT and CADDYFILE set. Safe to run again.
# Everything lives in /opt/wiz, /etc/wiz and /var/lib/wiz, plus three systemd services.
set -euo pipefail
NODE_VERSION=22.24.0
CADDY_VERSION=2.11.9
fail() { echo "Setup stopped: $*" >&2; exit 1; }

case "$(uname -m)" in
  x86_64) node_arch=x64; caddy_arch=amd64 ;;
  aarch64) node_arch=arm64; caddy_arch=arm64 ;;
  *) fail "unsupported processor $(uname -m)" ;;
esac
command -v systemctl >/dev/null || fail "this system has no systemd"
command -v curl >/dev/null || fail "curl is missing; install it first"
glibc=$(getconf GNU_LIBC_VERSION | cut -d' ' -f2)
[ "$(printf '%s\n' 2.28 "$glibc" | sort -V | head -1)" = 2.28 ] || fail "this Linux is too old (glibc $glibc). Use Ubuntu 24.04 or Amazon Linux 2023."

# Don't fight over the port with something already running here.
if ! systemctl is-active --quiet wiz-caddy && ss -Hltn "sport = :$PORT" | grep -q .; then
  ss -ltnp "sport = :$PORT" >&2
  fail "port $PORT is already used by the program above. Stop it, or put another port in \"site\" (http://<ip>:8080)."
fi

id wiz >/dev/null 2>&1 || useradd --system --home-dir /opt/wiz --shell /usr/sbin/nologin wiz
mkdir -p /opt/wiz/releases /opt/wiz/bin /etc/wiz /var/lib/wiz
chown wiz: /var/lib/wiz
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"

if [ "$(/opt/wiz/node/bin/node --version 2>/dev/null)" != "v$NODE_VERSION" ]; then
  echo "Installing Node $NODE_VERSION"
  file=node-v$NODE_VERSION-linux-$node_arch.tar.gz
  curl -fsSLO "https://nodejs.org/dist/v$NODE_VERSION/$file"
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt" | grep "  $file\$" | sha256sum -c --quiet
  rm -rf /opt/wiz/node && mkdir /opt/wiz/node
  tar -xzf "$file" -C /opt/wiz/node --strip-components=1 --no-same-owner
fi
if ! /opt/wiz/bin/caddy version 2>/dev/null | grep -q "^v$CADDY_VERSION "; then
  echo "Installing Caddy $CADDY_VERSION"
  file=caddy_${CADDY_VERSION}_linux_$caddy_arch.tar.gz
  base=https://github.com/caddyserver/caddy/releases/download/v$CADDY_VERSION
  curl -fsSLO "$base/$file"
  curl -fsSL "$base/caddy_${CADDY_VERSION}_checksums.txt" | grep "  $file\$" | sha512sum -c --quiet
  tar -xzf "$file" --no-same-owner caddy
  install -m 755 caddy /opt/wiz/bin/caddy
fi

# What the game server proves itself with to the main server. Never leaves this machine.
if [ ! -f /etc/wiz/secret.env ]; then
  (umask 077 && echo "SERVER_KEY=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')" > /etc/wiz/secret.env)
fi
printf '%s\n' "$CADDYFILE" > /etc/wiz/Caddyfile
XDG_DATA_HOME=$tmp XDG_CONFIG_HOME=$tmp /opt/wiz/bin/caddy validate --config /etc/wiz/Caddyfile --adapter caddyfile >"$tmp/caddy.log" 2>&1 || { cat "$tmp/caddy.log" >&2; fail "bad Caddyfile"; }

service() { # name, description, command, extra lines
  cat > "/etc/systemd/system/wiz-$1.service" <<UNIT
[Unit]
Description=wiz: $2
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
User=wiz
ExecStart=$3
Restart=always
RestartSec=2
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
$4

[Install]
WantedBy=multi-user.target
UNIT
}
node="/opt/wiz/node/bin/node --enable-source-maps /opt/wiz/current/server"
service main "main server" "$node/main-server.cjs" "Environment=NODE_ENV=production
EnvironmentFile=/etc/wiz/secret.env"
service game "game server" "$node/game-server.cjs" "Environment=NODE_ENV=production
EnvironmentFile=/etc/wiz/secret.env
EnvironmentFile=-/etc/wiz/game.env
Nice=-5"
service caddy "web server" "/opt/wiz/bin/caddy run --config /etc/wiz/Caddyfile --adapter caddyfile" "Environment=XDG_DATA_HOME=/var/lib/wiz XDG_CONFIG_HOME=/var/lib/wiz
ReadWritePaths=/var/lib/wiz
AmbientCapabilities=CAP_NET_BIND_SERVICE"

systemctl daemon-reload
systemctl enable --quiet wiz-main wiz-game wiz-caddy
systemctl restart wiz-caddy
sleep 1
systemctl is-active --quiet wiz-caddy || { journalctl -u wiz-caddy -n 20 --no-pager >&2; fail "the web server didn't start"; }
echo "The machine is ready."
