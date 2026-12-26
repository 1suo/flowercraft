#!/usr/bin/env bash
# Launch a high-vCPU Google Cloud Spot VM (covered by Google AI Ultra's $100/mo GCP credit)
# to run massive multi-worker evolution and pull back `public/evolution/beauty-archive.json`.
#
# Run directly inside Google Cloud Shell (https://shell.cloud.google.com) or any authenticated gcloud shell:
#   bash scripts/run-remote-gcp.sh [preset] [generations] [machine_type] [zone]
#
# Example:
#   bash scripts/run-remote-gcp.sh clean-regular-topology 60 c3-standard-44 us-central1-a
set -euo pipefail

PRESET="${1:-clean-regular-topology}"
GENERATIONS="${2:-60}"
MACHINE="${3:-c3-standard-44}"
ZONE="${4:-us-central1-a}"
VM_NAME="edenica-evo-$(date +%s)"
REPO_URL="${REPO_URL:-https://github.com/1suo/flowercraft.git}"
BRANCH="${BRANCH:-local}"

echo "==> Creating Spot VM ${VM_NAME} (${MACHINE} in ${ZONE}) for preset=${PRESET}, gens=${GENERATIONS}..."
gcloud compute instances create "${VM_NAME}" \
  --zone="${ZONE}" \
  --machine-type="${MACHINE}" \
  --provisioning-model=SPOT \
  --instance-termination-action=DELETE \
  --image-family=debian-12 \
  --image-project=debian-cloud \
  --boot-disk-size=20GB

cleanup() {
  echo "==> Deleting Spot VM ${VM_NAME}..."
  gcloud compute instances delete "${VM_NAME}" --zone="${ZONE}" --quiet || true
}
trap cleanup EXIT

echo "==> Waiting for SSH..."
for _ in $(seq 1 24); do
  if gcloud compute ssh "${VM_NAME}" --zone="${ZONE}" --command="echo ready" >/dev/null 2>&1; then
    break
  fi
  sleep 5
done

echo "==> Installing Node 22, cloning ${BRANCH}, and running multi-worker evolution..."
gcloud compute ssh "${VM_NAME}" --zone="${ZONE}" --command="
set -euo pipefail
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - >/dev/null
sudo apt-get install -y -qq nodejs git >/dev/null
git clone --depth 1 -b '${BRANCH}' '${REPO_URL}' flowercraft
cd flowercraft
CORES=\$(nproc)
WORKERS=\$(( CORES > 4 ? CORES - 2 : CORES ))
echo \"Running on \${CORES} vCPUs (\${WORKERS} workers)...\"
node scripts/evolve-beauty.mjs \
  --workers \"\${WORKERS}\" \
  --preset '${PRESET}' \
  --resume public/evolution/beauty-archive.json \
  --init 84 \
  --generations '${GENERATIONS}' \
  --batch 64 \
  --seed 20261226 \
  --out public/evolution/beauty-archive.json
"

echo "==> Downloading evolved archive to ./public/evolution/beauty-archive.json..."
mkdir -p public/evolution
gcloud compute scp "${VM_NAME}:~/flowercraft/public/evolution/beauty-archive.json" public/evolution/beauty-archive.json --zone="${ZONE}"
echo "==> Done! Updated public/evolution/beauty-archive.json"
