"""Combine the three sherwood_rf runs and check the complete matched design.

python3 scripts/sherwood_summary.py runs.jsonl extra.jsonl understory.jsonl
python3 scripts/sherwood_summary.py --map map.jsonl
Without arguments, review the archived CSVs in out/. All records are simulations.
"""
import csv
import json
from collections import defaultdict
from pathlib import Path
from random import Random
from statistics import mean
import sys

OUT = Path(__file__).resolve().parents[1] / 'out'
MODES = ('baseline older newer filing allFiling antenna antennaFiling '
         'sixSymbols payload3 payload0 capture3 capture9 dry wet phase shared understory combined').split()
SCENES = ['day', 'night']
SEEDS = range(42, 54)
RX = ['baseline', 'sixSymbols', 'payload3', 'payload0', 'capture3', 'capture9']


def save(name, rows):
    with (OUT / name).open('w', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator='\n')
        writer.writeheader()
        for row in rows:
            writer.writerow({k: round(v, 6) if isinstance(v, float) else v for k, v in row.items()})


def convert(files):
    records, passive, paths, duplicates = {}, {}, {}, set()
    for path in files:
        for r in map(json.loads, Path(path).read_text().splitlines()):
            s, scene, mode = r['seed'], r['scene'], r['mode']
            key = (s, scene, mode)
            if 'paths' in r:
                p = r.pop('paths')
                assert paths.setdefault(key, p) == p
            for model, variants in r.pop('replay', {}).items():
                for setting, data in variants.items():
                    pk = (s, scene, model, setting)
                    assert pk not in passive
                    passive[pk] = dict(seed=s, scene=scene, model=model, mode=setting, **data)
            if key in records:
                assert mode == 'baseline' and key not in duplicates and records[key] == r
                duplicates.add(key)
            records[key] = r
    assert len(duplicates) == len(SEEDS) * len(SCENES) == len(paths)
    assert set(records) == {(s, t, m) for s in SEEDS for t in SCENES for m in MODES}
    assert set(passive) == {(s, t, model, m) for s in SEEDS for t in SCENES for model in ['t1000','x1'] for m in RX}
    save('sherwood-rf.csv', [records[s,t,m] for s in SEEDS for t in SCENES for m in MODES])
    save('sherwood-replay.csv', [passive[k] for k in sorted(passive)])
    save('sherwood-paths.csv', [dict(seed=s, scene=t, **paths[s,t,'baseline']) for s in SEEDS for t in SCENES])


def load(name):
    with (OUT / name).open() as f:
        return [{k: v if k in ('mode', 'scene', 'model', 'sender') else float(v)
                 for k, v in row.items()} for row in csv.DictReader(f)]


def check(rows, replay):
    archive = {(r['seed'],r['scene']): r for r in map(json.loads,(OUT / 'court-delivery.jsonl').read_text().splitlines())
               if r['users'] == 500}
    index = {(r['seed'],r['scene'],r['mode']): r for r in rows}
    assert len(index) == len(rows)
    assert set(index) == {(s,t,m) for s in SEEDS for t in SCENES for m in MODES}
    for r in rows:
        key = r['seed'], r['scene']
        base = index[key + ('baseline',)]
        assert r['source'] == base['source'] and r['localTargets'] == base['localTargets']
        assert 0 <= r['local'] <= r['localTargets'] < 499
        assert 0 <= r['first'] <= r['viable'] <= 499
        assert 0 <= r['local'] <= r['delivered'] <= 499
        assert r['delivered'] + sum(r[k] for k in ('weak','collision','locked','halfDuplex')) == 499
        assert 0 <= r['busy'] <= min(100, r['airSum'] + .0001) and 0 <= r['relayAir'] <= r['airSum']
        if key in archive:
            a = archive[key]['routine']
            assert a['delivered'] == base['delivered'] and a['transmissions'] == base['copies']
            assert abs(base['senderMeter'] - a['meter']) < .000001
            assert abs(base['senderBusy'] - a['detectable']) < .000001
    totals = defaultdict(set)
    rx = {(r['seed'],r['scene'],r['model'],r['mode']) for r in replay}
    assert len(rx) == len(replay)
    assert rx == {(s,t,k,m) for s in SEEDS for t in SCENES for k in ['t1000','x1'] for m in RX}
    for r in replay:
        key = r['seed'], r['scene']
        totals[key].add(sum(r[k] for k in ('weak','decoded','collision','locked')))
        if r['model'] == 't1000' and r['mode'] == 'baseline':
            assert r['meter'] == index[key + ('baseline',)]['meter']
        assert 0 <= r['crc'] <= r['collision']
    assert all(len(values) == 1 for values in totals.values())


def interval(values):
    # Paired percentile resampling of layouts, never individual recipients.
    rng = Random(847)
    n = len(values)
    draws = sorted(sum(rng.choices(values, k=n)) / n for _ in range(10000))
    return f'{mean(values):+.1f} [{draws[249]:+.1f}, {draws[9749]:+.1f}]'


def map_check(path):
    """A new map gets its own check, never overwriting historic controls."""
    original = {(r['seed'],r['scene']):r for r in load('sherwood-rf.csv') if r['mode'] == 'baseline'}
    new = []
    for row in map(json.loads, Path(path).read_text().splitlines()):
        base = original.pop((row['seed'],row['scene']))
        assert row['mode'] == 'baseline' and row['source'] == base['source']
        assert row['localTargets'] == base['localTargets'] and row['sender'] == base['sender']
        assert row['delivered'] + sum(row[k] for k in ('weak','collision','locked','halfDuplex')) == 499
        row.pop('paths')
        new.append(row)
    assert not original
    save('sherwood-map.csv', new)
    for scene in SCENES:
        group = [x for x in new if x['scene']==scene]
        print(scene, {k:round(mean(x[k] for x in group),3) for k in
              ['meter','busy','local','localTargets','viable','first','delivered','relayAir','airSum']},
              'reached %', round(mean(x['delivered'] for x in group) * 100 / 499,2))


def report(rows, replay):
    for scene in SCENES:
        group = {m: sorted((r for r in rows if r['scene'] == scene and r['mode'] == m),key=lambda r:r['seed'])
                 for m in MODES}
        base = group['baseline']
        print(scene, 'meter, union, viable, first, delivery %, layouts improved, paired delivery change (pp), paired meter change (pp)')
        for m, items in group.items():
            def delta(key):
                return [x[key] - y[key] for x,y in zip(items,base)]
            better = sum(d > 0 for d in delta('delivered'))
            print(m, *(round(mean(x[k] for x in items),1) for k in ('meter','busy','viable','first')),
                  round(mean(x['delivered'] for x in items) * 100 / 499,1), better,
                  interval([d * 100 / 499 for d in delta('delivered')]), interval(delta('meter')))
        print('Baseline totals', {k:round(sum(x[k] for x in base),3) for k in
              ('delivered','local','localTargets','weak','collision','locked','halfDuplex','relayAir','airSum','copies')})
    for model in ['t1000','x1']:
        for mode in RX:
            data = [r for r in replay if r['model'] == model and r['mode'] == mode]
            print(model, mode, {k:int(sum(x[k] for x in data)) for k in ('decoded','locked','collision','crc')},
                  'mean meter',round(mean(x['meter'] for x in data),3))


if __name__ == '__main__':
    if sys.argv[1:2] == ['--map']:
        map_check(sys.argv[2])
        sys.exit()
    if len(sys.argv)>1:
        convert(sys.argv[1:])
    network, passive = load('sherwood-rf.csv'), load('sherwood-replay.csv')
    check(network, passive)
    report(network, passive)
