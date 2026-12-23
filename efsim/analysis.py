"""Metrics from a run result (dict loaded from out/<name>.json). Pure Python
(also used by plots.py under /usr/bin/python3)."""
from __future__ import annotations

import math

LEVELS = [(15, "Quiet"), (60, "Normal"), (150, "Busy")]
TOP = "Packed"
ORDER = {"Quiet": 0, "Normal": 1, "Busy": 2, "Packed": 3}
K_MIN = 5
TZ = -4 * 3600


def level(n: float, levels=LEVELS) -> str:
    for b, name in levels:
        if n < b:
            return name
    return TOP


def stage_names(res: dict) -> list[str]:
    return list(res["series"][0]["truth"].keys())


def _pearson(a: list[float], b: list[float]) -> float:
    n = len(a)
    if n < 3:
        return float("nan")
    ma, mb = sum(a) / n, sum(b) / n
    va = sum((x - ma) ** 2 for x in a)
    vb = sum((y - mb) ** 2 for y in b)
    if va == 0 or vb == 0:
        return float("nan")
    return sum((x - ma) * (y - mb) for x, y in zip(a, b)) / math.sqrt(va * vb)


def best_lag(rows: list[dict], stage: str, key: str, truth: str = "all", max_lag: int = 12) -> tuple[int, float]:
    """Lag (in 5-min ticks) that maximises corr(truth[t], est[t+lag]) over
    contiguous 5-min segments."""
    segs, cur = [], [rows[0]]
    for r in rows[1:]:
        if r["t"] - cur[-1]["t"] == 300:
            cur.append(r)
        else:
            segs.append(cur)
            cur = [r]
    segs.append(cur)
    best = (0, -2.0)
    for lag in range(0, max_lag + 1):
        a, b = [], []
        for s in segs:
            for i in range(len(s) - lag):
                a.append(s[i]["truth"][stage][truth])
                b.append(s[i + lag][key][stage])
        c = _pearson(a, b)
        if not math.isnan(c) and c > best[1]:
            best = (lag, c)
    return best[0] * 5, best[1]


def crossing_lags(rows: list[dict], stage: str, key: str, thr: int, truth: str = "all") -> list[float]:
    """Minutes from truth first reaching thr to the estimate first reaching thr,
    once per night (rows split where truth falls back under thr/2)."""
    out = []
    armed = True
    t_true = None
    for r in rows:
        T = r["truth"][stage][truth]
        E = r[key][stage]
        if armed and t_true is None and T >= thr:
            t_true = r["t"]
        if t_true is not None and E >= thr:
            out.append((r["t"] - t_true) / 60)
            t_true = None
            armed = False
        if not armed and T < thr / 2:
            armed = True
            t_true = None
    return out


def calibrate(res: dict, key: str, t_until: float, truth: str = "all") -> float:
    """est/truth ratio over ticks before t_until where truth >= 15 (all stages pooled)."""
    e = t = 0
    for r in res["series"]:
        if key in r and r["t"] < t_until:
            for st, v in r["truth"].items():
                if v[truth] >= 15:
                    e += r[key][st]
                    t += v[truth]
    return e / t if t else 1.0


def accuracy(res: dict, key: str = "present", truth: str = "all", eval_hours=(12, 27),
             scale: float = 1.0, t_from: float = 0.0) -> dict:
    """Per stage and overall, over ticks during festival hours (12:00-03:00 local).
    scale: divide the estimate by this before levelling (calibrated thresholds)."""
    rows = [dict(r, **{key: {k: v / scale for k, v in r[key].items()}}) if scale != 1.0 else r
            for r in res["series"] if key in r and r["t"] >= t_from]
    def in_hours(t):
        h = ((t + TZ) % 86400) / 3600
        return h >= eval_hours[0] or h < eval_hours[1] - 24
    ev = [r for r in rows if in_hours(r["t"])]
    out = {}
    tot = {"n": 0, "exact": 0, "within1": 0, "pub_exact": 0, "abs": 0.0, "T": 0.0, "E": 0.0,
           "suppressed": 0, "suppressed_T_ge_k": 0}
    for st in stage_names(res):
        n = ex = w1 = pex = sup = supk = 0
        se = sT = sE = 0.0
        for r in ev:
            T = r["truth"][st][truth]
            E = r[key][st]
            lt, le = level(T), level(E)
            n += 1
            ex += lt == le
            w1 += abs(ORDER[lt] - ORDER[le]) <= 1
            if "public" in r:
                pex += r["public"][st] == lt
                if r["raw_level"][st] is None:
                    sup += 1
                    supk += T >= K_MIN
            se += abs(E - T)
            sT += T
            sE += E
        lag, corr = best_lag(rows, st, key, truth)
        busy_ticks = [r for r in ev if r["truth"][st][truth] >= 15]
        ratio = (sum(r[key][st] for r in busy_ticks) / max(1, sum(r["truth"][st][truth] for r in busy_ticks)))
        out[st] = {"ticks": n, "level_exact_pct": round(100 * ex / n, 1), "level_within1_pct": round(100 * w1 / n, 1),
                   "public_exact_pct": round(100 * pex / n, 1), "mae": round(se / n, 1),
                   "mean_truth": round(sT / n, 1), "mean_est": round(sE / n, 1),
                   "ratio_when_truth_ge15": round(ratio, 2),
                   "best_lag_min": lag, "corr_at_lag": round(corr, 3),
                   "suppressed_ticks": sup, "suppressed_with_truth_ge_k": supk,
                   "packed_cross_lag_min": crossing_lags(rows, st, key, 150, truth),
                   "busy_cross_lag_min": crossing_lags(rows, st, key, 60, truth)}
        tot["n"] += n; tot["exact"] += ex; tot["within1"] += w1; tot["pub_exact"] += pex
        tot["abs"] += se; tot["T"] += sT; tot["E"] += sE
        tot["suppressed"] += sup; tot["suppressed_T_ge_k"] += supk
    out["_all"] = {"level_exact_pct": round(100 * tot["exact"] / tot["n"], 1),
                   "level_within1_pct": round(100 * tot["within1"] / tot["n"], 1),
                   "public_exact_pct": round(100 * tot["pub_exact"] / tot["n"], 1),
                   "mae": round(tot["abs"] / tot["n"], 1),
                   "est_over_truth": round(tot["E"] / max(1, tot["T"]), 2),
                   "suppressed_ticks": tot["suppressed"], "suppressed_with_truth_ge_k": tot["suppressed_T_ge_k"],
                   "stage_ticks": tot["n"]}
    return out


