#!/usr/bin/python3
"""Charts + out/summary.json from out/*.json. Runs under /usr/bin/python3
(matplotlib, no network):   /usr/bin/python3 plots.py"""
import json
import os
import sys
from datetime import datetime, timedelta, timezone

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.patches import Rectangle  # noqa: E402

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from efsim import analysis as A  # noqa: E402

OUT, CH = "out", "charts"
BLUE, ORANGE, AQUA = "#257de0", "#f47230", "#00b894"
INK, INK2, GRID = "#191919", "#666666", "#d9d9d9"
SC = {"stock18": ("stock 2.7-like", BLUE), "ef15_18": ("EF patch, 15 min", ORANGE),
      "efcell18": ("EF patch, cell change", AQUA)}
EDT = timezone(timedelta(hours=-4))
plt.rcParams.update({"font.size": 9, "axes.edgecolor": GRID, "axes.labelcolor": INK2, "xtick.color": INK2,
                     "ytick.color": INK2, "axes.titlecolor": INK, "axes.titlesize": 10, "axes.grid": True,
                     "grid.color": "#eeeeee", "legend.frameon": False, "figure.dpi": 130})


def load(name):
    p = f"{OUT}/{name}.json"
    return json.load(open(p)) if os.path.exists(p) else None


def lt(t):
    return datetime.fromtimestamp(float(t), EDT).replace(tzinfo=None)


def layout():
    from efsim import geo
    fig, ax = plt.subplots(figsize=(7, 7))
    ns, ew = geo.cell_size_m(18)
    x0, y0, x1, y1 = -2300, -2100, 1900, 2300
    import math
    # 18-bit cell grid near the stages (fixed grid in lat/lon, drawn in local metres)
    la0, lo0 = geo.to_latlon(x0, y0)
    step = (1 << 14) * 1e-7
    la = math.floor(la0 / step) * step
    while True:
        _, y = geo.to_xy(la, lo0)
        if y > y1:
            break
        ax.axhline(y, color="#eeeeee", lw=0.6, zorder=0)
        la += step
    lo = math.floor(lo0 / step) * step
    while True:
        x, _ = geo.to_xy(la0, lo)
        if x > x1:
            break
        ax.axvline(x, color="#eeeeee", lw=0.6, zorder=0)
        lo += step
    for r in geo.CAMPS:
        ax.add_patch(Rectangle((r.cx - r.w / 2, r.cy - r.h / 2), r.w, r.h, fc="#f2f2f2", ec=GRID))
    for r in geo.WANDER:
        ax.add_patch(Rectangle((r.cx - r.w / 2, r.cy - r.h / 2), r.w, r.h, fc="none", ec=INK2, ls=":"))
        ax.text(r.cx, r.cy - r.h / 2 - 40, r.name.replace(" (fake)", ""), color=INK2, ha="center", va="top", fontsize=7)
    for r in geo.STAGES:
        ax.add_patch(Rectangle((r.cx - r.w / 2, r.cy - r.h / 2), r.w, r.h, fc=BLUE, alpha=0.35, ec=BLUE))
        ax.text(r.cx, r.cy + r.h / 2 + 18, r.name.replace(" (fake)", ""), color=INK, ha="center", fontsize=7)
    for g in geo.GATEWAYS:
        ax.plot(g.x, g.y, marker="^", color=ORANGE, ms=6, ls="none")
    ax.set_xlim(-2300, 1900); ax.set_ylim(-2100, 2300); ax.set_aspect("equal")
    ax.set_xlabel("metres east (FAKE layout)"); ax.set_ylabel("metres north")
    ax.set_title("FAKE layout: stage areas (blue), camps (grey),\n"
                 "trusted gateways (orange), 18-bit cells (faint grid, 182 x 132 m)", loc="left")
    fig.tight_layout(); fig.savefig(f"{CH}/layout.png"); plt.close(fig)


