#!/usr/bin/env bash
# Start one Oppalix Fiber node on CKB Testnet.
#   Usage: scripts/start-node.sh maker|trader
# Same command as step 4 of https://www.fiber.world/docs/quick-start/transfer-stablecoin:
#   FIBER_SECRET_KEY_PASSWORD=... RUST_LOG=info ./fnn -c config.yml -d .
set -euo pipefail

NODE="${1:-}"
if [[ "$NODE" != "maker" && "$NODE" != "trader" ]]; then
  echo "Usage: $0 maker|trader" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR="${ROOT}/nodes/${NODE}"
FNN="${ROOT}/bin/fnn"

[[ -x "$FNN" ]] || { echo "fnn not found. Run scripts/install-fnn.sh first." >&2; exit 1; }
[[ -f "${DIR}/ckb/key" ]] || { echo "No key at ${DIR}/ckb/key. See README, 'How to run'." >&2; exit 1; }

# fnn encrypts ckb/key with FIBER_SECRET_KEY_PASSWORD on its first start, and
# needs the same password on every start after that. We ask for it with hidden
# input (unless it is already set) so it never ends up in shell history or the repo.
if [[ -z "${FIBER_SECRET_KEY_PASSWORD:-}" ]]; then
  read -r -s -p "Password for the ${NODE} node key: " FIBER_SECRET_KEY_PASSWORD
  echo
  # A plain 64-hex-char key file means this is the first start. A typo now
  # would encrypt the key with the wrong password, so ask twice.
  if grep -Eq '^[0-9a-fA-F]{64}$' "${DIR}/ckb/key"; then
    read -r -s -p "First start: type it again to confirm: " CONFIRM
    echo
    [[ "$FIBER_SECRET_KEY_PASSWORD" == "$CONFIRM" ]] || { echo "Passwords don't match." >&2; exit 1; }
  fi
fi
[[ -n "$FIBER_SECRET_KEY_PASSWORD" ]] || { echo "Password can't be empty." >&2; exit 1; }
export FIBER_SECRET_KEY_PASSWORD

export RUST_LOG="${RUST_LOG:-info}"
cd "$DIR"
exec "$FNN" -c config.yml -d .   # exec: Ctrl+C goes straight to fnn
