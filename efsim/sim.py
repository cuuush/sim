"""Main simulation loop: crowd -> firmware packets -> airtime + hop model ->
(optionally) encrypted MQTT envelopes -> the REAL efmesh_ingest Ingestor ->
public busy JSON, compared with ground truth."""
from __future__ import annotations

import json
import math
import random
import time
from collections import Counter, defaultdict
from dataclasses import asdict, dataclass, field

from meshtastic.protobuf import mesh_pb2, mqtt_pb2, portnums_pb2, telemetry_pb2

from . import firmware as fwm
from . import geo
from .crowd import Crowd, Params
from .radio import AirtimeAccumulator, HopModel, airtime
from .schedule import END, START, Timetable, build, local_hour


@dataclass
class RunCfg:
    fw: str = "efcell"
    bits: int = 18
    settings: fwm.Settings = field(default_factory=fwm.Settings)
    cold_start: bool = False
    pipeline: bool = True
    variants: bool = False          # extra presence windows / padded polygons (main run only)
    tm: bool | None = None          # 2.8 Traffic Management relay dedup of unchanged positions (None: on for EF builds)
    event_mode: bool | None = None  # USERPREFS_EVENT_MODE congestion factor (None: on for EF builds)
    stationary_floor: bool | None = None  # 2.8 6 h 06 m sender floor (None: on for EF builds)
    scale: bool = True              # congestion scaling of position/telemetry intervals
    gate: bool = True               # channel-util gates (25 % polite, 40 % nodeinfo)
    r_node: float = 500.0
    r_gw: float = 1000.0
    rho: float = 1.0
    k_proxy: int = 3                # proxy copies actually fed to ingest per packet (rest counted)
    dt: float = 60.0
    days: float = 4.0
    start_offset_h: float = 0.0
    seed: int = 1
    crowd: Params = field(default_factory=Params)
    pad_m: float = 60.0
    alt_window_s: float = 2100.0
    noise_seed: int = 99
    name: str = ""
    xstage: bool = False            # record which stage each counted node really stood at (confusion)
    feed_hook: object = None        # abuse.py: callable(t, envs) -> envs (adds attacker envelopes)
    result_hook: object = None      # abuse.py: callable(ingestor, result, arrival_t) per envelope


def _envelope(root: str, channel: str, gw: str, pkt: mesh_pb2.MeshPacket, hop_limit: int,
              rssi: int, snr: float) -> tuple[str, bytes]:
    """Same as tests/synth.envelope, plus hop_limit and a chosen root."""
    p = mesh_pb2.MeshPacket()
    p.CopyFrom(pkt)
    p.hop_limit = hop_limit
    p.rx_rssi = rssi
    p.rx_snr = snr
    env = mqtt_pb2.ServiceEnvelope(packet=p, channel_id=channel, gateway_id=gw)
    return f"msh/{root}/2/e/{channel}/{gw}", env.SerializeToString()


def _data(kind: str, pr, ev_cell, bits: int, rng: random.Random) -> mesh_pb2.Data:
    bf = 0 if pr.optout else 1
    if kind == "pos_fc":
        from efmesh_ingest.position import coarsen_i
        la, lo = ev_cell
        pos = mesh_pb2.Position(latitude_i=coarsen_i(la, bits), longitude_i=coarsen_i(lo, bits),
                                altitude=252, time=1_782_400_000, location_source=1,
                                precision_bits=bits, sats_in_view=9)
        return mesh_pb2.Data(portnum=portnums_pb2.POSITION_APP, payload=pos.SerializeToString(), bitfield=bf)
    if kind == "tel":
        t = telemetry_pb2.Telemetry(time=1_782_400_000, device_metrics=telemetry_pb2.DeviceMetrics(
            battery_level=max(1, int(100 * pr.batt_h / pr.cap_h)), voltage=3.9, channel_utilization=10.0,
            air_util_tx=1.0, uptime_seconds=3600))
        return mesh_pb2.Data(portnum=portnums_pb2.TELEMETRY_APP, payload=t.SerializeToString(), bitfield=bf)
    if kind == "ni":
        u = mesh_pb2.User(id=f"!{pr.node:08x}", long_name="Forest Fairy", short_name="FF",
                          hw_model=43, public_key=bytes(32))
        return mesh_pb2.Data(portnum=portnums_pb2.NODEINFO_APP, payload=u.SerializeToString(), bitfield=bf)
    n = max(3, int(rng.expovariate(1 / 38)))
    return mesh_pb2.Data(portnum=portnums_pb2.TEXT_MESSAGE_APP, payload=b"x" * min(n, 200), bitfield=bf)


