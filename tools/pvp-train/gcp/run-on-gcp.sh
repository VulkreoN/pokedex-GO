#!/bin/bash
# Run one PvP job (self-play data, meta, benchmark…) on a Google Cloud Spot VM, bring its results home, delete the VM.
#
#   tools/pvp-train/gcp/run-on-gcp.sh --job tools/pvp-train/gcp/jobs/selfplay.sh --hours 2 \
#       --out tools/pvp-train/data/gen5 --file packages/shared/src/data/pvpNnWeights.ts [--file …] \
#       [--machine c4a-highcpu-72] [--data <rust:prep dir>] [--yes]
#
# Without --yes it only prints the machine, its price and the maximum cost, then stops: show that to Hakim and run
# again with --yes once he agrees. --hours is the VM's hard lifetime (Google deletes it then, whatever happens here).
# See README.md next to this script.
set -eo pipefail

ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
HERE=$(cd "$(dirname "$0")" && pwd)
PROJECT=mydexpogo
ZONES="europe-west4-a europe-west4-b europe-west4-c"
# Spot C4A in europe-west4 (Cloud Billing catalog, 2026-12-10): 0.0043 €/core-hour + 0.00049 €/GiB-hour, 2 GiB a core.
EUR_PER_CORE_HOUR=0.00528
MACHINE=c4a-highcpu-72
T=${TMPDIR:-/tmp}
DATA_DIR=${T%/}/mydexpogo-pvp-rust
JOB="" HOURS="" OUT="" YES=0
FILES=()
while [ $# -gt 0 ]; do
  case "$1" in
    --job) JOB=$2; shift 2 ;;
    --hours) HOURS=$2; shift 2 ;;
    --out) OUT=$2; shift 2 ;;
    --file) FILES+=("$2"); shift 2 ;;
    --machine) MACHINE=$2; shift 2 ;;
    --data) DATA_DIR=$2; shift 2 ;;
    --yes) YES=1; shift ;;
    *) echo "unknown option: $1"; exit 2 ;;
  esac
done
if [ -z "$JOB" ] || [ -z "$HOURS" ] || [ -z "$OUT" ]; then sed -n '2,10p' "$0"; exit 2; fi
[ -f "$JOB" ] || { echo "no job script at $JOB"; exit 2; }
for f in "${FILES[@]}"; do [ -f "$f" ] || { echo "no file at $f"; exit 2; }; done
[ -f "$DATA_DIR/league-1500.tsv" ] || { echo "no fighter data in $DATA_DIR: run 'pnpm rust:prep' first (or pass --data)"; exit 2; }
case "$MACHINE" in
  c4a-highcpu-4 | c4a-highcpu-8 | c4a-highcpu-16 | c4a-highcpu-32 | c4a-highcpu-48 | c4a-highcpu-64 | c4a-highcpu-72) ;;
  *) echo "machine must be c4a-highcpu-{4,8,16,32,48,64,72} (the project's quota is 96 cores in all)"; exit 2 ;;