def airtime_bars(runs):
    groups = ["S1 Main (fake)", "S2 Big Tent (fake)", "S3 Forest (fake)", "S4 Grove (fake)",
              "S5 Clearing (fake)", "S6 Hideaway (fake)", "inner camps (max)", "outer camps (max)"]
    fig, axes = plt.subplots(1, 2, figsize=(10, 4), sharey=True)
    for ax, suffix, title in ((axes[0], "_nogate", "Offered load (no channel-util gate)"),
                              (axes[1], "", "With firmware gates (25 % polite / 40 %)")):
        w = 0.26
        for i, (key, (label, col)) in enumerate(SC.items()):
            r = runs.get(("air_" + key + suffix) if suffix else key)
            if r is None:
                continue
            s = A.airtime_summary(r)
            vals = []
            for g in groups:
                if g.startswith("inner"):
                    vals.append(max(v["peak"] for k, v in s.items() if k.startswith("Camp") and int(k[5:7]) < 11))
                elif g.startswith("outer"):
                    vals.append(max(v["peak"] for k, v in s.items() if k.startswith("Camp") and int(k[5:7]) >= 11))
                else:
                    vals.append(s[g]["peak"])
            ax.bar([j + (i - 1) * w for j in range(len(groups))], vals, w - 0.03, color=col, label=label)
        for y, txt in ((25, "25 % polite gate"), (40, "40 %")):
            ax.axhline(y, color=INK2, lw=0.8, ls="--")
            ax.text(-0.45, y + 3 if y == 40 else y - 14, txt, color=INK2, ha="left", fontsize=7,
                    bbox=dict(facecolor="white", edgecolor="none", pad=0.5))
        ax.set_xticks(range(len(groups)))
        ax.set_xticklabels([g.replace(" (fake)", "") for g in groups], rotation=35, ha="right")
        ax.set_title(title, loc="left")
    axes[0].set_ylabel("peak 15-min channel utilisation, %")
    axes[0].legend(loc="upper right")
    fig.suptitle("MediumFast channel utilisation by area, 1,200 nodes, peak 15-min bin (hop model R = 500 m; left: Sat-Sun 24 h, right: all 4 days)", x=0.01, ha="left")
    fig.tight_layout(); fig.savefig(f"{CH}/airtime_by_area.png"); plt.close(fig)


def airtime_time(runs):
    fig, ax = plt.subplots(figsize=(10, 3.4))
    for key, (label, col) in SC.items():
        r = runs.get("air_" + key + "_nogate")
        if r is None:
            continue
        ts = sorted(r["util"], key=float)
        ax.plot([lt(t) for t in ts], [100 * r["util"][t]["S1 Main (fake)"] for t in ts], color=col, lw=1.2, label=label)
    ax.axhline(25, color=INK2, ls="--", lw=0.8)
    ax.set_ylabel("offered load at S1, %")
    ax.set_title("Offered load at S1, Saturday 12:00 to Sunday 12:00, no gate (EF 15 min is hidden under cell change: "
                 "they differ by <1 %)", loc="left", fontsize=9)
    ax.legend(loc="upper left"); fig.autofmt_xdate()
    fig.tight_layout(); fig.savefig(f"{CH}/airtime_over_time.png"); plt.close(fig)


def heat(r, name):
    from efsim import geo
    pts = [(tuple(map(float, k.split(","))), v) for k, v in r["heat"].items()]
    xs = sorted({p[0][0] for p in pts}); ys = sorted({p[0][1] for p in pts})
    grid = [[0.0] * len(xs) for _ in ys]
    xi = {x: i for i, x in enumerate(xs)}; yi = {y: i for i, y in enumerate(ys)}
    for (x, y), v in pts:
        grid[yi[y]][xi[x]] = 100 * v
    fig, ax = plt.subplots(figsize=(6.5, 6))
    im = ax.imshow(grid, origin="lower", extent=(xs[0] - 125, xs[-1] + 125, ys[0] - 125, ys[-1] + 125), cmap="Blues")
    for s in geo.STAGES:
        ax.add_patch(Rectangle((s.cx - s.w / 2, s.cy - s.h / 2), s.w, s.h, fc="none", ec=ORANGE, lw=1))
    cb = fig.colorbar(im, ax=ax, shrink=0.8); cb.set_label("offered load, % of airtime")
    ax.set_title(f"Peak 15 min ({lt(r['heat_peak_bin']):%a %H:%M}), {name}: offered load by location\n"
                 "orange = FAKE stage areas", loc="left")
    ax.set_xlabel("metres east"); ax.set_ylabel("metres north")
    fig.tight_layout(); fig.savefig(f"{CH}/heat_peak.png"); plt.close(fig)


