# Switches the server to another version of the game, and back if it doesn't
# work. Run by scripts/deploy.mjs as root, with ACTION set:
#   release   unpack UPLOAD as RELEASE, with GAME_ENV as the game server's settings
#   rollback  return to the version before the current one
set -euo pipefail
ROOT=${ROOT:-/opt/wiz}
ETC=${ETC:-/etc/wiz}
KEEP=5
cd "$ROOT/releases" 2>/dev/null || { echo "This machine isn't set up yet: run npm run deploy:setup first." >&2; exit 1; }

current=$(basename "$(readlink "$ROOT/current" || true)")
use() {
  ln -sfn "$ROOT/releases/$1" "$ROOT/next"
  mv -T "$ROOT/next" "$ROOT/current" # atomic
  systemctl restart wiz-main wiz-game
}
# Both servers are up and have found each other.
healthy() {
  for _ in $(seq 30); do
    sleep 1
    if curl -fs --max-time 2 http://127.0.0.1:8786/lobbies | grep -q '"id"' && systemctl is-active --quiet wiz-main wiz-game; then return 0; fi
  done
  return 1
}

if [ "$ACTION" = rollback ]; then
  target=$(ls -1 | sort | awk -v c="$current" '$0 < c' | tail -1)
  [ -n "$target" ] || { echo "There is no older version to go back to." >&2; exit 1; }
else
  target=$RELEASE
  mkdir "$target"
  tar -xzf "$UPLOAD" -C "$target" --no-same-owner
  chmod -R u=rwX,go=rX "$target"
  rm -f "$UPLOAD"
  [ ! -f "$ETC/game.env" ] || cp "$ETC/game.env" "$ETC/game.env.old"
  printf '%s\n' "$GAME_ENV" > "$ETC/game.env"
fi

use "$target"
if ! healthy; then
  echo "Version $target doesn't work:" >&2
  journalctl -u wiz-main -u wiz-game -n 30 --no-pager >&2 || true
  if [ -n "$current" ] && [ -d "$current" ]; then
    [ "$ACTION" = rollback ] || [ ! -f "$ETC/game.env.old" ] || mv "$ETC/game.env.old" "$ETC/game.env"
    use "$current"
    [ "$ACTION" = rollback ] || rm -rf "${target:?}"
    echo "Went back to $current." >&2
  fi
  exit 1
fi
ls -1 | sort | head -n -$KEEP | while read -r old; do [ "$old" = "$target" ] || rm -rf "${old:?}"; done
echo "Running version $target."
