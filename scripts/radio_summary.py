"""Validate archived controls and estimate paired differences across layouts.

Run from the repository root with Python 3.10 or newer.
"""
import csv
from collections import Counter, defaultdict
from pathlib import Path
import random
from statistics import mean

OUT = Path(__file__).resolve().parents[1] / "out"


def rows(name):
    with (OUT / f"{name}.csv").open(newline="") as stream:
        return list(csv.DictReader(stream))


def save(name, data):
    with (OUT / f"radio-{name}.csv").open("w", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=data[0], lineterminator="\n")
        writer.writeheader()
        writer.writerows(data)


def key(row):
    label = row['extra_site']
    if row['height_m'] != '0':
        label += '-' + row['height_m']
    return f"{label}-{row['preset']}-{row['hops']}"


def validate(holdout, stress):
    assert Counter(int(row['seed']) for row in holdout) == {s: 9 for s in range(42, 77)}
    assert Counter(int(row['seed']) for row in stress) == {s: 24 for s in range(42, 47)}
    for row in holdout + stress:
        assert 0 <= int(row['ack']) <= int(row['heard']) <= int(row['sends']) == 8
        assert int(row['via_extra']) <= int(row['heard'])
        assert int(row['ack_via_extra']) <= int(row['ack'])
    index = {(int(row['seed']), key(row)): row for row in holdout}
    variants = {(int(row['seed']), row['model'], int(row['extra_m'])): row for row in stress}
    assert len(index) == len(holdout) and len(variants) == len(stress)
    for row in holdout:
        seed = int(row['seed'])
        assert int(row['crowd_seed']) == (2025 if seed <= 46 else seed + 1979)
        assert row['sender_id'] != row['receiver_id']
        if row['extra_site'] != 'none':
            gap = float(row['extra_to_far_db']) - float(row['far_to_extra_db'])
            assert abs(gap - 4.5) < 0.0002
    def outcome(r):
        return (int(r["heard"]), int(r["ack"]), float(r["tx_sec_per_send"]))

    controls = rows("back40")
    assert len(controls) == 35
    for ref in controls:
        seed = int(ref['seed'])
        label = 'back40-' + ref['added_height_m'] if ref['added_height_m'] else 'none'
        tag = f"{label}-{ref['preset']}-{ref['hops']}"
        r = variants[seed, 'turbo2', 0] if tag == 'none-MediumTurbo-2' else index[seed, tag]
        assert outcome(r) == (int(ref['received']), int(ref['confirmed']), float(ref['tx_seconds_per_send']))
    for seed in range(42, 47):
        for h, label in [(0, 'none'), (3, 'back40-3')]:
            assert outcome(variants[seed, 'published', h]) == outcome(index[seed, label + '-MediumFast-3'])
        assert outcome(variants[seed, 'mutedExtra', 3]) == outcome(variants[seed, 'published', 0])
    return index


def totals(study):
    groups = defaultdict(list)
    for row in study:
        if int(row["seed"]) >= 47:
            groups[key(row)].append(row)
    summary = []
    for name, data in groups.items():
        assert len(data) == 30
        with_extra = not name.startswith('none-')
        line = dict(case=name, layouts=len(data))
        for col in ['sends', 'heard', 'ack', 'via_extra', 'ack_via_extra']:
            line[col] = sum(int(x[col]) for x in data)
        for col in ['extra_to_far_db', 'far_to_extra_db']:
            line[col[:-3] + '_usable'] = sum(float(x[col]) >= 0 for x in data) if with_extra else ''
        for col in ['extra_down', 'extra_up', 'far_median_db', 'extra_to_far_db', 'tx_sec_per_send']:
            line['mean_' + col] = round(mean(float(x[col]) for x in data), 6) if with_extra or col == 'tx_sec_per_send' else ''
        line['complete_misses'] = sum(x['heard'] == '0' for x in data)
        line['no_acks'] = sum(x['ack'] == '0' for x in data)
        summary.append(line)
    return summary


