#!/usr/bin/env python3
"""CGNAT / Starlink: many honest gateways behind one public IPv4 vs the broker's
per-IP nftables limits. Writes out/cgnat.json.   ./sim.sh run_cgnat.py"""
import json
import sys
from dataclasses import asdict
from pathlib import Path

from efsim.cgnat import Gw, Limits, measure_rates, simulate

CURRENT = Limits()
# Proposal: trusted per-camp logins on their own TLS port (8884), looser per-IP limits.
TRUSTED_8884 = Limits(max_conn=64, newconn_per_min=60, newconn_burst=128, bytes_per_s=512_000,
                      bytes_burst=2_048_000, pkts_per_s=2000, pkts_burst=4000, excess_per_min=600, excess_burst=2000)
# Proposal: public login on 8883, still strict but sized for one carrier CGNAT address of phones.
PUBLIC_8883 = Limits(max_conn=48, newconn_per_min=30, newconn_burst=60, bytes_per_s=256_000,
                     bytes_burst=1_024_000, pkts_per_s=1000, pkts_burst=2000, excess_per_min=120, excess_burst=400)


def gws(rates, n_camp, n_phone, flap_min=10.0):
    keys = sorted(rates)
    out = []
    for i in range(n_camp + n_phone):
        phone = i >= n_camp
        out.append(Gw(i, rates[keys[i % len(keys)]], phone, keepalive=60 if phone else 30,
                      flap_mean_s=flap_min * 60 if phone else 0, backoff=30 if phone else 15))
    return out


def summarise(r, n):
    return {"banned_at_s": r.banned_at, "ban_reason": r.ban_reason, "conncap_drops": r.conncap_drops,
            "throttle_drops": r.throttle_drops, "max_conns": r.max_conns,
            "delivered_pct": round(100 * r.envelopes_delivered / max(1, r.envelopes_offered), 1),
            "gateways_never_up": sum(1 for f in r.gw_up_frac if f == 0), "gateways": n,
            "median_up_frac": sorted(r.gw_up_frac)[len(r.gw_up_frac) // 2],
            "peak_pps": r.peak_pps, "peak_kBps": round(r.peak_bps / 1000, 1)}


def main():
    log = lambda m: print(m, file=sys.stderr, flush=True)
    cache = Path("out/cgnat_rates.json")
    if cache.exists():
        rates = json.loads(cache.read_text())
    else:
        rates = measure_rates(log=log)
        cache.write_text(json.dumps(rates))
    per_gw = {g: sum(v) / len(v) for g, v in rates.items()}
    peak10 = max(max(sum(v[i:i + 10]) / 10 for i in range(0, len(v) - 10, 10)) for v in rates.values())
    cases = {
        "A 30 camp gateways, one Starlink IP, steady": (30, 0, None, 10),
        "B 30 camp gateways, one Starlink IP, 2-min outage at 20 min": (30, 0, 1200, 10),
        "C 30 phone proxies, one carrier CGNAT IP, flap every ~10 min": (0, 30, None, 10),
        "D 30 phone proxies, flap every ~3 min (app backgrounding)": (0, 30, None, 3),
        "E 10 camp gateways + 20 phones, one IP, outage at 20 min": (10, 20, 1200, 10),
        "F 15 camp gateways, one Starlink IP, steady": (15, 0, None, 10),
        "G 18 phone proxies, flap every ~90 s (busy cell, app switching)": (0, 18, None, 1.5),
        "H 18 camp gateways, one Starlink IP, 30-s outage (stale conntrack)": (18, 0, None, 10),
        "I 18 camp gateways, 30-s outage every 10 min (Starlink obstruction)": (18, 0, "obstruct", 10),
    }
    out = {"rates": {"mean_env_per_s_per_gateway": round(sum(per_gw.values()) / len(per_gw), 2),
                     "max_mean_env_per_s": round(max(per_gw.values()), 2),
                     "peak_10s_env_per_s": round(peak10, 1), "gateways_measured": len(rates)},
           "limits": {"current": asdict(CURRENT), "trusted_8884": asdict(TRUSTED_8884), "public_8883": asdict(PUBLIC_8883)},
           "cases": {}}
    for name, (nc, nph, outage, flap) in cases.items():
        row = {}
        for lname, lim in (("current", CURRENT), ("trusted_8884", TRUSTED_8884), ("public_8883", PUBLIC_8883)):
            g = gws(rates, nc, nph, flap)
            if outage == "obstruct":
                r = simulate(g, lim, 3600, outage_at=[600 * k for k in range(1, 6)], outage_s=30)
            elif name.startswith("H"):
                r = simulate(g, lim, 3600, outage_at=1200, outage_s=30)
            else:
                r = simulate(g, lim, 3600, outage_at=outage)
            row[lname] = summarise(r, len(g))
        out["cases"][name] = row
    Path("out/cgnat.json").write_text(json.dumps(out, indent=1))
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
