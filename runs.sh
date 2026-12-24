#!/bin/sh
# All simulation runs used by REPORT.md, one at a time (shared Mac: each waits for load < 12).
set -u
cd "$(dirname "$0")"
r() { name=$1; shift; [ -f "out/$name.json" ] && [ "${FORCE:-0}" != 1 ] && { echo "skip $name"; return; }
      echo "=== $name $(date +%H:%M)"; ./sim.sh run_sim.py --name "$name" "$@" > "out/$name.log" 2>&1 || echo "FAILED $name"; }
r efcell18 --fw efcell --bits 18 --variants
r efcell17 --fw efcell --bits 17 --variants
r stock18  --fw stock  --bits 18 --variants
r ef15_18  --fw ef15   --bits 18 --variants
# airtime-only sensitivities (no ingest), Saturday 12:00 -> Sunday 12:00 (peak night)
SAT="--start-h 48 --days 1 --cold-start"  # retain REPORT.md's historical Saturday reset
r air_efcell18_nogate --fw efcell --bits 18 --no-pipeline --no-gate $SAT
r air_stock18_nogate  --fw stock  --bits 18 --no-pipeline --no-gate $SAT
r air_ef15_18_nogate  --fw ef15   --bits 18 --no-pipeline --no-gate $SAT
r air_efcell18_noevent --fw efcell --bits 18 --no-pipeline --event off $SAT
r air_efcell18_noscale_nogate --fw efcell --bits 18 --no-pipeline --no-scale --no-gate $SAT
r air_efcell18_r800  --fw efcell --bits 18 --no-pipeline --r-node 800 $SAT
r air_efcell18_r300  --fw efcell --bits 18 --no-pipeline --r-node 300 $SAT
r air_efcell18_rho2  --fw efcell --bits 18 --no-pipeline --rho 2 $SAT
echo "=== abuse $(date +%H:%M)"; [ -f out/abuse.json ] || ./sim.sh run_abuse.py > out/abuse.log 2>&1 || echo "FAILED abuse"
echo "=== done $(date +%H:%M)"
# squad smart-position sensitivity (Saturday)
r air_efcell18_smart300 --fw efcell --bits 18 --no-pipeline --smart-min-s 300 --smart-min-m 200 $SAT
r air_efcell18_smart300_nogate --fw efcell --bits 18 --no-pipeline --no-gate --smart-min-s 300 --smart-min-m 200 $SAT
r air_efcell18_hop2 --fw efcell --bits 18 --no-pipeline --hop-limit 2 $SAT
r air_efcell18_hop2_smart300 --fw efcell --bits 18 --no-pipeline --hop-limit 2 --smart-min-s 300 --smart-min-m 200 $SAT
r air_efcell18 --fw efcell --bits 18 --no-pipeline $SAT
r air_efcell18_hop2_nogate --fw efcell --bits 18 --no-pipeline --no-gate --hop-limit 2 $SAT
r air_efcell18_hop2_smart300_nogate --fw efcell --bits 18 --no-pipeline --no-gate --hop-limit 2 --smart-min-s 300 --smart-min-m 200 $SAT
# proposed: forest-chat copy on its own 30-min timer (pipeline), and its airtime cost
r efcell18_sec30 --fw efcell --bits 18 --variants --sec-timer 1800
r air_efcell18_sec30_nogate --fw efcell --bits 18 --no-pipeline --no-gate --sec-timer 1800 $SAT
# Will 12-22 decisions: forest-chat 19 bits, EF firmware copies on their own tick (cell change at 19
# bits or 30-min keepalive, >= 15 min apart, polite-gated), squad smart position 300 s / 200 m,
# hop limit 3, 15-min presence window. Airtime: six-stage layout (comparable with the runs above).
EF27="--fw efcell --sec-own --sec-keepalive 1800 --smart-min-s 300 --smart-min-m 200 --hop-limit 3"
r air_ef27_19 $EF27 --bits 19 --no-pipeline $SAT
r air_ef27_19_nogate $EF27 --bits 19 --no-pipeline --no-gate $SAT
r air4d_ef27_19 $EF27 --bits 19 --no-pipeline
# Pipeline with two small stages (Honeycomb / Grand Artique size, ~130 m apart, no stage gateway)
r small_ef27_19 $EF27 --bits 19 --small-stages --xstage
r small_ef27_18 $EF27 --bits 18 --small-stages --xstage
