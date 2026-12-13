#!/bin/bash
# 3v3 AI Meta for the 3 GBL 2026 Mega Edition leagues (Great, Ultra, Master Mega).
# Short ~32 min Spot run to minimize preemption risk.
# Required --file inputs: pvpValueV2Weights.ts, pvpPolicyWeights.ts
set -euo pipefail

COMMON=(
  --data "$DATA"
  --mcts 256
  --alpha 1.0
  --wide
  --adaptive 4
  --cv
  --rank-by rating
  --buffs random
  --keep 150
  --nn "$F/pvpValueV2Weights.ts"
  --policy "$F/pvpPolicyWeights.ts"
)

run_league() {
  local league="$1" games="$2" seed="$3"
  echo "=== meta $league ($games games, seed $seed) at $(date +%T) ==="
  "$B" meta "${COMMON[@]}" --league "$league" --games "$games" --seed "$seed" \
    --out "$OUT/meta_${league}.json" | tee "$OUT/meta_${league}.log"
}

run_league great_mega  1000000 20264
run_league ultra_mega   800000 20265
run_league master_mega  500000 20266
echo "=== Mega Edition leagues done at $(date +%T) ==="