AREA_GROUPS = {
    "stages": lambda n: n.startswith("S"),
    "inner camps (0.95 km)": lambda n: n.startswith("Camp") and int(n[5:7]) < 11,
    "outer camps (1.45-1.9 km)": lambda n: n.startswith("Camp") and int(n[5:7]) >= 11,
}


def airtime_summary(res: dict) -> dict:
    util = res["util"]
    names = list(next(iter(util.values())).keys())
    out = {}
    for nm in names:
        vals = [(int(b), u[nm]) for b, u in util.items()]
        pk = max(vals, key=lambda v: v[1])
        out[nm] = {"peak": round(100 * pk[1], 1), "peak_at": pk[0],
                   "mean": round(100 * sum(v for _, v in vals) / len(vals), 1),
                   "bins_over_25": sum(1 for _, v in vals if v > 0.25),
                   "bins_over_40": sum(1 for _, v in vals if v > 0.40)}
    out["_site_max"] = max(v["peak"] for k, v in out.items() if not k.startswith("_"))
    out["_bins"] = len(util)
    return out


def airtime_split(res: dict) -> dict:
    """Airtime seconds over the run: origin vs relay, by packet kind."""
    by = res["airtime_by_kind_s"]
    orig = {k: v for k, v in by.items() if "~relay" not in k}
    rel = {k.split("~")[0]: v for k, v in by.items() if "~relay" in k}
    return {"origin": orig, "relay": rel, "origin_total": sum(orig.values()), "relay_total": sum(rel.values())}


def bot_busy(res: dict, key: str = "public", truth: str = "all", eval_hours=(12, 27), t_from: float = 0.0) -> dict:
    """Bot reply vs truth per stage over festival hours. key 'public' = the level the EF bot replies
    (busy_json: noise + k applied). busy_recall: of ticks truly Busy/Packed, % the reply says Busy+.
    false_busy: of ticks truly Quiet/Normal, % the reply says Busy+."""
    def in_hours(t):
        h = ((t + TZ) % 86400) / 3600
        return h >= eval_hours[0] or h < eval_hours[1] - 24
    rows = [r for r in res["series"] if key in r and r["t"] >= t_from and in_hours(r["t"])]
    out, tot = {}, Counter_()
    for st in stage_names(res):
        c = Counter_()
        for r in rows:
            lt = level(r["truth"][st][truth])
            le = r[key][st] if key in ("public", "raw_level") else level(r[key][st])
            le = le or "Quiet"
            c["n"] += 1
            c["exact"] += lt == le
            hi_t, hi_e = ORDER[lt] >= 2, ORDER[le] >= 2
            c["busy_true"] += hi_t
            c["busy_hit"] += hi_t and hi_e
            c["low_true"] += not hi_t
            c["false_busy"] += (not hi_t) and hi_e
        tot.update(c)
        out[st] = _bb(c)
    out["_all"] = _bb(tot)
    return out


def _bb(c) -> dict:
    pct = lambda a, b: round(100 * a / b, 1) if b else None
    return {"ticks": c["n"], "exact_pct": pct(c["exact"], c["n"]), "busy_true_ticks": c["busy_true"],
            "busy_recall_pct": pct(c["busy_hit"], c["busy_true"]),
            "false_busy_pct": pct(c["false_busy"], c["low_true"])}


def Counter_():
    from collections import Counter
    return Counter()
