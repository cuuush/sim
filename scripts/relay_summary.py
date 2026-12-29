"""Verify and reduce only the synthetic relay_mix.mjs JSON lines to public CSVs."""
import csv
import json
from math import isclose
from pathlib import Path
from statistics import mean
import sys

OUT = Path(__file__).resolve().parents[1] / "out"
KEYS = ["users", "seed", "scene", "mode"]
KINDS = ["public", "group", "privateFix", "dm", "position", "ack", "nodeinfo", "beacon", "telemetry"]


def write(name, rows):
    with (OUT / name).open("w", newline="") as f:
        table = csv.DictWriter(f, list(rows[0]), lineterminator="\n")
        table.writeheader()
        for row in rows:
            table.writerow({k: round(v, 7) if isinstance(v, float) else v for k, v in row.items()})


def reduce_runs(runs):
    with (OUT / "sherwood-map.csv").open() as f:
        prior = {(r["scene"], int(r["seed"])): r for r in csv.DictReader(f)}
    seen, plans, summary, kinds = set(), {}, [], []
    for r in sorted(runs, key=lambda r: tuple(r[k] for k in KEYS)):
        ident = {k: r[k] for k in KEYS}
        uid = tuple(ident.values())
        assert uid not in seen
        seen.add(uid)
        if r["mode"] == "normal" and r["users"] == 500:
            # Check background measurements against the earlier public probe.
            recorded = prior.pop((r["scene"], r["seed"]))
            for k, v in r["check"].items():
                assert isclose(float(recorded[k]), v, abs_tol=1e-5), (uid, k, recorded[k], v)
        assert r["minutes"] == 4
        activity = r["active"]
        row = {**ident, **r["check"], "hourly": r["hourly"], "meter240": r["meter240"], "busy240": r["busy240"],
               "drops": r["drops"], **{"handheld_" + k: v for k, v in activity.items()}}
        req = r["requests"]
        if not r["hourly"]:
            assert not req
        else:
            # Same senders, types, lengths, audience sizes and request times even across files.
            plan = [tuple(m[k] for k in ("born", "from", "kind", "size", "targets")) for m in req]
            assert plans.setdefault(uid[:3], plan) == plan
        for kind in KINDS:
            data = r["data"][kind]
            assert data["relay"] >= data["opaque"] >= data["kept"]
            assert data["relaySec"] + 1e-8 >= data["opaqueSec"] >= data["keptSec"] - 1e-8
            kinds.append({**ident, "kind": kind, **data})
            if kind in ("public", "group", "dm"):
                cohort = [m for m in req if m["kind"] == kind]
                assert all(0 <= m["reached"] <= m["targets"] for m in cohort)
                row[kind + "Requests"] = len(cohort)
                for k in ("targets", "reached", "copies", "relays", "opaque", "repeats"):
                    row[kind + "_" + k] = sum(m[k] for m in cohort)
        summary.append(row)
    assert not prior, "Missing revised map cases"
    for n, seeds, modes in (
        (500, range(42,54), "normal groupOnly privateGPSOnly broadcasts allOpaque experimental noPrivateGPS mediumFast noTexts noTextsOrPrivateGPS freshFixGate"),
        (400, range(42,48), "normal allOpaque mediumFast mediumFastCancel"),
    ):
        for seed in seeds:
            for scene in ("day","night"):
                for mode in modes.split():
                    seen.remove((n, seed, scene, mode))
    assert not seen
    write("relay-mix.csv", summary)
    write("relay-types.csv", kinds)


def verify_history():
    with (OUT / "relay-history.csv").open() as f:
        rows = list(csv.DictReader(f))
    trials = {}
    for row in rows:
        key = (row["scene"], int(row["seed"]), row["mode"], int(row["minute"]))
        assert key not in trials
        d = {k: float(v) for k, v in row.items() if k not in ("scene", "seed", "mode", "minute")}
        assert d["tx"] >= d["relays"] >= d["opaque"] >= d["group"]
        assert d["group"] == d["first"] + d["expired"] + d["retry"]
        assert all(0 <= d[k] <= d["group"] for k in ("repeatTx", "kept", "waited60"))
        trials[key] = d
    for scene in ("day", "night"):
        for mode in ("normal", "stop", "experimental", "longMemory", "noPrivateGPS"):
            late = []
            for seed in range(42, 48):
                for minute in range(1, 21):
                    d = trials[scene, seed, mode, minute]
                    if mode == "stop":
                        if minute <= 2:
                            assert d == trials[scene, seed, "normal", minute]
                        else:
                            assert not d["requests"]
                    if mode == "longMemory":
                        assert not d["expired"]
                    if minute > 10:
                        late.append(d)
            group = sum(d["group"] for d in late)
            repeat = sum(d["repeatTx"] for d in late)
            print(scene, mode, "minutes 11–20", repeat, "of", group, "repeat transmissions",
                  round(mean(d["meter"] for d in late), 2), "mean meter")
    assert len(trials) == 1200


def verify():
    with (OUT / "relay-mix.csv").open() as f:
        summary = list(csv.DictReader(f))
    with (OUT / "relay-types.csv").open() as f:
        kinds = list(csv.DictReader(f))
    assert len(summary) == 312 and len(kinds) == len(KINDS) * len(summary)
    for i, row in enumerate(summary):
        data = kinds[i * len(KINDS):(i + 1) * len(KINDS)]
        assert [r["kind"] for r in data] == KINDS
        assert all(r[k] == row[k] for r in data for k in KEYS)
        def total(key):
            return sum(float(d[key]) for d in data)
        assert total("meterMs") == round(600 * float(row["meter"]))
        assert total("relay") == int(row["forwards"])
        assert total("newTx") + total("retry") + total("relay") == int(row["starts"])
        assert abs(total("relaySec") - 0.6 * float(row["relayAir"])) < 1e-5
        assert abs(total("originSec") + total("relaySec") - 0.6 * float(row["airSum"])) < 1e-5
    print("Verified", len(summary), "trials and", len(kinds), "type rows")
    for scene in ("day", "night"):
        print(scene, "500 radios, meter, group recipients in 30 s, group frames per request")
        cases = [r for r in summary if int(r["users"]) == 500 and r["scene"] == scene]
        for mode in sorted({r["mode"] for r in cases}):
            rows = [r for r in cases if r["mode"] == mode]
            def count(key):
                return sum(int(d[key]) for d in rows)
            print(mode, round(mean(float(r["meter"]) for r in rows), 2),
                  round(100 * count("group_reached") / count("group_targets"), 2) if count("group_targets") else "—",
                  round(count("group_copies") / count("groupRequests"), 2) if count("groupRequests") else "—")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        reduce_runs([json.loads(line) for name in sys.argv[1:] for line in Path(name).read_text().splitlines()])
    verify()
    verify_history()
