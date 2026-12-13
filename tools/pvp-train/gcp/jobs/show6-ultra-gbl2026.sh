#!/bin/bash
# Show 6 training data for Ultra League (~10M GBL 2026 PUCT games, --no-tables).
# Short ~40 min Spot run to minimize preemption risk.
set -euo pipefail

COMMON=(--data "$DATA" --mcts 64 --wide --buffs random --nn "$F/pvpValueV2Weights.ts" --policy "$F/pvpPolicyWeights.ts")
echo "=== show6-gen ultra (${BUDGET_MIN} min) at $(date +%T) ==="
"$B" show6-gen "${COMMON[@]}" --league ultra --pairs 100000 --per-pair 128 --minutes "$BUDGET_MIN" --no-tables --seed 202612 \
  --out "$OUT/ultra" | tee "$OUT/ultra.log"