def accuracy_ts(r, name):
    rows = [x for x in r["series"] if "present" in x]
    t0 = [x for x in rows if lt(x["t"]) >= datetime(2027, 6, 25, 16)]
    rows = [x for x in t0 if lt(x["t"]) <= datetime(2027, 6, 26, 3)]
    stages = A.stage_names(r)
    fig, axes = plt.subplots(3, 2, figsize=(10, 7.5), sharex=True)
    for ax, st in zip(axes.flat, stages):
        tt = [lt(x["t"]) for x in rows]
        ax.plot(tt, [x["truth"][st]["all"] for x in rows], color=INK, lw=1.6, label="truth (nodes in area)")
        ax.plot(tt, [x["present"][st] for x in rows], color=BLUE, lw=1.1, label="ingest, 15-min window")
        if "present_w60" in rows[0]:
            ax.plot(tt, [x["present_w60"][st] for x in rows], color=ORANGE, lw=1.1, label="ingest, 60-min window")
        for b in (15, 60, 150):
            ax.axhline(b, color=GRID, lw=0.8, ls="--")
        ax.set_title(st.replace(" (fake)", ""), loc="left")
    axes[0][0].legend(loc="upper left", fontsize=7)
    for ax in axes[:, 0]:
        ax.set_ylabel("nodes")
    fig.suptitle(f"Friday 16:00 to 03:00, {name}: truth vs ingest present count\n"
                 "dashed lines = level bounds 15 / 60 / 150", x=0.01, ha="left", fontsize=10)
    fig.autofmt_xdate(); fig.tight_layout(); fig.savefig(f"{CH}/accuracy_friday.png"); plt.close(fig)


def accuracy_bars(summary):
    keys = [k for k in ("stock18", "ef15_18", "efcell18", "efcell17", "efcell18_sec30") if k in summary["accuracy"]]
    fig, ax = plt.subplots(figsize=(10.5, 3.6))
    labels, vals, cols = [], [], []
    for k in keys:
        for win, col in (("present", BLUE), ("present_w60", ORANGE), ("present_w120", AQUA)):
            a = summary["accuracy"][k].get(win)
            if a is None or not isinstance(a, dict) or "_all" not in a:
                continue
            labels.append(f"{k}\n{ {'present': '15 min', 'present_w60': '60 min', 'present_w120': '120 min'}[win]}")
            vals.append(a["_all"]["level_exact_pct"]); cols.append(col)
    ax.bar(range(len(vals)), vals, color=cols, width=0.7)
    for i, v in enumerate(vals):
        ax.text(i, v + 1, f"{v:.0f}", ha="center", fontsize=7, color=INK)
    ax.set_xticks(range(len(vals))); ax.set_xticklabels(labels, fontsize=7)
    ax.set_ylim(0, 105); ax.set_ylabel("level matches truth, % of stage-ticks")
    ax.set_title("Busy level accuracy (before noise) by firmware scenario and presence window", loc="left")
    from matplotlib.patches import Patch
    ax.legend(handles=[Patch(color=c, label=l) for c, l in ((BLUE, "15-min window (current)"),
              (ORANGE, "60-min window"), (AQUA, "120-min window"))], fontsize=7, loc="upper right", ncol=3)
    fig.tight_layout(); fig.savefig(f"{CH}/accuracy_by_scenario.png"); plt.close(fig)


def abuse_chart(ab):
    if not ab:
        return
    sc, sa = ab["series_clean"], ab["series_attacked"]
    tt = [lt(x["t"]) for x in sc]
    st = "S1 Main (fake)"
    fig, axes = plt.subplots(1, 2, figsize=(10, 3.4))
    axes[0].plot(tt, [x["truth"][st]["all"] for x in sc], color=INK, lw=1.6, label="truth")
    axes[0].plot(tt, [x["present"][st] for x in sc], color=BLUE, lw=1.1, label="present, clean")
    axes[0].plot(tt, [x["present"][st] for x in sa], color=ORANGE, lw=1.1, label="present, attacked")
    axes[0].set_title("S1 position-based count: spoofer adds 60 fake nodes", loc="left")
    axes[1].plot(tt, [x["rf"][st] for x in sc], color=BLUE, lw=1.1, label="clean")
    axes[1].plot(tt, [x["rf"][st] for x in sa], color=ORANGE, lw=1.1, label="attacked (replay 0.5 s early)")
    axes[1].set_title("S1 trusted-gateway RF count (rf_counts)", loc="left")
    for ax in axes:
        ax.legend(fontsize=7, loc="upper left"); ax.set_ylabel("nodes")
    fig.autofmt_xdate(); fig.tight_layout(); fig.savefig(f"{CH}/abuse_s1.png"); plt.close(fig)


