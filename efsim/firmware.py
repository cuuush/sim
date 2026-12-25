"""Per-node firmware behaviour (PLAN F1, F6, F10, F13, F15), as packet events.

Scenarios (fw):
  stock  : periodic + smart position only to the FIRST/most precise position
           channel (F1). Squad nodes send no public position at all.
  ef15   : EF patch, secondary forest-chat copy every round (>= 15 min apart), moved or not.
  efcell : EF patch as committed (ef27 cf1f92e): secondary copy only when the cell AT
           forest-chat's precision changed, or a 2 h keepalive; at most one round per 15 min.
           Evaluated only when the primary position is sent (sendSecondaryPositions is
           called from the primary send path).

Common to all: position_broadcast_secs 900, smart position (100 m, 30 s minimum;
F6: honoured because squad/forest-chat are not default channels), device
telemetry every 1800 s and nodeinfo every 3 h on the primary (MediumFast),
text traffic as Poisson rates, EVENT_MODE hop cap 3 (hop_start = 3).
"""
from __future__ import annotations

import math
import random
from dataclasses import dataclass

from meshtastic.protobuf import mesh_pb2, portnums_pb2, telemetry_pb2

from . import geo
from .radio import BW, HEADER, SF
from .schedule import local_hour

POS_INTERVAL = 900
TELEMETRY_S = 1800
NODEINFO_S = 3 * 3600
SEC_MIN_S = 900


@dataclass(frozen=True)
class Settings:
    """Per-run settings. Defaults reproduce the original efcell scenario."""
    smart_min_s: float = 30
    smart_min_m: float = 100.0
    sec_keepalive_s: float = 7200
    sec_timer_s: float | None = None  # proposed forced timer
    sec_own: bool = False             # EF27 checks for a change or keepalive on its own tick
    hop_limit: int = 3

    def __post_init__(self):
        if not 0 <= self.hop_limit <= 7:
            raise ValueError("hop limit must be 0..7")
        if self.smart_min_s < 0 or self.smart_min_m < 0 or self.sec_keepalive_s <= 0:
            raise ValueError("invalid smart position thresholds or keepalive")
        if self.sec_timer_s is not None and self.sec_timer_s <= 0:
            raise ValueError("secondary timer must be positive")


# Poisson text rates per awake node-hour (guesses).
RATE = {"txt_fc": 0.15, "txt_mf": 0.10, "txt_sq": 0.40, "dm": 0.15}

UPLINK_CH = {"pos_fc": "forest-chat", "tel": "MediumFast", "ni": "MediumFast",
             "txt_fc": "forest-chat", "txt_mf": "MediumFast"}


def truncate(v_i: int, bits: int) -> int:
    """firmware truncateCoordinate(): keep the top `bits` bits (no centre offset)."""
    if bits >= 32:
        return v_i
    mask = (0xFFFFFFFF << (32 - bits)) & 0xFFFFFFFF
    u = (v_i & 0xFFFFFFFF) & mask
    return u - (1 << 32) if u & 0x80000000 else u


def ll_i(x: float, y: float) -> tuple[int, int]:
    la, lo = geo.to_latlon(x, y)
    return round(la * 1e7), round(lo * 1e7)


# ---- real protobuf sizes (Data, before encryption; CTR keeps the length)
def _pos_data(bits: int) -> mesh_pb2.Data:
    lat, lon = ll_i(123.0, 456.0)
    p = mesh_pb2.Position(latitude_i=truncate(lat, bits), longitude_i=truncate(lon, bits), altitude=252,
                          time=1_782_400_000, location_source=1, precision_bits=bits, sats_in_view=9)
    return mesh_pb2.Data(portnum=portnums_pb2.POSITION_APP, payload=p.SerializeToString(), bitfield=1)


def _tel_data() -> mesh_pb2.Data:
    t = telemetry_pb2.Telemetry(time=1_782_400_000, device_metrics=telemetry_pb2.DeviceMetrics(
        battery_level=87, voltage=4.05, channel_utilization=12.5, air_util_tx=1.2, uptime_seconds=123456))
    return mesh_pb2.Data(portnum=portnums_pb2.TELEMETRY_APP, payload=t.SerializeToString(), bitfield=1)


def _ni_data(node: int) -> mesh_pb2.Data:
    u = mesh_pb2.User(id=f"!{node:08x}", long_name="Forest Fairy 42", short_name="FF42",
                      hw_model=43, public_key=bytes(32))
    return mesh_pb2.Data(portnum=portnums_pb2.NODEINFO_APP, payload=u.SerializeToString(), bitfield=1)


def _txt_data(n: int) -> mesh_pb2.Data:
    return mesh_pb2.Data(portnum=portnums_pb2.TEXT_MESSAGE_APP, payload=b"x" * n, bitfield=1)


