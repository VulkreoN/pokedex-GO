#!/bin/bash
# Self-play data generation under live GBL 2026 rules (0-turn post-charged switch,
# real-time 270 s clock, probabilistic buffs) for value & policy retraining.
# Runs on the GCP Spot VM via tools/pvp-train/gcp/run-on-gcp.sh.
#
# Half the budget generates perfect-information oracle games (policy + value targets);
# half generates GBL hidden-information games (--hidden 8, outcome value targets).
# Required --file inputs: pvpNnWeights.ts, pvpPolicyWeights.ts, screened_trios.tsv (optional).
set -euo pipefail

HALF=$((BUDGET_MIN / 2))
C=(
  --data "$DATA"
  --leagues great,ultra,master
  --buffs random
  --nn "$F/pvpNnWeights.ts"
  --mcts 4096
  --sample 0.35
  --games 10000000
)
if [ -f "$F/pvpPolicyWeights.ts" ]; then
  C+=(--policy "$F/pvpPolicyWeights.ts")
elif [ -f "$F/policyNet_v2.json" ]; then
  C+=(--policy "$F/policyNet_v2.json")
fi
if [ -f "$F/screened_trios.tsv" ]; then
  C+=(--trios "great=$F/screened_trios.tsv" --trio-share 0.5)
fi

"$B" value-gen "${C[@]}" --minutes "$HALF" --seed 20261 --out "$OUT/oracle" > "$OUT/oracle.log" 2>&1
"$B" value-gen "${C[@]}" --minutes "$HALF" --seed 20262 --hidden 8 --out "$OUT/gbl" > "$OUT/gbl.log" 2>&1
