"""Verify complete paired EF27 runs and build the small results table for the web wiki."""
import csv
from collections import defaultdict
from pathlib import Path
from statistics import mean
from run_camp_audit import jobs

arms = {
    "gradual": "ef five none pole low gps relay pair guard two adaptive half turbo hop2 squad noise noiseTwo",
    "adoption": "ef quarter noPrivate noForest noGps noPrivateTwo noPrivateAdaptive noGpsTwo",
    "rush": "ef pair two adaptive half turbo hop2 squad",
    "day": "ef five none pair two adaptive half squad",
    "sparse": "ef pair two adaptive",
    "small": "ef pair two adaptive",
    "compact": "ef five pair two adaptive",
    "large": "ef five pair two adaptive",
    "exit": "ef five pair two adaptive",
    "lowTraffic": "ef pair two adaptive",
}


def summarize(data):
    pairs = defaultdict(dict)
    for row in data:
        mode, arm = row['workload'], row['arm']
        record = {k: float(v) for k, v in row.items() if k not in ('workload', 'arm')}
        key = (mode, record['seed'])
        assert arm not in pairs[key], (key, arm)
        pairs[key][arm] = record
    assert set(pairs) == set(jobs)
    grouped = defaultdict(list)
    for key in jobs:
        mode, seed = key
        assert set(pairs[key]) == set(arms[mode].split()), key
        control = pairs[key]['ef']
        if mode == 'adoption':
            assert control == pairs['gradual', seed]['ef'], 'GPS study must replay the same control'
        for arm in arms[mode].split():
            r = pairs[key][arm]
            for field in 'users minutes left rate requested groups targets publicTargets dm'.split():
                assert r[field] == control[field], (key, arm, field)
            assert 0 <= r['ack30'] <= r['dm30'] <= r['dm']
            assert 0 <= 4 * r['all30'] <= r['by30'] <= r['targets'] == 4 * r['groups']
            assert 0 <= r['public30'] <= r['publicTargets']
            assert 0 <= r['campTx'] <= r['tx'] and 0 <= r['relays'] <= r['tx']
            assert 0 <= r['single'] <= r['withdrawn']
            assert arm in ('adaptive','noPrivateAdaptive') or r['single'] == 0
            assert r['started'] + r['textDrops'] <= r['requested']
            if mode == 'rush':
                assert r['groups'] == 125
            grouped[(mode,arm)].append((r,control))
    for (mode,arm), runs in grouped.items():
        def total(field):
            return int(sum(r[field] for r, _ in runs))

        def percent(num,den):
            return round(100 * total(num) / total(den), 2) if total(den) else ''

        def per_min(field):
            return round(total(field) / total('minutes'), 2)

        deltas = [r['ranchMeter'] - ref['ranchMeter'] for r,ref in runs]
        wins = [r['by30'] - ref['by30'] for r,ref in runs]
        yield dict(workload=mode,arm=arm,seeds=len(runs),
                   **{k: round(mean(r[k] for r,_ in runs),2) for k in
                      'users camps mast minutes rate ranchBusy ranchMeter gaBusy gaMeter meanPending meanFull pending fixPairs30'.split()},
                   delta=round(mean(deltas),2), deltaMin=round(min(deltas),2), deltaMax=round(max(deltas),2),
                   lower=sum(x < 0 for x in deltas), more=sum(x > 0 for x in wins), fewer=sum(x < 0 for x in wins),
                   txMin=per_min('tx'),relayMin=per_min('relays'),campTxMin=per_min('campTx'),gpsMin=per_min('gps'),
                   relayDropsMin=per_min('relayDrops'), relayShare=round(
                       100*sum(r['relaySum'] for r,_ in runs)/sum(r['signalSum'] for r,_ in runs),2),
                   **{k: total(k) for k in 'groups targets by30 all30 publicTargets public30 dm dm30 ack30 requested textDrops single withdrawn'.split()},
                   groupPct=percent('by30','targets'), allPct=percent('all30','groups'), publicPct=percent('public30','publicTargets'),
                   dmPct=percent('dm30','dm'),ackPct=percent('ack30','dm'))


if __name__ == "__main__":
    rows = list(summarize(csv.DictReader(Path('out/camp-audit.csv').read_text().splitlines())))
    with Path('out/camp-summary.csv').open('w',newline='') as f:
        writer = csv.DictWriter(f,fieldnames=rows[0],lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)
    print(f"Checked {len(jobs)} paired workloads and {sum(r['seeds'] for r in rows)} runs.")
