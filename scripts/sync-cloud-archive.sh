#!/usr/bin/env bash
# Continuously pulls the latest atomic checkpoint from the remote cloud VM into
# `public/evolution/beauty-archive.json` so the Vite dev server (`/beauty-evolution.html`)
# auto-displays live cloud champions without interrupting active 3D inspection.
#
# Usage:
#   bash scripts/sync-cloud-archive.sh [user@host] [interval_seconds] [remote_path]
set -euo pipefail

# Ensure Node (including nvm installs under systemd --user) is on PATH
for nvm_bin in "${HOME}"/.nvm/versions/node/*/bin; do
  if [[ -x "${nvm_bin}/node" ]]; then
    export PATH="${nvm_bin}:${PATH}"
  fi
done
export PATH="/usr/local/bin:/usr/bin:/bin:${PATH}"
if [[ -z "${SSH_AUTH_SOCK:-}" && -S "/run/user/$(id -u)/gcr/ssh" ]]; then
  export SSH_AUTH_SOCK="/run/user/$(id -u)/gcr/ssh"
fi

REMOTE="${1:-isuo1540@34.44.130.134}"
INTERVAL="${2:-20}"
REMOTE_PATH="${3:-~/flowercraft/public/evolution/beauty-archive.json}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_FILE="${ROOT_DIR}/public/evolution/beauty-archive.json"
TMP_FILE="${OUT_FILE}.cloudsync.tmp"

mkdir -p "$(dirname "${OUT_FILE}")"
LAST_REMOTE_SIG=""

echo "[cloud-sync] Watching ${REMOTE}:${REMOTE_PATH} -> ${OUT_FILE} every ${INTERVAL}s"

while true; do
  SIG="$(ssh -o BatchMode=yes -o ConnectTimeout=5 "${REMOTE}" "stat -c '%Y:%s' ${REMOTE_PATH} 2>/dev/null || true" 2>/dev/null || true)"
  if [[ -n "${SIG}" && "${SIG}" != "${LAST_REMOTE_SIG}" ]]; then
    if scp -q -o BatchMode=yes -o ConnectTimeout=8 "${REMOTE}:${REMOTE_PATH}" "${TMP_FILE}" 2>/dev/null; then
      if node -e 'const d = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); if (!d.roundMeta && !d.diverseChampions) process.exit(1);' "${TMP_FILE}" 2>/dev/null; then
        mv "${TMP_FILE}" "${OUT_FILE}"
        LAST_REMOTE_SIG="${SIG}"
        echo "[cloud-sync] $(date +%H:%M:%S) updated (${SIG})"
      else
        rm -f "${TMP_FILE}"
      fi
    fi
  fi
  sleep "${INTERVAL}"
done
