#!/bin/bash
# Runs on the VM, started by run-on-gcp.sh: toolchain, build, the job, then packs ~/out into ~/out.tgz.
# ~/done gets the exit code at the end, whatever happens (run-on-gcp.sh waits for it).
set -eo pipefail
trap 'rc=$?; mkdir -p ~/out; tar -C ~/out -czf ~/out.tgz . 2>/dev/null; echo $rc > ~/done' EXIT
cd ~
echo "setup $(date +%T), $(nproc) cores"
sudo apt-get update -qq >/dev/null
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq build-essential curl python3-numpy >/dev/null
curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal >/dev/null 2>&1
. ~/.cargo/env
(cd ~/bundle/pvp-rust && cargo build --release 2>&1 | tail -1)
export B=~/bundle/pvp-rust/target/release/mydexpogo-pvp-rust DATA=~/bundle/data F=~/bundle/files OUT=~/out
BUDGET_MIN=$(cat ~/bundle/budget_min)
export BUDGET_MIN
mkdir -p "$OUT"
echo "job started $(date +%T), budget $BUDGET_MIN min"
bash ~/bundle/job.sh
echo "job done $(date +%T), packing"
# float32 positions -> float16 for the download (run-on-gcp.sh converts them back).
python3 - <<'EOF'
import pathlib
import numpy as np
for p in pathlib.Path.home().joinpath("out").rglob("positions.f32"):
    np.fromfile(p, dtype=np.float32).astype(np.float16).tofile(p.with_suffix(".f16"))
    p.unlink()
EOF
