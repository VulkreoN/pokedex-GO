#!/bin/bash
# 3v3 AI Meta for the 3 open GBL 2026 leagues (Great, Ultra, Master) + depth-bias audit.
# Short ~40 min Spot run to minimize preemption risk.
# Required --file inputs: pvpValueV2Weights.ts, pvpPolicyWeights.ts
set -euo pipefail

T0=$(date +%s)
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

run_league great  1200000 20261
run_league ultra  1000000 20262
run_league master  500000 20263

ELAPSED_MIN=$(( ($(date +%s) - T0) / 60 ))
REM_MIN=$(( BUDGET_MIN - ELAPSED_MIN ))
echo "=== Open leagues done in ${ELAPSED_MIN} min (${REM_MIN} min left) ==="

if [ "$REM_MIN" -ge 10 ]; then
  echo "=== bias-audit great (MCTS256 vs MCTS2048, top 20, 500 games) at $(date +%T) ==="
  "$B" bias-audit --data "$DATA" --league great --top 20 --games 500 \
    --low 256 --high 2048 --wide --buffs random \
    --nn "$F/pvpValueV2Weights.ts" --policy "$F/pvpPolicyWeights.ts" \
    | tee "$OUT/bias_audit_great.log"
fi
