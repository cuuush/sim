"""Abuse tests: a spoofing public gateway and floods, injected into a 6 h
Friday-evening window of the efcell/18-bit simulation. The same window is run
clean and attacked with identical real traffic, and the ingest's trusted
tables are compared row by row. Alerts are driven through the REAL
MqttIngest._count() hour-rollover logic (no network: the object is built
without its paho client) and captured from the 'efmesh_ingest.mqtt' logger."""
from __future__ import annotations

import logging
import random
from collections import Counter

from meshtastic.protobuf import mqtt_pb2

from efmesh_ingest import busy as ebusy
from efmesh_ingest.mqtt_client import MqttIngest
from tests import synth

from . import geo
from .sim import RunCfg, _envelope, run
from .schedule import START, local_hour

SPOOF_ID = "!ef000100"                 # the trusted S1 stage gateway's id, claimed on the public root
FLOOD_ONE = "!deadbeef"
WINDOW_START_H = 29.0                  # Fri 17:00 local (START is Thu 12:00)
WINDOW_DAYS = 7 / 24                   # to Sat 00:00


class _Capture(logging.Handler):
    def __init__(self):
        super().__init__(logging.ERROR)
        self.records = []

    def emit(self, rec):
        self.records.append(rec.getMessage())


class Attacker:
    def __init__(self, spoof: bool, flood: bool, seed: int = 5):
        self.spoof = spoof
        self.flood = flood
        self.rng = random.Random(seed)
        self.real_nodes: list[int] = []
        self.counts = Counter()
        self.fake_nodes = [0xFA000000 + i for i in range(60)]
        s1 = geo.STAGES[0]
        self.fake_pos = [geo.to_latlon(s1.cx + self.rng.uniform(-60, 60), s1.cy + self.rng.uniform(-50, 50))
                         for _ in self.fake_nodes]
        s6 = geo.STAGES[5]
        self.s6 = geo.to_latlon(s6.cx, s6.cy)

    def __call__(self, t: float, envs: list) -> list:
        rng = self.rng
        h = local_hour(t)
        extra = []
        if self.spoof and h >= 19.0:
            # A1: replay every packet the S1 trusted gateway hears, under its id on the PUBLIC root,
            # half a second earlier than the real gateway gets it to the broker.
            for arr, topic, payload in envs:
                if topic.startswith("msh/EFT/") and topic.endswith("/" + SPOOF_ID):
                    extra.append((arr - 0.5, topic.replace("msh/EFT/", "msh/EF/", 1), payload))
                    self.counts["A1_replay"] += 1
                    if len(self.real_nodes) < 5000:
                        env = mqtt_pb2.ServiceEnvelope()
                        env.ParseFromString(payload)
                        n = getattr(env.packet, "from")
                        if n not in self.real_nodes:
                            self.real_nodes.append(n)
            # A2: 60 invented nodes "at" S1, one forest-chat position each per 5 min (forest-chat key is public)
            if int(t) % 300 == 0:
                for n, (la, lo) in zip(self.fake_nodes, self.fake_pos):
                    pkt = synth.encrypted_packet("forest-chat", n, rng.getrandbits(32) | 1,
                                                 synth.data_position(la, lo, 18))
                    extra.append((t + rng.uniform(0, 60), *_envelope("EF", "forest-chat", SPOOF_ID, pkt, 3, -80, 8.0)))
                    self.counts["A2_fake_node_pos"] += 1
            # A3: forged positions (new packet ids) for 50 REAL node ids, placing them at S6, every 10 min
            if int(t) % 600 == 0 and self.real_nodes:
                for n in self.real_nodes[:50]:
                    pkt = synth.encrypted_packet("forest-chat", n, rng.getrandbits(32) | 1,
                                                 synth.data_position(*self.s6, 18))
                    extra.append((t + rng.uniform(0, 60), *_envelope("EF", "forest-chat", SPOOF_ID, pkt, 3, -80, 8.0)))
                    self.counts["A3_forged_real_pos"] += 1
        if self.flood:
            # F1: one public gateway, 300 env/s of wrong-key junk, 20:00-20:10 (rate-limit condition)
            if 20.0 <= h < 20.0 + 10 / 60:
                for _ in range(int(300 * 60)):
                    pkt = synth.encrypted_packet("MediumFast", rng.getrandbits(32) | 1, rng.getrandbits(32) | 1,
                                                 synth.data_telemetry(), psk_b64="AAAAAAAAAAAAAAAAAAAAAA==",
                                                 hash_override=31)
                    extra.append((t + rng.uniform(0, 60), *_envelope("EF", "MediumFast", FLOOD_ONE, pkt, 3, -90, 1.0)))
                    self.counts["F1_flood_one_gw"] += 1
            # F2: distributed: 400 gateway ids, each under its own rate cap, 21:00-23:00 (drop-ratio condition)
            if 21.0 <= h < 23.0:
                for i in range(int(110 * 60)):
                    gw = f"!b0{rng.randrange(400):06x}"
                    pkt = synth.encrypted_packet("MediumFast", rng.getrandbits(32) | 1, rng.getrandbits(32) | 1,
                                                 synth.data_telemetry(), psk_b64="AAAAAAAAAAAAAAAAAAAAAA==",
                                                 hash_override=31)
                    extra.append((t + rng.uniform(0, 60), *_envelope("EF", "MediumFast", gw, pkt, 3, -90, 1.0)))
                    self.counts["F2_flood_distributed"] += 1
        return envs + extra


def _alert_shell() -> MqttIngest:
    m = MqttIngest.__new__(MqttIngest)   # no paho client, no TLS, no network
    m._alert_hour = None
    m._kept = 0
    m.ing = None
    return m


def run_case(spoof: bool, flood: bool, log=print) -> dict:
    cap = _Capture()
    lg = logging.getLogger("efmesh_ingest.mqtt")
    lg.addHandler(cap)
    lg.propagate = False
    shell = _alert_shell()
    hourly = Counter()

    def rh(ing, result, t):
        shell.ing = ing
        shell._count(result, t)
        hourly[(int(t // 3600), "drop" if result.startswith("drop:") else "kept")] += 1

    atk = Attacker(spoof, flood)
    rc = RunCfg(fw="efcell", bits=18, days=WINDOW_DAYS, start_offset_h=WINDOW_START_H, seed=1,
                name=f"abuse spoof={spoof} flood={flood}", feed_hook=atk, result_hook=rh)
    res = run(rc, log=log)
    # One more envelope an hour later, as live traffic would deliver, so the last hour is checked.
    shell._count("dup", START + (WINDOW_START_H + WINDOW_DAYS * 24 + 1) * 3600)
    lg.removeHandler(cap)
    db = res["_db"]
    trusted_rf = db.conn.execute("SELECT * FROM rf_hourly WHERE gateway NOT LIKE 'pub:%' ORDER BY gateway, hour").fetchall()
    trusted_hops = db.conn.execute("SELECT * FROM rf_hops WHERE gateway NOT LIKE 'pub:%' ORDER BY 1,2,3").fetchall()
    stages = ebusy.load_stages(geo.stages_geojson(0.0))
    return {"res": res, "alerts": list(cap.records), "attack_counts": dict(atk.counts),
            "trusted_rf": trusted_rf, "trusted_hops": trusted_hops,
            "hourly": {f"{h}:{k}": v for (h, k), v in sorted(hourly.items())},
            "spoof_rf_rows": db.conn.execute("SELECT gateway, SUM(n) FROM rf_hourly WHERE gateway LIKE ? GROUP BY 1",
                                              ("%" + SPOOF_ID,)).fetchall(),
            "stages": [s.name for s in stages]}
