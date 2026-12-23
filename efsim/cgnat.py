"""Several honest gateways behind ONE public IPv4 (Starlink / carrier CGNAT)
against the per-IP limits in efmesh-broker deploy/nftables-efmesh.nft
(read 2026-12-22; not edited):

  new_conn:    ct count over 20 per IP -> drop SYN (no ban)        [checked first]
               limit rate over 10/minute burst 30 (new-state pkts) -> BAN 1 h
  established: limit rate over 51200 B/s burst 204800 B             -> throttle (drop)
               limit rate over 200 pkt/s burst 400                  -> throttle (drop)
  throttle:    limit rate over 30/minute burst 100 (throttled pkts) -> BAN 1 h

A per-second replica of those rules (token buckets, nft `limit ... over`
semantics: a packet "matches over" when the bucket has no token left). Offered
traffic comes from the simulation: per-gateway envelope rates measured in a
peak window (measure_rates). TCP is simplified: one client->broker packet per
MQTT publish (worst case, no Nagle coalescing), ~210 bytes each on the wire
(IP+TCP 40, TLS record 29, MQTT fixed+topic ~45, ServiceEnvelope ~95); a dropped
data packet is retransmitted after 1 s (adds to the next second); MQTT PINGREQ
every keepalive. A dropped SYN is retried at 1, 3, 7, 15, 31 s (Linux-like) and
then the client waits its reconnect back-off. Stale conntrack entries from a
connection that died without FIN (network flap) stay counted until the broker
drops the session (1.5 x keepalive) and sends RST.
"""
from __future__ import annotations

import random
from collections import defaultdict
from dataclasses import dataclass, field

ENV_BYTES = 210
SYN_RETRY = (1, 3, 7, 15, 31)


class Bucket:
    def __init__(self, rate_per_s: float, burst: float):
        self.rate, self.burst, self.tokens, self.t = rate_per_s, burst, burst, 0.0

    def over(self, t: float, cost: float = 1.0) -> bool:
        self.tokens = min(self.burst, self.tokens + (t - self.t) * self.rate)
        self.t = t
        if self.tokens >= cost:
            self.tokens -= cost
            return False
        return True


@dataclass
class Limits:
    max_conn: int = 20
    newconn_per_min: float = 10
    newconn_burst: float = 30
    bytes_per_s: float = 51200
    bytes_burst: float = 204800
    pkts_per_s: float = 200
    pkts_burst: float = 400
    excess_per_min: float = 30
    excess_burst: float = 100
    ban_s: float = 3600


@dataclass
class Gw:
    gid: int
    rate: list            # envelopes per second, by second of the window (cycled)
    phone: bool
    keepalive: float
    flap_mean_s: float    # mean time between network flaps / app backgrounding (phones); 0 = never
    backoff: float        # reconnect back-off after SYN retries are exhausted
    state: str = "down"   # down | syn | up
    next_try: float = 0.0
    syn_i: int = 0
    next_flap: float = 1e18
    backlog: float = 0.0
    sent: int = 0
    lost: int = 0
    up_s: int = 0


@dataclass
class Result:
    banned_at: float | None = None
    ban_reason: str = ""
    conncap_drops: int = 0
    throttle_drops: int = 0
    envelopes_offered: int = 0
    envelopes_delivered: int = 0
    max_conns: int = 0
    gw_up_frac: list = field(default_factory=list)
    peak_pps: float = 0.0
    peak_bps: float = 0.0


