"""Inspect aggregate signal levels and the EF27 client backoff implied by two alternative inputs.

Usage: python3 observer_timers.py /path/to/local-MeshMonitor-backup.db
Read-only snapshot only. Outputs contain no payloads, individual radio IDs, locations or channel data.
Lack of eligibility information and the earlier observer hardware make this a sensitivity check only.
"""
import csv
import datetime as dt
from pathlib import Path
import sqlite3
import statistics
import sys

START, MID, END = (int(dt.datetime(2026, 6, d, 4, tzinfo=dt.timezone.utc).timestamp() * 1000) for d in (25, 26, 27))
# Michigan local midnight in June is 04:00 UTC. Do not use the sender clock.
if len(sys.argv) != 2:
    raise SystemExit("Usage: python3 observer_timers.py /path/to/local-MeshMonitor-backup.db")
db = sqlite3.connect(Path(sys.argv[1]).resolve().as_uri() + '?mode=ro&immutable=1', uri=True)
db.execute('pragma trusted_schema=off')
db.execute('pragma query_only=on')
# One packet-based pair per source, sender and packet. The hop report/position of
# the origin need not describe the last hop whose RSSI and SNR were measured.
pairs = list(db.execute("""
    select min(createdAt), max(case when telemetryType='rssi' then value end),
           max(case when telemetryType='snr_local' then value end)
    from telemetry where createdAt>=? and createdAt<? and telemetryType in ('rssi','snr_local')
    and nodeNum is not null and packetId is not null
    group by sourceId,nodeNum,packetId
    having count(*)=2 and count(distinct telemetryType)=2 and min(createdAt)=max(createdAt)
       and count(value)=2 and max(case when telemetryType='rssi' then value end)<0
""", (START, END)))
texts = list(db.execute("""
    select createdAt, rxRssi, rxSnr from messages
    where createdAt>=? and createdAt<? and rxRssi<0 and rxSnr is not null
    and coalesce(viaMqtt,0)=0 and coalesce(viaStoreForward,0)=0 and portnum=1
""", (START, END)))
db.close()

# RadioInterface.cpp 884–892. Arduino map() converts SNR to a long before arithmetic.
# All measured pairs are in [-20, 16), where these guards leave the CW unchanged.
def cw(snr):
    return 3 + ((max(-20, min(10, int(snr))) + 20) // 6)

def output(group, subset, rows):
    if not rows:
        return
    neg = [r - s for _,r,s in rows if s<0]
    pred = (('reported', [cw(s) for _,r,s in rows]),
            ('theoretical', [cw(r + 114.02059991327963) for _,r,s in rows]),
            ('timer_minus4', [cw(r + 110.02059991327963) for _,r,s in rows]))
    for method, levels in pred:
        # 16 ms/slot on MF, no CAD, no queue or restarts. The count for Client
        # is 16 + a uniform random number from 0 to 2^CW - 1 inclusive.
        means = [(16 + (2**x - 1)/2)*0.016 for x in levels]
        writer.writerow((group, subset, len(rows), len(neg), statistics.median(neg) if neg else '', method,
                         *[levels.count(x) for x in range(3,9)],
                         sum(i==j for i,j in zip(pred[0][1], levels)), round(statistics.mean(means),6)))

writer = csv.writer(sys.stdout,lineterminator='\n')
writer.writerow(('sample','subset','n','negative_snr','median_rssi_minus_negative_snr_dbm','input',
                 'cw3','cw4','cw5','cw6','cw7','cw8','same_cw_as_reported','mean_initial_delay_s'))
# Never pool the samples. They can describe some of the same arrivals.
for group, rows in (('paired_telemetry',pairs),('texts',texts)):
    output(group,'all',rows)
    output(group,'day1',[r for r in rows if r[0] < MID])
    output(group,'day2',[r for r in rows if r[0] >= MID])
    for lo,hi in [(-20,-10),(-10,-5),(-5,0),(0,5),(5,10),(10,16)]:
        output(group, f'snr_{lo}_to_{hi}', [r for r in rows if lo<=r[2]<hi])