def paired(index):
    # The same indices resample every case. Do not treat packets within a
    # layout as independent observations. Percentiles use order statistics.
    rng = random.Random(915)
    draws = [rng.choices(range(30), k=30) for _ in range(20_000)]
    base = "none-MediumFast-3"
    test = "back40-3-MediumFast-3"
    ga = "kilowatt-3-MediumFast-3"
    canopy = "back40-2.4-MediumFast-3"
    intervals = []
    for a, b in [
        (base, test), (base, canopy), (base, ga), (ga, test), (canopy, test),
        (test, "back40-5-MediumFast-3"), (test, "back40-3-MediumFast-2"),
        (test, "back40-3-MediumTurbo-3"), (base, "none-MediumFast-2"),
        (base, "none-MediumTurbo-3"), ("none-MediumTurbo-3", "back40-3-MediumTurbo-3"),
    ]:
        for metric in ['heard', 'ack']:
            diffs = [int(index[i, b][metric]) - int(index[i, a][metric]) for i in range(47, 77)]
            results = sorted(sum(diffs[i] for i in draw) for draw in draws)
            def pp(x):
                return round(100 * x / 240, 3)
            intervals.append(dict(baseline=a, change_to=b, metric=metric,
                                  gain=sum(diffs), delta_pp=pp(sum(diffs)), low_pp=pp(results[500]),
                                  high_pp=pp(results[19499]), wins=sum(x > 0 for x in diffs),
                                  ties=diffs.count(0), losses=sum(x < 0 for x in diffs)))
    return intervals


def audit_packets(index):
    """Check every control and paired input in the independent reruns."""
    opaque = rows("radio-opaque")
    alternative = {(int(r["seed"]), key(r)): r for r in opaque}
    assert len(opaque) == len(index) and alternative.keys() == index.keys()
    changed = {"heard", "ack", "via_extra", "ack_via_extra", "tx_sec_per_send"}
    for k, a in alternative.items():
        assert all(a[col] == index[k][col] for col in a if col not in changed)
        assert int(a["via_extra"]) <= int(a["heard"]) <= int(a["sends"])
        assert int(a["ack_via_extra"]) <= int(a["ack"]) <= int(a["heard"])
    save("opaque-summary", totals(opaque))
    save("opaque-paired", paired(alternative))
    feedback = rows("radio-feedback")
    assert len(feedback) == 96
    assert len({(r["seed"], r["scenario"], r["extra_m"], r["preset"], r["model"])
                for r in feedback}) == 96
    controls = [r for r in feedback if r['scenario'] == 'back40' and r['model'] == 'pair']
    assert len(controls) == 20
    for r in controls:
        name = "back40-3" if r["extra_m"] == "3" else "none"
        ref = index[int(r['seed']), f"{name}-{r['preset']}-3"]
        for col in ["heard", "ack", "via_extra", "ack_via_extra"]:
            assert ref[col] == r[col]
        assert float(ref['tx_sec_per_send']) == float(r['probe_tx_s'])
    repeats = rows("radio-repeats")
    assert len(repeats) == 195
    assert Counter(r["axis"] for r in repeats) == {"reference": 15, "shadow": 90, "traffic": 90}
    for r in repeats:
        if r["axis"] == "reference":
            name = "none" if r["extra_m"] == "0" else "back40-" + r["extra_m"]
            ref = index[int(r['seed']), name + "-MediumFast-3"]
            for col in ["heard", "ack", "via_extra", "tx_sec_per_send"]:
                assert r[col] == ref[col]
    print("All 315 paired RF settings, 20 reception controls and 15 repeat controls agree.")


if __name__ == "__main__":
    holdout = rows("radio-holdout")
    stress = rows("radio-audit")
    index = validate(holdout, stress)
    save('summary', totals(holdout))
    save('paired', paired(index))
    print('All 35 reference cases reproduced, including 5 two-hop Turbo controls.')
    audit_packets(index)