def main():
    os.makedirs(CH, exist_ok=True)
    names = [f[:-5] for f in os.listdir(OUT) if f.endswith(".json") and f not in ("summary.json", "abuse.json", "cgnat.json", "cgnat_rates.json")]
    runs = {n: load(n) for n in names}
    summary = {"airtime": {}, "accuracy": {}, "runs": {}}
    for n, r in sorted(runs.items()):
        s = A.airtime_summary(r)
        sp = A.airtime_split(r)
        stages = {k: v for k, v in s.items() if k.startswith("S")}
        camps = {k: v for k, v in s.items() if k.startswith("Camp")}
        summary["airtime"][n] = {
            "stage_peak": {k: v["peak"] for k, v in stages.items()},
            "stage_mean": {k: v["mean"] for k, v in stages.items()},
            "camp_peak_max": max(v["peak"] for v in camps.values()),
            "camp_peak_min": min(v["peak"] for v in camps.values()),
            "camp_mean_median": sorted(v["mean"] for v in camps.values())[len(camps) // 2],
            "site_max": s["_site_max"],
            "bins": s["_bins"],
            "stage_bins_over_25": {k: v["bins_over_25"] for k, v in stages.items()},
            "stage_bins_over_40": {k: v["bins_over_40"] for k, v in stages.items()},
            "origin_s": round(sp["origin_total"]), "relay_s": round(sp["relay_total"]),
            "origin_by_kind_s": {k: round(v) for k, v in sp["origin"].items()},
        }
        summary["runs"][n] = {k: r.get(k) for k in ("cfg", "packets_by_kind", "env_stats", "fw_skipped",
                                                     "ingest_stats", "wall_s", "sizes_pl", "airtime_s", "drops")}
        if r["series"] and "present" in r["series"][0]:
            summary["accuracy"][n] = {}
            for key in [k for k in r["series"][0] if k.startswith("present") or k == "rf"]:
                summary["accuracy"][n][key] = A.accuracy(r, key)
            summary["accuracy"][n]["present_vs_visible"] = A.accuracy(r, "present", truth="visible")
            summary["accuracy"][n]["present_w60_vs_visible"] = A.accuracy(r, "present_w60", truth="visible") \
                if "present_w60" in r["series"][0] else None
            # calibrated thresholds: est/truth fitted Thu-Fri, tested Sat-Sun
            cut = datetime(2027, 6, 26, 10, tzinfo=timezone.utc).timestamp()
            cal = {}
            for key in [k for k in r["series"][0] if k.startswith("present") or k == "rf"]:
                c = A.calibrate(r, key, cut)
                cal[key] = {"factor": round(c, 3), "raw_satsun": A.accuracy(r, key, t_from=cut)["_all"],
                            "calibrated_satsun": A.accuracy(r, key, scale=c, t_from=cut)["_all"]}
            summary["accuracy"][n]["calibrated"] = cal
    ab = load("abuse")
    if ab:
        summary["abuse"] = {k: v for k, v in ab.items() if not k.startswith(("series", "hourly"))}
    cg = load("cgnat")
    if cg:
        summary["cgnat"] = {"rates": cg["rates"], "cases": cg["cases"]}
    json.dump(summary, open(f"{OUT}/summary.json", "w"), indent=1, default=str)
    layout()
    airtime_bars(runs)
    airtime_time(runs)
    if runs.get("air_efcell18_nogate"):
        heat(runs["air_efcell18_nogate"], "EF patch, cell change, no gate")
    if runs.get("efcell18"):
        accuracy_ts(runs["efcell18"], "EF patch, cell change, 18 bits")
    accuracy_bars(summary)
    abuse_chart(ab)
    print("wrote", sorted(os.listdir(CH)))


if __name__ == "__main__":
    main()
