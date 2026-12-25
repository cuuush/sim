"""Regression tests for the grid model and the optional public ingest checkout."""
from dataclasses import asdict

import pytest

from efsim.crowd import Crowd, Params
from efsim.firmware import Settings
from efsim.schedule import START, Timetable, build
from efsim.sim import RunCfg, run


def test_crowd_start_offset_matches_continuous_battery_and_location():
    params = Params(n_nodes=8, lost_per_day=0)
    tt = Timetable(build())
    late, continuous = Crowd(params, tt), Crowd(params, tt)
    late.warm_up(START + 48 * 3600)
    for t in range(START, START + 48 * 3600, 60):
        continuous.step(t, 60)
    assert late.people == continuous.people
    assert any(p.batt_h < p.cap_h for p in late.people)


def test_empty_run_and_config_roundtrip():
    params = Params(n_nodes=1, late_arrival_frac=1)
    custom = Settings(smart_min_s=300, smart_min_m=200, hop_limit=2, sec_own=True)
    res = run(RunCfg(pipeline=False, days=1/48, crowd=params, settings=custom))
    assert res["cfg"]["settings"] == asdict(custom)
    assert len(res["util"]) == 2
    assert all(not any(v.values()) for v in res["util"].values())
    assert RunCfg().settings.hop_limit == 3


def test_cross_stage_current_schema_and_chronological_delivery():
    pytest.importorskip("efmesh_ingest")
    from meshtastic.protobuf import mqtt_pb2

    received = []

    def verify(ing, result, arrival):
        received.append(arrival)

    def inspect(t, envs):
        for _, _, raw in envs:
            pkt = mqtt_pb2.ServiceEnvelope.FromString(raw).packet
            assert pkt.hop_start == 2
            assert pkt.hop_limit <= pkt.hop_start
        return envs

    cfg = RunCfg(days=1/48, start_offset_h=58, xstage=True, crowd=Params(n_nodes=60),
                 settings=Settings(hop_limit=2, sec_own=True, sec_keepalive_s=1800),
                 feed_hook=inspect, result_hook=verify)
    res = run(cfg)
    assert received and received == sorted(received)
    assert max(received) <= START + 58.5 * 3600
    totals = {s: sum(row.values()) for s, row in res["xstage"].items()}
    assert sum(totals.values()) > 0
    for stage in res["series"][0]["truth"]:
        assert totals.get(stage, 0) == sum(row["present"][stage] for row in res["series"])
