"""Validate matched observations, then summarize independent simulated layouts."""
import csv
from collections import defaultdict
from pathlib import Path
from statistics import mean, median

out = Path(__file__).resolve().parents[1] / "out"


def load(kind):
    with (out / f"festival-{kind}.csv").open() as handle:
        return list(csv.DictReader(handle))


def total(rows, field):
    return sum(int(r[field]) for r in rows)


def average(rows, field):
    return mean(float(r[field]) for r in rows)


def identity(row):
    return tuple(row[k] for k in ["scenario", "preset", "users", "hops", "chat_size"])


def key(row):
    return (row["seed"], *identity(row))


def check_traffic():
    rows = load("traffic")
    areas = defaultdict(list)
    for row in load("areas"):
        areas[key(row)].append(row)
    assert len(rows) == len(areas) == len(set(map(key, rows))) == 118
    groups = defaultdict(list)
    for row in rows:
        region = areas[key(row)]
        assert len({r['area'] for r in region}) == len(region)
        for field in ["targets", "delivered"]:
            assert total(region, field) == int(row[field])
        assert 0 <= int(row["all_received"]) <= int(row["started"]) <= int(row["requests"])
        assert 0 <= int(row["delivered"]) <= int(row["targets"])
        assert abs(100 * int(row["delivered"]) / int(row["targets"]) - float(row["delivery_pct"])) < .00001
        if row["scenario"] != "walk":
            assert int(row["requests"]) == int(row["users"])//4
        if row["chat_size"] == "5":
            assert int(row["targets"]) == 4 * int(row["requests"])
        groups[identity(row)].append(row)
    results = []
    for (event, preset, users, hops, size), group in groups.items():
        assert len(group) == (5 if users == "500" else 1)
        assert len({r["seed"] for r in group}) == len(group)
        rates = [float(r["delivery_pct"]) for r in group]
        results.append(dict(
            scenario=event, preset=preset, users=users, hops=hops, group_size=size,
            layouts=len(group), requests=total(group,"requests"), started=total(group,"started"),
            targets=total(group,"targets"), delivered=total(group,"delivered"),
            mean_pct=round(mean(rates),2), min_pct=round(min(rates),2), max_pct=round(max(rates),2),
            all_received=total(group,"all_received"), rf_mean_pct=round(average(group,"rf_pct"),2),
            median_wait95_s=round(median(float(r["wait95_s"]) for r in group),2),
            mean_busy_pct=round(average(group,"busy_median_pct"),2),
            mean_tx=round(average(group,"tx"),1), mean_relays=round(average(group,"relays"),1),
            queue_drops=total(group,"queue_drops"), within_60s=total(group,"within_60s")))
    with (out / "festival-summary.csv").open("w", newline="") as fp:
        writer = csv.DictWriter(fp, fieldnames=results[0],lineterminator="\n")
        writer.writeheader()
        writer.writerows(results)
    return {key(r):r for r in rows}


def check_placements(runs):
    rows = load("delivery")
    assert len([r for r in rows if r["area"] == "All cards"]) == 15
    for plan in ("stock","sherwood","random"):
        group = [r for r in rows if r["plan"] == plan and r["area"] == "All cards"]
        for row in group:
            baseline = runs[key(row)]
            assert int(row["delivered"]) == int(baseline["delivered"])+int(row["gained"])-int(row["lost"])
            for field in ["targets","requests"]:
                assert int(row[field]) == int(baseline[field])
        print(plan, {f:total(group,f) for f in ("delivered","targets","all_received","gained","lost")})
    rows = load("holdout")
    assert len(rows) == 2000
    assert {int(r["seed"]) for r in rows} == set(range(47,67))
    for scene in ("day","night"):
        plans = defaultdict(dict)
        for r in rows:
            if r["scene"]==scene and r["area"]=="All cards":
                plans[r["plan"]][r["seed"]] = r
        for plan, cases in plans.items():
            assert len(cases)==20 and total(cases.values(),"cards")==10000
            diff = [int(plans["sherwood"][k]["can_uplink"])-int(r["can_uplink"]) for k,r in cases.items()]
            print(scene, plan, total(cases.values(),"can_uplink"),total(cases.values(),"can_hear"),
                  "fixed W/T/L", [sum((d>0)-(d<0)==v for d in diff) for v in [1,0,-1]])


if __name__ == "__main__":
    check_placements(check_traffic())
    for mode in ("auto","fresh","trace"):
        pairs=[r for r in load("routes") if r["layout"]=="night" and r["mode"]==mode]
        assert len(pairs)==21
        print(mode,{f:total(pairs,f) for f in ("sends","delivered","confirmed","echoes","directed","fallbacks","source_tx","all_tx")})