def simulate(gws: list[Gw], lim: Limits, duration_s: int = 3600, outage_at=None,
             outage_s: float = 120, seed: int = 3) -> Result:
    """outage_at: None, a start second, or a list of start seconds (each lasting outage_s)."""
    outages = [] if outage_at is None else ([outage_at] if isinstance(outage_at, (int, float)) else list(outage_at))
    rng = random.Random(seed)
    newconn = Bucket(lim.newconn_per_min / 60, lim.newconn_burst)
    byt = Bucket(lim.bytes_per_s, lim.bytes_burst)
    pkt = Bucket(lim.pkts_per_s, lim.pkts_burst)
    exc = Bucket(lim.excess_per_min / 60, lim.excess_burst)
    stale: list[float] = []          # expiry times of half-dead conntrack entries
    res = Result()
    banned_until = -1.0
    for g in gws:
        g.next_try = rng.uniform(0, 5)          # all start within 5 s (e.g. after an outage/boot)
        if g.flap_mean_s:
            g.next_flap = rng.expovariate(1 / g.flap_mean_s)
    for s in range(duration_s):
        t = float(s)
        cur = next((o for o in outages if o <= t < o + outage_s), None)
        out = cur is not None
        stale = [x for x in stale if x > t]
        up = [g for g in gws if g.state == "up"]
        # --- link outage (Starlink drop): every session dies without FIN
        if out:
            for g in up:
                g.state = "down"
                stale.append(t + 1.5 * g.keepalive)
                g.next_try = cur + outage_s + rng.uniform(0, 3)
            up = []
        # --- phone flaps
        for g in up:
            if g.phone and t >= g.next_flap:
                g.state = "down"
                stale.append(t + 1.5 * g.keepalive)    # old socket never FIN'd
                g.next_try = t + rng.uniform(1, 10)
                g.next_flap = t + rng.expovariate(1 / g.flap_mean_s)
        # --- connection attempts (SYNs)
        for g in gws:
            if g.state == "up" or t < g.next_try or out:
                continue
            banned = t < banned_until
            conns = sum(1 for x in gws if x.state == "up") + len(stale)
            ok = False
            if banned:
                pass
            elif conns >= lim.max_conn:
                res.conncap_drops += 1
            elif newconn.over(t):
                banned_until = t + lim.ban_s
                if res.banned_at is None:
                    res.banned_at, res.ban_reason = t, "connrate"
            else:
                ok = True
            if ok:
                g.state, g.syn_i = "up", 0
            else:
                if g.syn_i < len(SYN_RETRY):
                    g.next_try = t + SYN_RETRY[g.syn_i] - (SYN_RETRY[g.syn_i - 1] if g.syn_i else 0)
                    g.syn_i += 1
                else:
                    g.syn_i = 0
                    g.next_try = t + g.backoff * rng.uniform(0.8, 1.2)
        res.max_conns = max(res.max_conns, sum(1 for x in gws if x.state == "up") + len(stale))
        # --- established traffic
        pps = bps = 0.0
        for g in gws:
            r = g.rate[s % len(g.rate)]
            if g.state != "up":
                res.envelopes_offered += int(r)
                g.lost += int(r)
                continue
            g.up_s += 1
            n = int(r) + (1 if rng.random() < r - int(r) else 0)
            res.envelopes_offered += n
            n_send = n + int(g.backlog)
            g.backlog = 0
            if s % int(g.keepalive) == 0:
                n_send += 1                                   # PINGREQ
            delivered = 0
            for _ in range(n_send):
                pps += 1
                bps += ENV_BYTES
                if t < banned_until:
                    continue
                if byt.over(t + rng.random() * 0.999, ENV_BYTES) or pkt.over(t + rng.random() * 0.999):
                    res.throttle_drops += 1
                    g.backlog += 1                            # TCP retransmit next second
                    if exc.over(t) and res.banned_at is None:
                        banned_until = t + lim.ban_s
                        res.banned_at, res.ban_reason = t, "flood (throttle excess)"
                else:
                    delivered += 1
            res.envelopes_delivered += min(delivered, n)
            g.sent += min(delivered, n)
        if t < banned_until:
            for g in gws:
                if g.state == "up":
                    g.state = "down"; g.next_try = t + g.backoff
        res.peak_pps = max(res.peak_pps, pps)
        res.peak_bps = max(res.peak_bps, bps)
    res.gw_up_frac = [round(g.up_s / duration_s, 3) for g in gws]
    return res


def measure_rates(start_offset_h: float = 58.0, hours: float = 1.0, log=print) -> dict:
    """Run the efcell/18 sim over a peak window (default Sat 22:00-23:00 local, after a
    1 h warm-up) and count envelopes per trusted gateway per second. A phone proxy hears
    about what a node hears; the trusted-gateway series is used for phones too (upper bound)."""
    from .schedule import START
    from .sim import RunCfg, run
    per = defaultdict(lambda: defaultdict(int))
    count_from = START + start_offset_h * 3600

    def hook(t, envs):
        if t >= count_from:
            for arr, topic, _ in envs:
                if topic.startswith("msh/EFT/"):
                    per[topic.rsplit("/", 1)[1]][int(arr - count_from)] += 1
        return envs

    rc = RunCfg(fw="efcell", bits=18, days=(hours + 1.0) / 24, start_offset_h=start_offset_h - 1.0,
                name="cgnat-rates", feed_hook=hook)
    run(rc, log=log)
    secs = int(hours * 3600)
    return {g: [d.get(i, 0) for i in range(secs)] for g, d in per.items()}
