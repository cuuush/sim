"""Model unit tests:  ./sim.sh -m pytest -q tests"""
import math
from types import SimpleNamespace

from efsim import firmware as fwm
from efsim import geo
from efsim.radio import HopModel, airtime


def test_airtime_matches_semtech_reference():
    # Semtech LoRa calculator: SF7, BW125, CR4/5, 8-symbol preamble, 20-byte payload -> 56.58 ms
    assert abs(airtime(20, sf=7, bw=125e3, preamble=8) - 0.05658) < 1e-4
    # MediumFast, 50-byte PL: 20.25 + 68 symbols of 2.048 ms
    assert abs(airtime(50) - 88.25 * 0.002048) < 1e-9


def test_airtime_grows_in_5_symbol_steps():
    a = [airtime(pl) for pl in range(10, 120)]
    steps = {round((b - c) / 0.002048, 6) for b, c in zip(a[1:], a[:-1])}
    assert steps <= {0.0, 5.0}


def test_cell_size_at_ef():
    ns, ew = geo.cell_size_m(18)
    assert 181 < ns < 183 and 131 < ew < 134


def _pr(squad=True, x=0.0, y=0.0):
    return SimpleNamespace(idx=1, node=0x1234, on=True, squad=squad, x=x, y=y)


def _run(fw, pr, minutes, move=None, **kw):
    f = fwm.Firmware(fw, 18, seed=3, **kw)
    fwm.RATE.update({k: 0.0 for k in fwm.RATE})          # no texts in these tests
    out = []
    t = 0.0
    for m in range(minutes):
        if move:
            move(pr, m)
        out += [e for e in f.events(pr, t, 60.0) if e[1] == "pos_fc"]
        t += 60
    return out


def test_stock_squad_node_sends_no_public_position():
    assert _run("stock", _pr(), 600) == []


def test_ef15_copy_every_15_min_when_stationary():
    n = len(_run("ef15", _pr(), 600))
    assert 38 <= n <= 41         # primary every 900 s, copy each time the 15 min lock has passed


def test_efcell_stationary_sends_keepalive_only():
    n = len(_run("efcell", _pr(), 600))
    assert 4 <= n <= 6           # first copy + one per 2 h


def test_efcell_moving_sends_on_cell_change_but_not_faster_than_15_min():
    def walk(pr, m):
        pr.x = m * 72.0           # 1.2 m/s east: a new 132 m cell every ~2 min
    ev = _run("efcell", _pr(), 120, walk)
    gaps = [b[0] - a[0] for a, b in zip(ev, ev[1:])]
    assert len(ev) >= 7 and min(gaps) >= fwm.SEC_MIN_S


def test_no_squad_node_puts_full_cadence_on_forest_chat():
    ev = _run("efcell", _pr(squad=False), 600, stationary_floor=False)
    assert 39 <= len(ev) <= 41   # every 900 s


def test_no_squad_stationary_node_holds_6h_on_28():
    ev = _run("efcell", _pr(squad=False), 600)
    assert len(ev) == 2          # boot send, then held 6 h 06 m in the same cell


def test_congestion_coefficient_matches_firmware_formula():
    assert fwm.congestion_coef(40, True) == 1.0
    assert abs(fwm.congestion_coef(120, False) - (1 + 80 * 0.02048)) < 1e-9
    assert abs(fwm.congestion_coef(120, True) - (1 + 80 * 0.08192)) < 1e-9


def test_util_gate_holds_position_and_telemetry():
    f = fwm.Firmware("efcell", 18, seed=3)
    pr = _pr()
    ev = []
    for m in range(120):
        ev += f.events(pr, m * 60.0, 60.0, util=0.30)
    assert not [e for e in ev if e[1] in ("pos_sq", "pos_fc", "tel")]


def test_hop_model_three_waves_max():
    h = HopModel(500, 1000, 3)
    h.set_occupancy({(i, 0) for i in range(-6, 7)})
    r = h.reach((0, 0))
    assert max(w for _, w in r) == 3 and len(r) == 7
    h.set_occupancy({(0, 0), (2, 0)})             # gap: (1, 0) empty, nothing relays
    assert h.reach((0, 0)) == [((0, 0), 0)]


def test_stage_geojson_is_labelled_fake():
    gj = geo.stages_geojson()
    assert "FAKE" in gj["name"] and all(f["properties"]["fake"] for f in gj["features"])


def test_proposed_sec_timer_sends_copy_every_30_min_when_stationary(monkeypatch):
    monkeypatch.setattr(fwm, "SEC_TIMER_S", 1800)
    n = len(_run("efcell", _pr(), 600))
    assert 19 <= n <= 22         # one per 30 min, independent of the (scaled) primary