esac
CORES=${MACHINE##*-}
MAXMIN=$(awk -v h="$HOURS" 'BEGIN { printf "%d", h * 60 }')
if [ "$MAXMIN" -lt 45 ] || [ "$MAXMIN" -gt 720 ]; then echo "--hours must be between 0.75 and 12"; exit 2; fi
RATE=$(awk -v c="$CORES" -v p="$EUR_PER_CORE_HOUR" 'BEGIN { printf "%.2f", c * p }')
MAXCOST=$(awk -v c="$CORES" -v p="$EUR_PER_CORE_HOUR" -v m="$MAXMIN" 'BEGIN { printf "%.2f", c * p * m / 60 }')
MACS=$(awk -v c="$CORES" 'BEGIN { printf "%.1f", c / 10.5 }')
# Setup (packages, Rust, build) takes about 3 minutes, packing and download up to about 10: the job gets the rest.
BUDGET_MIN=$((MAXMIN - 20))

echo "Plan: $MACHINE Spot in europe-west4 ($CORES cores ≈ $MACS Mac), $RATE €/h."
echo "      The VM is deleted after at most ${MAXMIN} min, so it costs at most $MAXCOST € (plus ≈ 0.10 € per GB downloaded)."
echo "      Job: $JOB, ${BUDGET_MIN} min of work. Results: $OUT."
if [ "$YES" != 1 ]; then
  echo "Nothing launched. Once Hakim agrees with this cost, run the same command with --yes."
  exit 0
fi

running=$(gcloud compute instances list --project "$PROJECT" --format='value(name)')
if [ -n "$running" ]; then
  echo "VMs already exist in the project ($running): one job at a time (quota, cost). Nothing launched."
  exit 1
fi

STAGE=$(mktemp -d)
VM=pvp-$(date +%m%d-%H%M%S)
ZONE=""
G=(--project "$PROJECT")
SSH=(--strict-host-key-checking=no --quiet)
cleanup() {
  if [ -n "$ZONE" ]; then
    gcloud compute instances delete "$VM" --zone "$ZONE" "${G[@]}" --quiet >/dev/null 2>&1 || true
    echo "deleted $VM at $(date +%T)"
  fi
  echo "instances left: [$(gcloud compute instances list "${G[@]}" --format='value(name)' | tr '\n' ' ')]"
  echo "disks left: [$(gcloud compute disks list "${G[@]}" --format='value(name)' | tr '\n' ' ')]"
  rm -rf "$STAGE"
}
trap cleanup EXIT
trap 'echo "interrupted: deleting the VM"; exit 130' INT TERM

# The bundle: the Rust sources (no build output), the fighter data, the job, the --file files (by their names).
B=$STAGE/bundle
mkdir -p "$B/pvp-rust" "$B/data" "$B/files"
cp "$ROOT/tools/pvp-rust/Cargo.toml" "$ROOT/tools/pvp-rust/Cargo.lock" "$B/pvp-rust/"
cp -R "$ROOT/tools/pvp-rust/src" "$B/pvp-rust/"
cp "$DATA_DIR"/*.tsv "$B/data/"
cp "$JOB" "$B/job.sh"
cp "$HERE/remote.sh" "$B/remote.sh"
for f in "${FILES[@]}"; do cp "$f" "$B/files/"; done
echo "$BUDGET_MIN" > "$B/budget_min"
tar -C "$STAGE" -czf "$STAGE/bundle.tgz" bundle
echo "bundle: $(du -h "$STAGE/bundle.tgz" | cut -f1)"

last_err=""
for z in $ZONES; do
  if last_err=$(gcloud compute instances create "$VM" "${G[@]}" --zone "$z" --machine-type "$MACHINE" \
      --provisioning-model=SPOT --instance-termination-action=DELETE --max-run-duration="${MAXMIN}m" \
      --image-family=debian-12-arm64 --image-project=debian-cloud --boot-disk-type=hyperdisk-balanced \
      --boot-disk-size=20GB --boot-disk-auto-delete --no-service-account --no-scopes --labels=purpose=pvp 2>&1); then
    ZONE=$z
    break
  fi
done
if [ -z "$ZONE" ]; then
  echo "could not create the VM in $ZONES. Last error:"
  echo "$last_err" | tail -5
  exit 1
fi
START=$(date +%s)
echo "created $VM in $ZONE at $(date +%T)"
# Keep the Mac awake while the job runs (the VM would run on anyway, but nothing would fetch its results).
command -v caffeinate >/dev/null && { caffeinate -i -w $$ & }

for i in $(seq 1 12); do
  gcloud compute scp "$STAGE/bundle.tgz" "$VM:~/" --zone "$ZONE" "${G[@]}" "${SSH[@]}" >/dev/null 2>&1 && break
  [ "$i" = 12 ] && { echo "could not upload the bundle (ssh never came up)"; exit 1; }
  sleep 10
done
gcloud compute ssh "$VM" --zone "$ZONE" "${G[@]}" "${SSH[@]}" \
  --command 'tar xzf bundle.tgz || exit 1; setsid bash bundle/remote.sh </dev/null >run.log 2>&1 & echo started' 2>&1 \
  | grep -v "Using private SSH key"

# Follow the job: print the last log line when it changes, stop when ~/done exists or the VM is gone.
prev="" fails=0 rc=""
while :; do
  sleep 60
  if st=$(gcloud compute ssh "$VM" --zone "$ZONE" "${G[@]}" "${SSH[@]}" \
      --command 'cat ~/done 2>/dev/null || echo running; tail -n 1 ~/run.log 2>/dev/null' 2>/dev/null); then
    fails=0
    first=$(echo "$st" | head -1)
    line=$(echo "$st" | sed -n 2p)
    if [ "$line" != "$prev" ]; then echo "[$(( ($(date +%s) - START) / 60 )) min] $line"; prev=$line; fi
    if [ "$first" != running ]; then rc=$first; break; fi
  else
    fails=$((fails + 1))
    if ! gcloud compute instances describe "$VM" --zone "$ZONE" "${G[@]}" >/dev/null 2>&1; then
      echo "the VM is gone (Spot preemption or its lifetime ran out): its results are lost."
      ZONE=""
      exit 1
    fi
    [ "$fails" -ge 10 ] && { echo "no ssh for 10 minutes: giving up"; exit 1; }
  fi
done
echo "job finished with exit code $rc at $(date +%T)"
[ "$rc" = 0 ] || gcloud compute ssh "$VM" --zone "$ZONE" "${G[@]}" "${SSH[@]}" --command 'tail -n 30 ~/run.log' 2>/dev/null || true

mkdir -p "$OUT"
if gcloud compute scp "$VM:~/out.tgz" "$OUT/" --zone "$ZONE" "${G[@]}" "${SSH[@]}" >/dev/null 2>&1; then
  tar -C "$OUT" -xzf "$OUT/out.tgz" && rm "$OUT/out.tgz"
  gcloud compute scp "$VM:~/run.log" "$OUT/remote-run.log" --zone "$ZONE" "${G[@]}" "${SSH[@]}" >/dev/null 2>&1 || true
  # Positions travel as float16 (half the download); the training scripts read float32.
  PY=$ROOT/tools/pvp-train/.venv/bin/python
  [ -x "$PY" ] || PY=python3
  find "$OUT" -name positions.f16 | while read -r p; do
    "$PY" -c "import numpy as np, sys; np.fromfile(sys.argv[1], dtype=np.float16).astype(np.float32).tofile(sys.argv[2])" \
      "$p" "${p%.f16}.f32" && rm "$p"
  done
  echo "results in $OUT"
else
  echo "could not download the results"
fi
