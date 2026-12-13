#!/bin/bash
# Example job: self-play data for the value and policy nets (value-gen, as in generations 1 to 4).
# Runs on the VM, which provides:
#   $B           the pvp-rust binary (built on the VM)
#   $DATA        the fighter data (pnpm rust:prep)
#   $F           the files passed with --file, by their names
#   $OUT         where to write: everything there comes home
#   $BUDGET_MIN  the minutes the job may use (the VM is deleted soon after)
# Half the budget of perfect-information games, half of GBL-style games (hidden information).
# Files: pvpNnWeights.ts (value net, required); pvpPolicyWeights.ts or policyNet_v2.json (policy, optional);
# screened_trios.tsv (realistic Great League trios, optional).
set -euo pipefail
HALF=$((BUDGET_MIN / 2))
C=(--data "$DATA" --nn "$F/pvpNnWeights.ts" --mcts 4096 --sample 0.35 --games 10000000)
if [ -f "$F/pvpPolicyWeights.ts" ]; then C+=(--policy "$F/pvpPolicyWeights.ts")
elif [ -f "$F/policyNet_v2.json" ]; then C+=(--policy "$F/policyNet_v2.json"); fi
[ -f "$F/screened_trios.tsv" ] && C+=(--trios "great=$F/screened_trios.tsv" --trio-share 0.5)
"$B" value-gen "${C[@]}" --minutes "$HALF" --seed 1001 --out "$OUT/oracle" > "$OUT/oracle.log" 2>&1
"$B" value-gen "${C[@]}" --minutes "$HALF" --seed 1002 --hidden 8 --out "$OUT/gbl" > "$OUT/gbl.log" 2>&1
