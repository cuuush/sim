#!/usr/bin/env python3
"""Abuse runs: clean vs spoof+flood over the same Friday-evening window.
Writes out/abuse.json.   ./sim.sh run_abuse.py"""
import json
import sys
from collections import Counter
from pathlib import Path

from efsim.abuse import SPOOF_ID, run_case


def alert_hours(alerts):
    out = Counter()
    for a in alerts:
        hour = a.split(" in hour ")[1].split()[0].rstrip(":") if " in hour " in a else "?"
        cond = "drop_ratio" if a.startswith("ALERT drop ratio") else "rate_limited" if "rate_limited=" in a else a
        out[(hour, cond)] += 1
    return out


def main():
    log = lambda m: print(m, file=sys.stderr, flush=True)
    clean = run_case(False, False, log)
    atk = run_case(True, True, log)
    s_clean, s_atk = clean["res"]["series"], atk["res"]["series"]
    stages = clean["stages"]
    rf_diff = {st: sum(1 for a, b in zip(s_clean, s_atk) if a["rf"][st] != b["rf"][st]) for st in stages}
    rf_delta = {st: sum(b["rf"][st] - a["rf"][st] for a, b in zip(s_clean, s_atk)) / max(1, len(s_atk)) for st in stages}
    pres_delta = {st: sum(b["present"][st] - a["present"][st] for a, b in zip(s_clean, s_atk)) / max(1, len(s_atk)) for st in stages}
    lvl_changed = {st: sum(1 for a, b in zip(s_clean, s_atk) if a["public"][st] != b["public"][st]) for st in stages}
    ah_c, ah_a = alert_hours(clean["alerts"]), alert_hours(atk["alerts"])
    out = {
        "spoof_id": SPOOF_ID,
        "attack_counts": atk["attack_counts"],
        "trusted_rf_identical": clean["trusted_rf"] == atk["trusted_rf"],
        "trusted_rf_rows": len(clean["trusted_rf"]),
        "trusted_hops_identical": clean["trusted_hops"] == atk["trusted_hops"],
        "spoof_rf_rows_attacked": atk["spoof_rf_rows"],
        "rf_counts_ticks_changed": rf_diff,
        "rf_counts_mean_delta": rf_delta,
        "present_mean_delta": pres_delta,
        "public_level_ticks_changed": lvl_changed,
        "ticks": len(s_atk),
        "alerts_clean": clean["alerts"],
        "alerts_attacked": atk["alerts"],
        "alerts_per_hour_condition_max": max(ah_a.values()) if ah_a else 0,
        "alerts_attacked_by_hour": {f"{h} {c}": n for (h, c), n in sorted(ah_a.items())},
        "hourly_envelopes_clean": clean["hourly"],
        "hourly_envelopes_attacked": atk["hourly"],
        "ingest_stats_clean": clean["res"]["ingest_stats"],
        "ingest_stats_attacked": atk["res"]["ingest_stats"],
        "series_clean": [{"t": r["t"], "rf": r["rf"], "present": r["present"], "public": r["public"],
                          "truth": r["truth"]} for r in s_clean],
        "series_attacked": [{"t": r["t"], "rf": r["rf"], "present": r["present"], "public": r["public"]} for r in s_atk],
    }
    Path("out/abuse.json").write_text(json.dumps(out, default=str))
    print(json.dumps({k: v for k, v in out.items() if not k.startswith(("series", "hourly"))}, indent=1, default=str))


if __name__ == "__main__":
    main()
