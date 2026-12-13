#!/bin/bash
# Show 6 training data for Great League (~9M GBL 2026 PUCT games, --no-tables) + 20-pair reference study.
# Short ~40 min Spot run to minimize preemption risk.
set -euo pipefail

GEN_MIN=$(( BUDGET_MIN - 8 ))
if [ "$GEN_MIN" -lt 10 ]; then GEN_MIN=10; fi
COMMON=(--data "$DATA" --mcts 64 --wide --buffs random --nn "$F/pvpValueV2Weights.ts" --policy "$F/pvpPolicyWeights.ts")

echo "=== show6-gen great (${GEN_MIN} min) at $(date +%T) ==="
"$B" show6-gen "${COMMON[@]}" --league great --pairs 100000 --per-pair 128 --minutes "$GEN_MIN" --no-tables --seed 202611 \
  --out "$OUT/great" | tee "$OUT/great.log"

echo "=== show6-study great (20 pairs, 8 games/cell) at $(date +%T) ==="
mkdir -p "$OUT/study"
"$B" show6-study "${COMMON[@]}" --league great --pairs 20 --games 8 --seed 20267 \
  --cache "$OUT/study/great_ref.txt" | tee "$OUT/study/great_study.log"