def truth_counts(crowd: Crowd) -> dict[str, dict[str, int]]:
    out = {}
    for s in geo.STAGES:
        a = on = vis = 0
        for pr in crowd.people:
            if pr.present and s.contains(pr.x, pr.y):
                a += 1
                if pr.on:
                    on += 1
                    if not pr.optout:
                        vis += 1
        out[s.name] = {"all": a, "on": on, "visible": vis}
    return out


def _xstage_tally(ing, stages, now: float, window_s: float, by_node: dict, xconf: dict) -> None:
    """Join simulated people in memory only. Ingest rotates pseudonyms at 06:00."""
    from efmesh_ingest.busy import assign_stage

    if hasattr(ing, "day_keys"):
        people = {pseud: pr for node, pr in by_node.items() for pseud in ing.day_keys.lookup(node)}
        column = "pseud"
    else:  # pre-rotation ingest used by the original report
        people = by_node
        column = "node"
    rows = ing.db.conn.execute(
        f"SELECT {column}, cell_lat_i, cell_lon_i, cell_bits FROM nodes "
        "WHERE last_trusted_heard >= ? AND cell_lat_i IS NOT NULL", (now - window_s,))
    for key, lat_i, lon_i, bits in rows:
        best = assign_stage(stages, lat_i, lon_i, bits)
        if best is None:
            continue
        pr = people[key]
        true = next((g.name for g in geo.STAGES if pr.present and g.contains(pr.x, pr.y)), "outside")
        xconf[best.name][true] += 1


