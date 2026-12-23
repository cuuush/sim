from efsim.cgnat import Bucket, Gw, Limits, simulate


def test_bucket_burst_then_rate():
    b = Bucket(10 / 60, 30)
    assert sum(not b.over(0.0) for _ in range(40)) == 30      # burst
    assert not b.over(6.0) and b.over(6.0)                     # one token per 6 s


def _gws(n, rate=0.5, phone=False, flap=0):
    return [Gw(i, [rate] * 60, phone, keepalive=30, flap_mean_s=flap, backoff=15) for i in range(n)]


def test_conncap_holds_extra_gateways_out_without_ban():
    r = simulate(_gws(30), Limits(), 600)
    assert r.max_conns == 20 and r.banned_at is None
    assert sum(1 for f in r.gw_up_frac if f == 0) == 10


def test_under_cap_all_connect():
    r = simulate(_gws(15), Limits(), 600)
    assert r.conncap_drops == 0 and min(r.gw_up_frac) > 0.95


def test_connrate_ban_when_reconnects_exceed_rate_under_cap():
    # 18 phones flapping every ~30 s: >10 new connections/min with the cap not reached
    r = simulate(_gws(18, phone=True, flap=30), Limits(), 1800)
    assert r.ban_reason == "connrate"


def test_packet_rate_throttle_and_flood_ban():
    r = simulate(_gws(5, rate=100), Limits(), 120)              # 500 pkt/s from one IP
    assert r.throttle_drops > 0 and r.ban_reason.startswith("flood")
