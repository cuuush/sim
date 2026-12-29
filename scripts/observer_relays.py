"""Print private aggregates for June 25 and 26, 2026, Michigan time.

Run python3 -B scripts/observer_relays.py /path/to/offline-snapshot.db
Use a trusted checkpointed copy of a MeshMonitor database. This does not
read messages or location values. Output describes one local radio. Do
not commit it. Packet types of unrecognized relays cannot be recovered.
"""

from bisect import bisect_left, bisect_right
from collections import defaultdict
from datetime import datetime, timezone
from itertools import pairwise
import json
from math import isfinite
from pathlib import Path
import sqlite3
from statistics import median
import sys

START, END = (int(datetime(2026, 6, day, 4, tzinfo=timezone.utc).timestamp()) * 1000 for day in (25, 27))
COUNTERS = ("numPacketsRx", "numPacketsRxBad", "numRxDupe", "numPacketsTx", "numTxRelay", "numTxRelayCanceled")
PRESETS = {
    "ShortTurbo": (7, 500, 5), "ShortFast": (7, 250, 5), "ShortSlow": (8, 250, 5),
    "MediumTurbo": (9, 500, 5), "MediumFast": (9, 250, 5), "MediumSlow": (10, 250, 5),
    "LongTurbo": (11, 500, 8), "LongFast": (11, 250, 5),
    "LongModerate": (11, 125, 8), "LongSlow": (12, 125, 8),
}