def run(rc: RunCfg, log=print) -> dict:
    t_wall = time.time()
    rng = random.Random(rc.seed * 1000 + 17)
    tt = Timetable(build())
    rc.crowd.seed = rc.seed
    crowd = Crowd(rc.crowd, tt)
    t0 = START + rc.start_offset_h * 3600
    t_end = min(END, t0 + rc.days * 86400)
    if not START <= t0 < t_end or rc.dt <= 0:
        raise ValueError("expected a nonempty interval within the festival and a positive time step")
    if not rc.cold_start:
        crowd.warm_up(t0, rc.dt)
    ef = rc.fw != "stock"
    for k in ("tm", "event_mode", "stationary_floor"):
        if getattr(rc, k) is None:
            setattr(rc, k, ef)
    fw = fwm.Firmware(rc.fw, rc.bits, seed=rc.seed + 5, t_start=t0, settings=rc.settings,
                      event_mode=rc.event_mode, stationary_floor=rc.stationary_floor, scale=rc.scale, gate=rc.gate)
    step_air_prev: dict = {}
    util_trace = []
    sizes = fwm.size_table()
    air_s = {k: airtime(v) for k, v in sizes.items()}
    hop = HopModel(rc.r_node, rc.r_gw, rc.settings.hop_limit, rc.rho)
    acc = AirtimeAccumulator(900, 250.0)
    zg = hop.zones
    gws = geo.GATEWAYS

    # static: which trusted gateways hear a transmitter in each relay zone
    zone_gws: dict = {}

    def gws_for(z):
        v = zone_gws.get(z)
        if v is None:
            cx, cy = zg.centre(z)
            v = zone_gws[z] = [i for i, g in enumerate(gws) if math.hypot(g.x - cx, g.y - cy) <= rc.r_gw]
        return v

    ing = None
    if rc.pipeline:
        from efmesh_ingest import busy as ebusy
        from efmesh_ingest.config import Config
        from efmesh_ingest.ingest import Ingestor
        from efmesh_ingest.storage import Storage
        from tests import synth

        cfg = Config()
        stages_tight = ebusy.load_stages(geo.stages_geojson(0.0))
        stages_pad = ebusy.load_stages(geo.stages_geojson(rc.pad_m))
        db = Storage(":memory:")
        ing = Ingestor(db, cfg, batch_size=20000)
        pub = ebusy.Publisher(cfg, random.Random(rc.noise_seed))
        pending = []
    series = []
    by_node = {pr.node: pr for pr in crowd.people}
    xconf: dict = defaultdict(Counter)
    kinds = Counter()
    env_stats = Counter()
    util_prev: dict = {}
    cur_bin = None
    tm_last: dict = {}
    t = t0
    next_tick = t0
    nsteps = 0
    while t < t_end:
        dt = min(rc.dt, t_end - t)
        crowd.step(t, dt)
        b = int(t // 900)
        if b != cur_bin:
            # utilisation of the finished bin at each relay zone centre (for the loss model)
            if cur_bin is not None:
                pts = {z: zg.centre(z) for z in hop._occ | {zg.key(g.x, g.y) for g in gws}}
                util_prev = acc.utilisation(cur_bin, pts, rc.r_node)
            cur_bin = b
        occ = set()
        proxies = defaultdict(list)
        for pr in crowd.people:
            if pr.on:
                z = zg.key(pr.x, pr.y)
                occ.add(z)
                if crowd.proxy_online(pr, t):
                    proxies[z].append(pr)
        hop.set_occupancy(occ)
        n_on = sum(1 for pr in crowd.people if pr.on)
        # channel utilisation each zone measured over the last step (firmware: last minute)
        zutil = {}
        for z in occ:
            a = step_air_prev.get(z, 0.0)
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                a += step_air_prev.get((z[0] + dx, z[1] + dy), 0.0)
            zutil[z] = min(1.0, a / rc.dt)
        if zutil:
            util_trace.append((t, max(zutil.values()), sum(zutil.values()) / len(zutil)))
        step_air = defaultdict(float)
        envs = []
        deliver_cache = {}
        for pr in crowd.people:
            for ts, kind, x, y, cell in fw.events(pr, t, dt, zutil.get(zg.key(pr.x, pr.y), 0.0), n_on):
                kinds[kind] += 1
                a = air_s[kind]
                z0 = zg.key(x, y)
                reach = hop.reach(z0)
                acc.add(ts, x, y, a, kind)
                step_air[z0] += a
                relay = True
                if rc.tm and kind in ("pos_fc", "pos_sq"):
                    key = (pr.idx, kind)
                    last = tm_last.get(key)
                    tm_cell = cell
                    if last and last[0] == tm_cell and ts - last[1] < 6 * 3600:
                        relay = False
                    else:
                        tm_last[key] = (tm_cell, ts)
                if relay:
                    for zz, wave in reach[1:]:
                        cx, cy = zg.centre(zz)
                        acc.add(ts, cx, cy, a * rc.rho, kind + "~relay", rc.rho)
                        step_air[zz] += a * rc.rho
                if not rc.pipeline or kind not in fwm.UPLINK_CH:
                    continue
                # ---------------- uplink: which gateways deliver a copy, at what hop
                dk = z0 if relay else (z0, "norelay")
                dl = deliver_cache.get(dk)
                if dl is None:
                    src = reach if relay else reach[:1]
                    tg: dict[int, list] = {}
                    for zz, wave in src:
                        for gi in gws_for(zz):
                            e = tg.get(gi)
                            if e is None:
                                tg[gi] = [wave, 1]
                            else:
                                e[0] = min(e[0], wave)
                                e[1] += 1
                    pz = []
                    for zz, wave in src:
                        for dz in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)):
                            n = (zz[0] + dz[0], zz[1] + dz[1])
                            for q in proxies.get(n, ()):
                                pz.append((q, wave))
                    dl = deliver_cache[dk] = (tg, pz)
                tg, pz = dl
                ch = fwm.UPLINK_CH[kind]
                pid = rng.getrandbits(32) or 1
                pkt = synth.encrypted_packet(ch, pr.node, pid, _data(kind, pr, cell, rc.bits, rng))
                pkt.hop_start = rc.settings.hop_limit
                for gi, (wave, ncov) in tg.items():
                    g = gws[gi]
                    u = util_prev.get(zg.key(g.x, g.y), 0.0)
                    s = math.exp(-2.0 * u)
                    if rng.random() > 1 - (1 - s) ** ncov:
                        env_stats["lost_trusted"] += 1
                        continue
                    d = math.hypot(g.x - x, g.y - y)
                    rssi = int(max(-125, min(-40, -60 - 30 * math.log10(max(d, 10) / 10))))
                    snr = round(max(-15.0, min(12.0, (rssi + 120) / 4)), 2)
                    arr = ts + rng.uniform(0.2, 1.0) + wave * rng.uniform(0.3, 1.2)
                    envs.append((arr, *_envelope("EFT", ch, g.gid, pkt, rc.settings.hop_limit - wave, rssi, snr)))
                    env_stats["trusted"] += 1
                # phone proxies: count all, feed k_proxy of them (dedupe makes the rest identical dups)
                seen_q = {}
                for q, wave in pz:
                    if q.idx not in seen_q or wave < seen_q[q.idx][1]:
                        seen_q[q.idx] = (q, wave)
                if pr.idx not in seen_q and crowd.proxy_online(pr, t):
                    seen_q[pr.idx] = (pr, 0)         # its own phone uplinks its own packet
                env_stats["proxy_all"] += len(seen_q)
                chosen = list(seen_q.values())
                if len(chosen) > rc.k_proxy:
                    chosen = rng.sample(chosen, rc.k_proxy)
                for q, wave in chosen:
                    arr = ts + rng.uniform(0.5, 4.0) + wave * rng.uniform(0.3, 1.2)
                    envs.append((arr, *_envelope("EF", ch, f"!{q.node:08x}", pkt, rc.settings.hop_limit - wave,
                                                 -100, 2.0)))
                    env_stats["proxy_fed"] += 1
        step_air_prev = step_air
        if rc.pipeline:
            if rc.feed_hook is not None:
                envs = rc.feed_hook(t, envs)
            # A copy crossing a minute boundary must wait for its actual arrival.
            envs.extend(pending)
            pending = []
            envs.sort(key=lambda e: e[0])
            rh = rc.result_hook
            for arr, topic, payload in envs:
                if arr > t + dt:
                    pending.append((arr, topic, payload))
                    continue
                r = ing.ingest(topic, payload, arr)
                if rh is not None:
                    rh(ing, r, arr)
        t += dt
        nsteps += 1
        # ---------------- publish tick + ground truth
        h = local_hour(t)
        if t >= next_tick:
            day_part = (h >= 12 or h < 3)
            next_tick = t + (300 if day_part else 1800)
            row = {"t": t, "truth": truth_counts(crowd)}
            if rc.pipeline:
                if hasattr(ing, "advance"):
                    ing.advance(t)
                ing.flush()
                pj = json.loads(pub.busy_json(db, stages_tight, t))
                bi = pub.busy_index(db, stages_tight, t)        # same noise (cached per window)
                row["public"] = {s["stage"]: s["level"] for s in pj["stages"]}
                row["raw_level"] = {s["stage"]: s["level"] for s in bi["stages"]}
                pres = ebusy.present_nodes(db, stages_tight, t, cfg.presence_window_s)
                if rc.xstage and (h >= 12 or h < 3):
                    _xstage_tally(ing, stages_tight, t, cfg.presence_window_s, by_node, xconf)
                row["present"] = {k: len(v) for k, v in pres.items()}
                row["rf"] = ebusy.rf_counts(db, stages_tight, t, cfg.presence_window_s)
                if rc.variants:
                    for tag, st, w in (("present_w35", stages_tight, 2100), ("present_w60", stages_tight, 3600),
                                       ("present_w120", stages_tight, 7200), ("present_pad", stages_pad, 900),
                                       ("present_pad_w60", stages_pad, 3600), ("present_pad_w120", stages_pad, 7200)):
                        pv = ebusy.present_nodes(db, st, t, w)
                        row[tag] = {k: len(v) for k, v in pv.items()}
            series.append(row)
        if nsteps % 360 == 0:
            log(f"[{rc.name}] {(t - t0) / 3600:.0f} h sim, wall {time.time() - t_wall:.0f} s, "
                f"pkts {sum(kinds.values())}, env {env_stats['trusted'] + env_stats['proxy_fed']}")
    if rc.pipeline:
        ing.flush()
    # ---------------- airtime per named area, per 15-min bin
    points = {s.name: (s.cx, s.cy) for s in geo.STAGES}
    points.update({c.name: (c.cx, c.cy) for c in geo.CAMPS})
    points.update({w.name: (w.cx, w.cy) for w in geo.WANDER})
    util = {}
    for bb in range(int(t0 // 900), math.ceil(t_end / 900)):
        duration = min(t_end, (bb + 1) * 900) - max(t0, bb * 900)
        values = acc.utilisation(bb, points, rc.r_node)
        util[bb * 900] = {k: v * (900 / duration) for k, v in values.items()}
    # site grid at the peak bin, for the heat map
    peak_bin = max(util, key=lambda k: max(util[k].values())) // 900
    x0, y0, x1, y1 = geo.bounds()
    grid_pts = {}
    step = 250.0
    yy = y0
    while yy <= y1:
        xx = x0
        while xx <= x1:
            grid_pts[f"{xx:.0f},{yy:.0f}"] = (xx, yy)
            xx += step
        yy += step
    heat = acc.utilisation(peak_bin, grid_pts, rc.r_node)
    duration = min(t_end, (peak_bin + 1) * 900) - max(t0, peak_bin * 900)
    heat = {k: v * (900 / duration) for k, v in heat.items()}
    res = {
        "cfg": {k: v for k, v in asdict(rc).items() if k not in ("feed_hook", "result_hook")},
        "sizes_pl": sizes,
        "airtime_s": air_s,
        "packets_by_kind": dict(kinds),
        "airtime_by_kind_s": dict(acc.by_kind),
        "tx_by_kind": dict(acc.by_kind_n),
        "util": util,
        "heat_peak_bin": peak_bin * 900,
        "heat": heat,
        "series": series,
        "env_stats": dict(env_stats),
        "fw_skipped": dict(fw.skipped),
        "util_trace": util_trace[::5],
        "ingest_stats": dict(ing.stats) if ing else {},
        "wall_s": round(time.time() - t_wall, 1),
    }
    if rc.xstage:
        res["xstage"] = {k: dict(v) for k, v in xconf.items()}
    if rc.pipeline:
        res["drops"] = db.conn.execute("SELECT reason, SUM(n) FROM drops GROUP BY reason").fetchall()
        res["rf_hourly_gateways"] = db.conn.execute(
            "SELECT COUNT(DISTINCT gateway), SUM(n) FROM rf_hourly").fetchone()
        res["nodes_rows"] = db.conn.execute("SELECT COUNT(*) FROM nodes").fetchone()[0]
        res["_db"] = db
        res["_ing"] = ing
    return res