def _ack_data() -> mesh_pb2.Data:
    r = mesh_pb2.Routing(error_reason=0)
    return mesh_pb2.Data(portnum=portnums_pb2.ROUTING_APP, payload=r.SerializeToString(),
                         request_id=0x7FFFFFFF, bitfield=1)


def size_table() -> dict[str, int]:
    """On-air LoRa payload length (PL) per packet kind."""
    txt = HEADER + len(_txt_data(38).SerializeToString())          # mean 38-character message
    return {
        "pos_sq": HEADER + len(_pos_data(32).SerializeToString()),
        "pos_fc": HEADER + len(_pos_data(18).SerializeToString()),
        "tel": HEADER + len(_tel_data().SerializeToString()),
        "ni": HEADER + len(_ni_data(0xA1B2C3D4).SerializeToString()),
        "txt_fc": txt, "txt_mf": txt, "txt_sq": txt,
        "dm": txt + 12,
        "ack": HEADER + len(_ack_data().SerializeToString()) + 12,
    }


@dataclass
class FwState:
    last_pos_t: float = -1e12
    last_pos_x: float = 0.0
    last_pos_y: float = 0.0
    last_pos_cell: tuple = (None, None)
    last_tel: float = -1e12
    next_ni: float = 0.0
    sec_last_round: float = -1e12
    sec_last_t: float = -1e12
    sec_cell: tuple = (None, None)
    was_on: bool = False


def congestion_coef(online: int, event_mode: bool, sf: int = SF, bw: float = BW) -> float:
    """Default::congestionScalingCoefficient (firmware master 7e9e4b7, Default.h):
    1 + (online - 40) * 2^SF / (BW_kHz * d), d = 100, or 25 with USERPREFS_EVENT_MODE.
    MediumFast: 0.02048 per node over 40, 0.08192 in event mode."""
    if online <= 40:
        return 1.0
    return 1.0 + (online - 40) * ((1 << sf) / (bw / 1000 * (25 if event_mode else 100)))


STATIONARY_FLOOR_S = 6 * 3600 + 6 * 60    # default_position_stationary_broadcast_secs (2.8)
POLITE_UTIL = 0.25                        # isTxAllowedChannelUtil(polite): position, telemetry
MAX_UTIL = 0.40                           # isTxAllowedChannelUtil(false): nodeinfo


