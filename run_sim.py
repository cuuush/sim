#!/usr/bin/env python3
"""Run one simulation scenario and write out/<name>.json.

    ./sim.sh run_sim.py --fw efcell --bits 18 --name efcell18 [--no-pipeline] [--variants]
"""
import argparse
import json
import sys
from pathlib import Path

from efsim.crowd import Params
from efsim.sim import RunCfg, run


def tri(v):
    return None if v == "auto" else v == "on"


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--fw", default="efcell", choices=["stock", "ef15", "efcell"])
    ap.add_argument("--bits", type=int, default=18)
    ap.add_argument("--name", required=True)
    ap.add_argument("--no-pipeline", action="store_true")
    ap.add_argument("--variants", action="store_true")
    ap.add_argument("--tm", choices=["auto", "on", "off"], default="auto")
    ap.add_argument("--event", choices=["auto", "on", "off"], default="auto")
    ap.add_argument("--floor", choices=["auto", "on", "off"], default="auto")
    ap.add_argument("--no-scale", action="store_true")
    ap.add_argument("--no-gate", action="store_true")
    ap.add_argument("--r-node", type=float, default=500.0)
    ap.add_argument("--rho", type=float, default=1.0)
    ap.add_argument("--nodes", type=int, default=1200)
    ap.add_argument("--days", type=float, default=4.0)
    ap.add_argument("--start-h", type=float, default=0.0)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--sec-timer", type=float, default=None,
                    help="proposed: squad forest-chat copy also on its own timer (s), independent of the primary")
    ap.add_argument("--hop-limit", type=int, default=None, help="hop limit (default 3)")
    ap.add_argument("--smart-min-s", type=float, default=None, help="smart position minimum interval (default 30)")
    ap.add_argument("--smart-min-m", type=float, default=None, help="smart position minimum distance (default 100)")
    ap.add_argument("--sec-own", action="store_true",
                    help="EF firmware 12-22: forest-chat copy also on the position module's own tick (cell change / keepalive)")
    ap.add_argument("--sec-keepalive", type=float, default=None, help="secondary keepalive (s), default 7200")
    ap.add_argument("--small-stages", action="store_true", help="add two FAKE small stages (Honeycomb / Grand Artique size)")
    ap.add_argument("--xstage", action="store_true", help="record where each counted node really stood")
    a = ap.parse_args(argv)
    from efsim import firmware as _fw
    if a.sec_timer is not None:
        _fw.SEC_TIMER_S = a.sec_timer
    if a.sec_own:
        _fw.SEC_OWN = True
    if a.sec_keepalive is not None:
        _fw.SEC_KEEPALIVE_S = a.sec_keepalive
    if a.small_stages:
        from efsim import geo as _geo
        _geo.add_small_stages()
    if a.hop_limit is not None:
        _fw.HOP_LIMIT = a.hop_limit
    if a.smart_min_s is not None:
        _fw.SMART_MIN_S = a.smart_min_s
    if a.smart_min_m is not None:
        _fw.SMART_MIN_M = a.smart_min_m
    rc = RunCfg(fw=a.fw, bits=a.bits, pipeline=not a.no_pipeline, variants=a.variants, tm=tri(a.tm), event_mode=tri(a.event),
                stationary_floor=tri(a.floor), scale=not a.no_scale, gate=not a.no_gate,
                r_node=a.r_node, rho=a.rho, days=a.days, start_offset_h=a.start_h, seed=a.seed,
                crowd=Params(n_nodes=a.nodes), name=a.name, xstage=a.xstage)
    res = run(rc, log=lambda m: print(m, file=sys.stderr, flush=True))
    res = {k: v for k, v in res.items() if not k.startswith("_")}
    Path("out").mkdir(exist_ok=True)
    Path(f"out/{a.name}.json").write_text(json.dumps(res, default=str))
    print(json.dumps({k: res[k] for k in ("packets_by_kind", "env_stats", "fw_skipped", "ingest_stats", "wall_s")}, indent=1))


if __name__ == "__main__":
    main()
