"""Summarize matched EF radio settings runs. Use Python 3 from the repository root."""
import csv
from collections import defaultdict
from statistics import mean
import sys


def summarize(files):
    rows = defaultdict(dict)
    for path in files:
        with open(path, newline="") as f:
            for row in csv.DictReader(f):
                key = row.pop("mode"), row.pop("name")
                seed = int(row.pop("seed"))
                values = {k: float(v) for k, v in row.items()}
                if seed in rows[key]:
                    # The modem sweep deliberately replays this exact control.
                    # Demand, every metric and location must match before pooling.
                    if key[1] != "squad" or values != rows[key][seed]:
                        raise ValueError(f"Unexpected duplicate or mismatched control {key} {seed}")
                rows[key][seed] = values
    for (mode, name), group in rows.items():
        # The modem sweep includes a repeat of the squad GPS control.
        baseline = rows.get((mode, "ef")) or rows[mode, "squad"]
        assert set(group) == set(baseline)
        for seed, r in group.items():
            for col in ("requests", "minutes", "targets", "group", "dm", "publicTargets"):
                assert r[col] == baseline[seed][col]
            assert r["all30"] * 4 <= r["by30"] <= r["by60"] <= r["hits"] <= r["targets"]
            assert r["confirmed"] <= r["dmHits"] <= r["dm"]
            assert r["dm30"] <= r["dmHits"]
            if mode == "rush":
                assert r["targets"] == 500

        def total(k):
            return int(sum(r[k] for r in group.values()))

        def avg(k):
            return round(mean(r[k] for r in group.values()), 2)

        def percent(k, n):
            return round(100 * total(k) / total(n), 2) if total(n) else ""
        yield {
            "mode": mode, "name": name, "seeds": len(group),
            "meter": avg("meter"), "busy": avg("busy"), "ranchBusy": avg("ranchBusy"),
            "meterLower": sum(r["meter"] < baseline[s]["meter"] for s, r in group.items()),
            "targets": total("targets"), "by30": total("by30"), "group30pct": percent("by30", "targets"),
            "group60pct": percent("by60", "targets"), "hits": total("hits"), "groupPct": percent("hits", "targets"),
            "complete30pct": percent("all30", "group"),
            "group30Better": sum(r["by30"] > baseline[s]["by30"] for s, r in group.items()),
            "dm": total("dm"), "dm30": total("dm30"), "dmHits": total("dmHits"), "confirmed": total("confirmed"),
            "publicPct": percent("publicHits", "publicTargets"), "meanOriginDrops": avg("originDrops"),
            "meanRelayDrops": avg("relayDrops"), "meanPending": avg("pending"),
            "meanPeakPending": avg("peakPending"), "meanRelays": avg("relays"),
            "opaquePct": avg("opaquePct"), "precise": avg("precise"), "coarse": avg("coarse"),
            "positionPct": avg("positionPct"), "fixPairs30": avg("fixPairs30"),
        }


def long_summary(path):
    rows = defaultdict(dict)
    with open(path, newline="") as f:
        for row in csv.DictReader(f):
            key = row.pop("name"), int(row.pop("hour"))
            seed = int(row.pop("seed"))
            assert seed not in rows[key]
            rows[key][seed] = {k: float(v) for k, v in row.items()}
    for (name, hour), group in rows.items():
        baseline = rows["ef", hour]
        assert set(group) == set(baseline)
        for seed, r in group.items():
            assert r["requests"] == baseline[seed]["requests"]
        yield {
            "name": name, "hour": hour, "seeds": len(group),
            **{k: round(mean(r[k] for r in group.values()), 2) for k in baseline[min(group)]},
        }


if __name__ == "__main__":
    if sys.argv[1:] == ["--long"]:
        summary = list(long_summary("out/config-long.csv"))
    else:
        files = sys.argv[1:] or ["out/config-pressure.csv", "out/config-small.csv", "out/config-modems.csv"]
        summary = list(summarize(files))
    writer = csv.DictWriter(sys.stdout, fieldnames=summary[0], lineterminator="\n")
    writer.writeheader()
    writer.writerows(summary)
