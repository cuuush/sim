"""Synthetic checks. Run python3 -B scripts/test_observer_relays.py."""

import json
from pathlib import Path
import sqlite3
import tempfile
import unittest

if __package__:
    from . import observer_relays as study
else:
    import observer_relays as study


class RelayAudit(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "simulated test.db"
        self.db = sqlite3.connect(self.path)
        self.addCleanup(self.db.close)
        # No text, keys, position values or contact names required.
        self.db.executescript("""
            CREATE TABLE telemetry (createdAt, sourceId, nodeNum, telemetryType, value, packetId);
            CREATE TABLE messages (createdAt, sourceId, portnum, rxRssi, emoji, hopStart, hopLimit,
                                   viaMqtt, viaStoreForward);
        """)

    def metric(self, second, kind, value, node=1, packet=None):
        self.db.execute("INSERT INTO telemetry VALUES (?, 'fake-source', ?, ?, ?, ?)",
                        (study.START + second * 1000, node, kind, value, packet))

    def sample(self, second, uptime, count, relays, ms):
        self.metric(second, "uptimeSeconds", uptime)
        self.metric(second, "airUtilTx", ms / 36000)
        for k, value in zip(study.COUNTERS, [count * 10, count, count * 2, count, relays, count * 3]):
            self.metric(second, k, value)

    def test_aggregate_counters_and_visibility(self):
        # Deliberately out of insertion order. One reset, one clock jump.
        self.sample(900, 1000, 9, 7, 1041)
        self.sample(0, 100, 5, 4, 400)
        self.sample(990, 20, 1, 1, 100)
        self.sample(1890, 3500, 2, 2, 300)
        self.metric(10, "channelUtilization", 11)
        self.metric(20, "channelUtilization", 17)
        self.metric(900, "channelUtilization", 80)  # End is exclusive.
        self.metric(30, "channelUtilization", 32, 2, 100)
        self.metric(35, "channelUtilization", 22, 3, 101)
        self.metric(35, "latitude", None, 2, 102)
        self.metric(45, "latitude", None, 2, 102)
        self.metric(50, "latitude", None, 2)
        self.db.executemany("INSERT INTO messages VALUES (?, 'fake-source',1,-90,?,3,2,?,?)", [
            (study.START + 1, None, 0, 0), (study.START + 2, 1, 0, 0),
            (study.START + 3, None, 1, 0), (study.START + 4, None, 0, 1),
            (study.START + 900000, None, 0, 0),
        ])
        self.db.commit()
        before = self.path.read_bytes()
        result = study.read_snapshot(self.path)
        self.assertEqual(before, self.path.read_bytes())
        self.assertNotIn("fake-source", json.dumps(result))
        self.assertEqual(result["intervals"], 1)
        self.assertEqual(result["seconds"], 900)
        self.assertEqual(result["counts"]["goodRx"], 36)
        self.assertEqual(result["relayPctOfTxCount"], 75)
        self.assertEqual(result["canceledPctOfRelayPlusCanceled"], 80)
        self.assertEqual(result["observerMedianPct"], 14)
        self.assertEqual(result["remoteMedianOfMediansPct"], 27)
        self.assertEqual(result["visibleIncoming"]["texts"], 1)
        self.assertEqual(result["visibleIncoming"]["reactions"], 1)
        self.assertEqual(result["visibleIncoming"]["positions"], 1)
        self.assertEqual(result["visibleIncoming"]["deviceReports"], 2)

    def test_counter_fit_is_not_unique_proof(self):
        self.sample(0, 50, 1, 1, 201)
        self.metric(60, "airUtilTx", 402 / 36000)
        self.sample(900, 950, 4, 4, 804)
        self.sample(2100, 2150, 4, 4, 804)  # Silence does not identify a preset.
        self.sample(3550, 3600, 8, 8, 520)  # Bucket expiration makes subtraction invalid.
        self.db.commit()
        fit = study.read_snapshot(self.path)["beforeHourRollover"]
        self.assertEqual(fit["intervals"], 1)
        self.assertEqual(fit["relayOnlyIntervals"], 1)
        self.assertEqual(fit["txMsInRelayOnlyIntervals"], 603)
        self.assertEqual(fit["relayTxPctBoundsIfMediumFast"], [100, 100])
        self.assertEqual(fit["nominalCompatibleIntervals"]["MediumFast"], 1)
        self.assertEqual(fit["nominalCompatibleIntervals"]["ShortTurbo"], 0)
        self.assertEqual(fit["customSF8At125kHz"], 1)
        self.assertEqual(fit["customSF10At500kHz"], 1)
        self.assertEqual(study.compatible({90, 150}, [(2, 1, [120, 120])]), 0)
        self.assertEqual(study.compatible({90, 150}, [(2, 1, [240])]), 1)

    def test_safe_database_rejection(self):
        with self.assertRaises(ValueError):
            study.read_snapshot(self.path)
        self.sample(0, 100, 3, 2, 200)
        self.sample(600, 700, 5, 4, 600)
        self.metric(123, "numTxRelay", 25, node=2)
        self.db.commit()
        with self.assertRaisesRegex(ValueError, "one local observer"):
            study.read_snapshot(self.path)
        Path(str(self.path) + "-wal").write_bytes(b"uncommitted")
        with self.assertRaisesRegex(ValueError, "offline"):
            study.read_snapshot(self.path)
        unknown = self.path.with_name("missing.sqlite")
        with self.assertRaises(ValueError):
            study.read_snapshot(unknown)
        self.assertFalse(unknown.exists())

    def test_large_or_invalid_counts_do_not_allocate_unbounded_memory(self):
        with self.assertRaisesRegex(ValueError, "budget"):
            study.compatible({40}, [(2**30, 10, [50])])
        with self.assertRaisesRegex(ValueError, "budget"):
            study.compatible({40}, [(2, 1, [2**40])])
        self.sample(0, 10, 1, 0, 200)
        self.sample(600, 610, 2, 2, 400)
        self.db.commit()
        with self.assertRaisesRegex(ValueError, "Inconsistent"):
            study.read_snapshot(self.path)


if __name__ == "__main__":
    unittest.main()
