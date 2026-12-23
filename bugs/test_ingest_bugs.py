"""Failing test cases for efmesh-ingest issues found by the simulation.
These are EXPECTED TO FAIL against efmesh-ingest a0ebf34 (not fixed here, by
instruction). Run:  ./sim.sh -m pytest -q bugs     (see REPORT.md, "Bugs found")"""
import json
import logging

from efmesh_ingest import alerts, busy
from efmesh_ingest.config import Config
from efmesh_ingest.ingest import Ingestor
from efmesh_ingest.mqtt_client import MqttIngest
from efmesh_ingest.storage import Storage
from tests import synth

T0 = 1_782_400_000.0
STAGE = {"type": "FeatureCollection", "features": [{
    "type": "Feature", "properties": {"name": "S (fake)", "gateways": ["!ca000001"]},
    "geometry": {"type": "Polygon", "coordinates": [[[-86.351, 43.509], [-86.349, 43.509],
                                                     [-86.349, 43.511], [-86.351, 43.511], [-86.351, 43.509]]]}}]}


def _trusted(tb):
    t, b = tb
    return t.replace("msh/EF/", "msh/EFT/", 1), b


def test_bug1_public_copy_arriving_first_hides_node_from_trusted_rf_count():
    """The stage gateway (trusted root) hears the node, but a public-root copy of
    the SAME packet (a phone proxy, or a spoofer replaying under any id) reached
    the broker first. nodes.last_gateway records only the first copy, so the
    trusted RF cross-check (busy.rf_counts) loses the node. A spoofer can do this
    to every node a trusted gateway hears: trusted stats are NOT isolated."""
    db = Storage(); ing = Ingestor(db, Config())
    pkt = synth.encrypted_packet("MediumFast", 0x42, 7, synth.data_telemetry())
    ing.ingest(*synth.envelope("MediumFast", "!ca000001", pkt), T0)        # public copy first
    ing.ingest(*_trusted(synth.envelope("MediumFast", "!ca000001", pkt)), T0 + 0.5)  # trusted copy
    ing.flush()
    stages = busy.load_stages(STAGE)
    assert busy.rf_counts(db, stages, T0 + 60, 900)["S (fake)"] == 1


def test_bug1b_forged_new_packet_via_public_gateway_moves_last_gateway():
    """Same root cause with a forged packet: channel keys are published, so a
    public gateway can mint a new packet id for a real node; that resets
    last_gateway to 'pub:...' and the trusted RF count drops the node."""
    db = Storage(); ing = Ingestor(db, Config())
    ing.ingest(*_trusted(synth.msg("MediumFast", 0x42, 7, synth.data_telemetry(), gateway="!ca000001")), T0)
    ing.ingest(*synth.msg("MediumFast", 0x42, 8, synth.data_telemetry(), gateway="!0badbad0"), T0 + 1)
    ing.flush()
    stages = busy.load_stages(STAGE)
    assert busy.rf_counts(db, stages, T0 + 60, 900)["S (fake)"] == 1


def test_bug2_public_busy_level_accepts_positions_from_any_gateway():
    """60 invented node ids with forest-chat positions inside the stage, all
    from ONE public gateway, turn an empty stage "Busy". The public feed has
    no trust or per-gateway weighting for positions (design gap; the plan says
    spoofed ids can't pollute stage stats)."""
    cfg = Config(laplace_b=0)
    db = Storage(); ing = Ingestor(db, cfg)
    for i in range(60):
        ing.ingest(*synth.msg("forest-chat", 0xFA000000 + i, 1 + i, synth.data_position(43.510, -86.350, 18),
                              gateway="!0badbad0"), T0 + i)
    ing.flush()
    out = json.loads(busy.Publisher(cfg).busy_json(db, busy.load_stages(STAGE), T0 + 120))
    assert out["stages"][0]["level"] == "Quiet"


def test_bug3_drop_ratio_alert_counts_duplicate_copies_as_kept():
    """MqttIngest._count() counts 'dup' results as kept. With every node a
    gateway each packet arrives ~25-30 times, so junk must outnumber all the
    duplicate copies before the 50 % drop-ratio alert fires. Here 600 real
    packets (x30 copies) and 5,000 junk envelopes: 89 % of unique traffic is junk,
    yet no alert."""
    db = Storage(); ing = Ingestor(db, Config())
    m = MqttIngest.__new__(MqttIngest); m.ing = ing; m._alert_hour = None; m._kept = 0
    msgs = []
    lg = logging.getLogger("efmesh_ingest.mqtt")
    h = logging.Handler(); h.emit = lambda r: msgs.append(r.getMessage()); lg.addHandler(h)
    t = 3600 * 500_000.0
    for i in range(600):
        pkt = synth.encrypted_packet("MediumFast", 0x100 + i, 1 + i, synth.data_telemetry())
        for g in range(30):
            topic, b = synth.envelope("MediumFast", f"!ca0000{g:02x}", pkt)
            m._count(ing.ingest(*_trusted((topic, b)), t + i), t + i)
    for i in range(5000):
        pkt = synth.encrypted_packet("MediumFast", 0x9000 + i, 1 + i, synth.data_telemetry(),
                                     psk_b64="AAAAAAAAAAAAAAAAAAAAAA==", hash_override=31)
        topic, b = synth.envelope("MediumFast", f"!b0{i % 400:06x}", pkt)
        m._count(ing.ingest(topic, b, t + 1000 + i * 0.1), t + 1000 + i * 0.1)
    m._count("dup", t + 3600)            # next hour: triggers the check
    lg.removeHandler(h)
    assert any("drop ratio" in x for x in msgs), msgs
