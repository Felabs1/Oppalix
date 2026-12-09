#!/usr/bin/env bash
# Download the official Fiber node (fnn + fnn-cli) into bin/.
# Follows step 1 of https://www.fiber.world/docs/quick-start/transfer-stablecoin
set -euo pipefail

VERSION="v0.10.1"

# This release asset is built for Apple Silicon Macs only.
if [[ "$(uname -s)" != "Darwin" || "$(uname -m)" != "arm64" ]]; then
  echo "This script only supports Apple Silicon Macs. Pick another asset from:" >&2
  echo "https://github.com/nervosnetwork/fiber/releases/tag/${VERSION}" >&2
  exit 1
fi

ASSET="fnn_${VERSION}-aarch64-darwin-portable.tar.gz"
URL="https://github.com/nervosnetwork/fiber/releases/download/${VERSION}/${ASSET}"

# Work in <repo>/bin no matter where the script is called from.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "${ROOT}/bin"
cd "${ROOT}/bin"

curl -fL -o "${ASSET}" "${URL}"   # -f: fail on HTTP errors, -L: follow GitHub's redirect
tar -xzf "${ASSET}"               # unpacks fnn, fnn-cli and config/ templates
rm "${ASSET}"

# macOS blocks quarantined downloads from running. curl usually doesn't set
# the flag, so "no such attribute" is fine and ignored.
xattr -d com.apple.quarantine fnn fnn-cli 2>/dev/null || true

./fnn --version