class Firmware:
    """fw: stock | ef15 | efcell.  event_mode: USERPREFS_EVENT_MODE congestion factor.
    stationary_floor: 2.8 sender floor (6 h 06 m) when the FIRST position channel is coarse and
    the node is still in the same cell. scale: congestion scaling on/off. gate: channel-util gates."""

    def __init__(self, fw: str, bits: int, seed: int = 11, t_start: float | None = None,
                 event_mode: bool = True, stationary_floor: bool = True, scale: bool = True, gate: bool = True,
                 settings: Settings = Settings(), sf: int = SF, bw: float = BW, generate_texts: bool = True):
        assert fw in ("stock", "ef15", "efcell")
        self.settings = settings
        self.sf = sf
        self.bw = bw
        self.generate_texts = generate_texts
        self.t_start = t_start
        self.fw = fw
        self.bits = bits
        self.event_mode = event_mode
        self.stationary_floor = stationary_floor
        self.scale = scale
        self.gate = gate
        self.rng = random.Random(seed)
        self.state: dict[int, FwState] = {}
        self.skipped = {"pos": 0, "tel": 0, "ni": 0}

    def events(self, pr, t: float, dt: float, util: float = 0.0, online: int = 0) -> list[tuple]:
        """Packets this node sends in (t, t+dt]. Each event: (t_send, kind, x, y, cell)
        where cell = (lat_trunc, lon_trunc) at the packet's precision for positions.
        util: channel utilisation the node measured over the last minute; online: nodes
        it counts as online (capped by its node DB size)."""
        if not pr.on:
            self.state.pop(pr.idx, None)
            return []
        st = self.state.get(pr.idx)
        if st is None:
            st = self.state[pr.idx] = FwState()
        rng = self.rng
        out = []
        coef = congestion_coef(min(online, getattr(pr, "db_cap", 120)), self.event_mode, self.sf, self.bw) if self.scale else 1.0
        polite_ok = (not self.gate) or util < POLITE_UTIL
        ni_ok = (not self.gate) or util < MAX_UTIL
        if not st.was_on:
            st.was_on = True
            # nodeinfo at boot; when the whole sim starts at once, spread the boots over
            # 15 min (a real crowd doesn't power on in the same minute)
            warm = self.t_start is not None and t - self.t_start < 900
            st.next_ni = t + rng.uniform(0, 900 if warm else dt)
            st.last_tel = t - rng.uniform(0, TELEMETRY_S)
            st.last_pos_t = t - rng.uniform(0, POS_INTERVAL)
            st.last_pos_x, st.last_pos_y = pr.x, pr.y
            if self.settings.sec_own:
                # a reboot clears the secondary state (secondaryLastMs = 0, cell unknown): it sends at
                # once. At the sim's warm start, use a random phase instead of a site-wide boot burst.
                if warm:
                    la0, lo0 = ll_i(pr.x, pr.y)
                    st.sec_cell = (truncate(la0, self.bits), truncate(lo0, self.bits))
                    st.sec_last_t = st.sec_last_round = t - rng.uniform(0, self.settings.sec_keepalive_s)
                else:
                    st.sec_cell, st.sec_last_t, st.sec_last_round = (None, None), -1e12, -1e12
        lat, lon = ll_i(pr.x, pr.y)
        # ---- position: smart or periodic, to the primary (most precise) channel
        prim_bits = 32 if pr.squad else self.bits
        cell_now = (truncate(lat, prim_bits), truncate(lon, prim_bits))
        interval = POS_INTERVAL * coef
        if self.stationary_floor and prim_bits < 32 and cell_now == st.last_pos_cell:
            interval = max(interval, STATIONARY_FLOOR_S)
        moved = math.hypot(pr.x - st.last_pos_x, pr.y - st.last_pos_y)
        ts = None
        if st.last_pos_t + interval <= t + dt:
            ts = max(t, st.last_pos_t + interval)
        elif moved >= self.settings.smart_min_m and t + dt - st.last_pos_t >= self.settings.smart_min_s:
            ts = max(t + rng.uniform(0, dt), st.last_pos_t + self.settings.smart_min_s)
        if ts is not None and not polite_ok:
            self.skipped["pos"] += 1             # a policy skip leaves lastGpsSend alone: retried next tick
            ts = None
        if ts is not None:
            st.last_pos_t = ts
            st.last_pos_x, st.last_pos_y = pr.x, pr.y
            st.last_pos_cell = cell_now
            if pr.squad:
                out.append((ts, "pos_sq", pr.x, pr.y, (lat, lon)))
                if self.fw != "stock":
                    self._secondary(st, ts, pr, lat, lon, out)
            else:
                # forest-chat is the only position channel: full cadence there
                out.append((ts, "pos_fc", pr.x, pr.y, (truncate(lat, self.bits), truncate(lon, self.bits))))
        if self.settings.sec_timer_s and st.sec_last_t < -1e11:
            st.sec_last_t = t - rng.uniform(0, self.settings.sec_timer_s)   # random phase, no boot burst
        if (self.settings.sec_timer_s and pr.squad and self.fw != "stock" and polite_ok
                and t + dt - st.sec_last_t >= self.settings.sec_timer_s):
            self._secondary(st, max(t, st.sec_last_t + self.settings.sec_timer_s), pr, lat, lon, out, force=True)
        if self.settings.sec_own and pr.squad and self.fw == "efcell" and polite_ok:
            self._secondary(st, t + rng.uniform(0, dt), pr, lat, lon, out)
        # ---- telemetry (scaled, polite-gated) / nodeinfo (3 h, unscaled, gated at 40 %)
        if st.last_tel + TELEMETRY_S * coef <= t + dt:
            if polite_ok:
                ts = max(t, st.last_tel + TELEMETRY_S * coef)
                out.append((ts, "tel", pr.x, pr.y, None))
                st.last_tel = ts
            else:
                self.skipped["tel"] += 1
        if st.next_ni <= t + dt:
            if ni_ok:
                out.append((max(t, st.next_ni), "ni", pr.x, pr.y, None))
                st.next_ni += NODEINFO_S
            else:
                self.skipped["ni"] += 1
        # The packet model supplies its own independent demand and ACKs.
        if not self.generate_texts:
            return out
        # ---- texts (never gated)
        h = local_hour(t)
        awake = 1.0 if (h >= 10 or h < 3) else 0.2
        for kind, rate in RATE.items():
            lam = rate * awake * dt / 3600.0
            if rng.random() < lam:
                out.append((t + rng.uniform(0, dt), kind, pr.x, pr.y, None))
                if kind == "dm":
                    out.append((t + rng.uniform(0, dt), "ack", pr.x, pr.y, None))
        return out

    def _secondary(self, st: FwState, ts: float, pr, lat: int, lon: int, out: list, force: bool = False) -> None:
        if ts - st.sec_last_round < SEC_MIN_S:
            return
        cell = (truncate(lat, self.bits), truncate(lon, self.bits))
        if self.fw == "efcell" and not force:
            moved = cell != st.sec_cell
            keep = (ts - st.sec_last_t) >= self.settings.sec_keepalive_s
            if not (moved or keep):
                return
        out.append((ts, "pos_fc", pr.x, pr.y, cell))
        st.sec_cell = cell
        st.sec_last_t = ts
        st.sec_last_round = ts