def durations(sf, khz, cr):
    """Whole-ms TX credits for 16–255 bytes, 16-symbol preamble, CRC and explicit header."""
    symbol_us = (1000 << sf) // khz
    step = 4 * (sf - 2 * (symbol_us >= 16000))
    return {(symbol_us * (113 + 4 * cr * ((8 * n - 4 * sf + 44 + step - 1) // step))) // 4000
            for n in range(16, 256)}


def compatible(frames, windows):
    """Count exact fits. Each duty increment can contain several frames."""
    # Bit j of sums[k] means a total of j ms is attainable using exactly k frames.
    # Limit this optional calculation on malformed or unusually busy snapshots.
    # Never return a score computed on a truncated set of intervals.
    max_n = max(n for n, _, _ in windows)
    max_ms = max(max(ds) for _, _, ds in windows)
    shortest, longest = min(frames), max(frames)
    if max_n > 2000 or (max_n + 1) * (max_ms + 1) > 64_000_000:
        raise ValueError("TX fit exceeds the analysis budget")
    mask = (1 << (1 + max_ms)) - 1
    sums = [1]
    for _ in range(max_n):
        bits = 0
        for ms in frames:
            bits |= sums[-1] << ms
        sums.append(bits & mask)
    fits = 0
    for n, _, deltas in windows:
        if not shortest * n <= sum(deltas) <= longest * n:
            continue
        counts = 1  # Start with zero frames.
        for ms in deltas:
            if not ms:
                continue
            # Combine count possibilities across all increments, retaining totals <= n.
            new = 0
            for k in range((ms + longest - 1) // longest, min(n, ms // shortest) + 1):
                if (sums[k] >> ms) & 1:
                    new |= counts << k
            counts = new & ((1 << (n + 1)) - 1)
            if not counts:
                break
        fits += (counts >> n) & 1
    return fits


def first_hour(series, intervals):
    # Firmware 2.7.25 src/airtime.cpp divides by 3,600 s even before the first
    # hour ends. Then older TX buckets expire, invalidating simple differences.
    times = [t for t, row in series.items() if "airUtilTx" in row]
    windows = []
    seconds = 0
    for lo, hi, elapsed, d in intervals:
        if series[hi]["uptimeSeconds"] >= 3600 or not all("airUtilTx" in series[t] for t in (lo, hi)):
            continue
        selected = times[bisect_left(times, lo):bisect_right(times, hi)]
        tx = [round(36000 * series[t]["airUtilTx"]) for t in selected]
        changes = [b - a for a, b in pairwise(tx)]
        if min(changes) < 0:
            return {"unavailable": "TX credit decreased before hour rollover"}
        if not d["numPacketsTx"] and not any(changes):
            continue  # A silent interval cannot discriminate any modem.
        seconds += elapsed
        windows.append((d["numPacketsTx"], d["numTxRelay"], changes))
    if not windows:
        return None
    total = sum(sum(ds) for _, _, ds in windows)
    n_orig = sum(n - r for n, r, ds in windows)
    result = {
        "intervals": len(windows),
        "seconds": seconds,
        "tx": sum(n for n, _, _ in windows),
        "relays": sum(r for _, r, _ in windows),
        "txMs": total,
        "positiveIncrements": sum(sum(d > 0 for d in ds) for _, _, ds in windows),
        "relayOnlyIntervals": sum(n == r and n > 0 for n, r, _ in windows),
        "txMsInRelayOnlyIntervals": sum(sum(ds) for n, r, ds in windows if n == r and n > 0),
    }
    if total == 0:
        return result
    try:
        fit = {k: compatible(durations(*p), windows) for k, p in PRESETS.items()}
        result["nominalCompatibleIntervals"] = fit
        result["customSF8At125kHz"] = compatible(durations(8, 125, 5), windows)
        result["customSF10At500kHz"] = compatible(durations(10, 500, 5), windows)
        if fit["MediumFast"] == len(windows):
            mf = durations(*PRESETS["MediumFast"])
            result["relayTxPctBoundsIfMediumFast"] = [
                round(100 * max(0, 1 - n_orig * duration / total), 2) for duration in (max(mf), min(mf))
            ]
    except ValueError:
        result["unavailable"] = "TX fit exceeds the analysis budget"
    return result


def integer(value):
    if not isinstance(value, (int, float)) or not 0 <= value < 2**32 or value != int(value):
        raise ValueError("Expected unsigned device counters")
    return int(value)


def aggregate(db):
    # Receipt time avoids depending on each originating device's clock.
    def rows(table, columns, condition="", parameters=()):
        sql = f"SELECT {columns} FROM {table} WHERE createdAt>=? AND createdAt<? {condition}"
        return db.execute(sql, (START, END, *parameters))

    sources = rows("telemetry", "DISTINCT sourceId,nodeNum", "AND telemetryType='numTxRelay' LIMIT 2").fetchall()
    if len(sources) != 1 or sources[0][1] is None:
        raise ValueError("Expected one local observer with forwarding counters")
    source, observer = sources[0]
    snapshots = defaultdict(dict)
    meters, duty, remote = [], [], defaultdict(list)
    for t, k, v, n in rows("telemetry", "createdAt,telemetryType,value,nodeNum",
                           "AND sourceId IS ? AND (nodeNum=? OR telemetryType='channelUtilization')"
                           " AND telemetryType IN ('numPacketsRx','numPacketsRxBad','numRxDupe','numPacketsTx',"
                           "'numTxRelay','numTxRelayCanceled','uptimeSeconds','airUtilTx','channelUtilization')",
                           (source, observer)):
        if not isinstance(t, int) or not isinstance(v, (float, int)) or not isfinite(v):
            raise ValueError("Expected numeric local times and counters")
        if n != observer:
            if n is not None:
                remote[n].append((t, v))
            continue
        if k == "channelUtilization":
            meters.append((t, v))
            continue
        if k == "airUtilTx":
            if not 0 <= v <= 100:
                raise ValueError("Invalid local TX duty")
            duty.append((t, v))
        else:
            v = integer(v)
        if snapshots[t].setdefault(k, v) != v:
            raise ValueError("Conflicting counters at one sample time")
    series = dict(sorted(snapshots.items()))
    complete = [(t, row) for t, row in series.items() if all(k in row for k in (*COUNTERS, "uptimeSeconds"))]
    intervals = []
    for (lo, a), (hi, b) in pairwise(complete):
        elapsed = b["uptimeSeconds"] - a["uptimeSeconds"]
        d = {k: b[k] - a[k] for k in COUNTERS}
        if not (300 <= elapsed <= 1500 and abs(elapsed - (hi - lo) / 1000) < 60 and min(d.values()) >= 0):
            continue
        if d["numPacketsTx"] < d["numTxRelay"] or d["numPacketsRx"] < d["numPacketsRxBad"]:
            raise ValueError("Inconsistent forwarded or received packet counts")
        intervals.append((lo, hi, elapsed, d))
    starts = [lo for lo, _, _, _ in intervals]

    def covered(t):
        i = bisect_right(starts, t) - 1
        return i >= 0 and t < intervals[i][1]

    seconds = sum(s for _, _, s, _ in intervals)
    if not seconds:
        raise ValueError("No valid adjacent counter intervals")
    sums = {k: sum(diff[k] for _, _, _, diff in intervals) for k in COUNTERS}
    sums["goodRx"] = sums["numPacketsRx"] - sums["numPacketsRxBad"]
    relay, tx, canceled = (sums[k] for k in ("numTxRelay", "numPacketsTx", "numTxRelayCanceled"))
    obs = [v for t, v in meters if covered(t)]
    tx_duty = [v for t, v in duty if covered(t)]
    peers = [[v for t, v in data if covered(t)] for data in remote.values()]
    peer_medians = [median(v) for v in peers if v]
    texts = reactions = reduced = 0
    for t, reaction, forwarded in rows(
        "messages", "createdAt,emoji IS NOT NULL,hopStart>hopLimit",
        "AND sourceId IS ? AND portnum=1 AND rxRssi<0 AND viaMqtt=0 AND coalesce(viaStoreForward,0)=0", (source,)
    ):
        if covered(t):
            texts += not reaction
            reactions += reaction
            reduced += not reaction and forwarded == 1

    # Count distinct incoming metadata records, without reading position values.
    def record_count(kind):
        return len({(n, p) for t, n, p in rows(
            "telemetry", "createdAt,nodeNum,packetId",
            "AND sourceId IS ? AND telemetryType=? AND packetId IS NOT NULL AND nodeNum<>?",
            (source, kind, observer)
        ) if covered(t)})

    return {
        "completeReadings": len(complete), "intervals": len(intervals), "seconds": seconds,
        "counts": sums, "perMinute": {k: round(v * 60 / seconds, 3) for k, v in sums.items()},
        "relayPctOfTxCount": round(100 * relay / tx, 3) if tx else None,
        "canceledPctOfRelayPlusCanceled": round(100 * canceled / (relay + canceled), 3) if relay + canceled else None,
        "observerSamples": len(obs), "observerMedianPct": round(median(obs), 2) if obs else None,
        "observerMedianDutyPct": round(median(tx_duty), 2) if tx_duty else None,
        "reporters": len(peer_medians), "remoteMedianOfMediansPct": round(median(peer_medians), 2) if peer_medians else None,
        "visibleIncoming": {"texts": texts, "reactions": reactions, "textsWithReducedHopBudget": reduced,
                            "positions": record_count("latitude"), "deviceReports": record_count("channelUtilization"),
                            "environmentReports": record_count("temperature"), "hopRecords": record_count("messageHops")},
        "beforeHourRollover": first_hour(series, intervals),
    }


def read_snapshot(path):
    path = Path(path).resolve()
    if not path.is_file():
        raise ValueError("Pass an existing checkpointed SQLite snapshot")
    for suffix in ("-wal", "-journal"):
        journal = Path(str(path) + suffix)
        if journal.exists() and journal.stat().st_size:
            raise ValueError("Use an offline checkpointed copy with no pending journal")
    db = sqlite3.connect(path.as_uri() + "?mode=ro&immutable=1", uri=True)
    try:
        db.execute("PRAGMA trusted_schema=off")
        db.execute("PRAGMA query_only=on")
        db.execute("PRAGMA temp_store=memory")
        return aggregate(db)
    finally:
        db.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Pass a read-only, offline MeshMonitor SQLite snapshot path")
    try:
        print(json.dumps(read_snapshot(sys.argv[1]), indent=2))
    except (ValueError, OSError, sqlite3.Error):
        raise SystemExit("Unable to read an offline snapshot with valid counters from one observer") from None
