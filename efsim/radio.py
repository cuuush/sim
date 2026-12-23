"""LoRa airtime (MediumFast) and a simple managed-flood hop model.

Airtime (Semtech SX127x/SX126x datasheet, AN1200.13):

    T_sym      = 2^SF / BW
    T_preamble = (n_preamble + 4.25) * T_sym
    n_payload  = 8 + max(ceil((8*PL - 4*SF + 28 + 16*CRC - 20*IH) / (4*(SF - 2*DE))) * (CR + 4), 0)
    T_packet   = T_preamble + n_payload * T_sym

MediumFast: SF 9, BW 250 kHz, CR 4/5 (CR=1), explicit header (IH=0), CRC on,
low-data-rate optimise off (DE=0, T_sym 2.048 ms < 16 ms), preamble 16 symbols
(Meshtastic RadioInterface preambleLength). PL = 16-byte Meshtastic radio
header + encrypted payload (AES-CTR adds no bytes; PKI DMs add 12: 8-byte tag +
4-byte extra nonce).

Hop model (simple, documented in REPORT.md): the site is cut into square relay
zones of side R (the handheld range). A packet is rebroadcast once (times a
redundancy factor rho) by each OCCUPIED zone reached, wave by wave over the
4-neighbourhood, for up to hop_limit waves (EVENT_MODE caps hops at 3). An empty
zone cannot relay. Managed flooding's "cancel if I hear someone else relay"
is what keeps it to about one relay per zone; rho > 1 models imperfect
cancellation. Every transmission occupies the channel in a disc of radius R.
"""
from __future__ import annotations

import math
from collections import defaultdict

SF, BW, CR, PREAMBLE = 9, 250_000.0, 1, 16
HEADER = 16


def t_sym(sf: int = SF, bw: float = BW) -> float:
    return (1 << sf) / bw


def airtime(pl: int, sf: int = SF, bw: float = BW, cr: int = CR, preamble: int = PREAMBLE,
            crc: bool = True, implicit: bool = False) -> float:
    ts = t_sym(sf, bw)
    de = 1 if ts > 0.016 else 0
    num = 8 * pl - 4 * sf + 28 + 16 * int(crc) - 20 * int(implicit)
    n_pay = 8 + max(math.ceil(num / (4 * (sf - 2 * de))) * (cr + 4), 0)
    return (preamble + 4.25) * ts + n_pay * ts


class Grid:
    """Square grid helper. Keys are (i, j) integer tuples."""

    def __init__(self, size: float):
        self.size = size

    def key(self, x: float, y: float) -> tuple[int, int]:
        return (math.floor(x / self.size), math.floor(y / self.size))

    def centre(self, k: tuple[int, int]) -> tuple[float, float]:
        return ((k[0] + 0.5) * self.size, (k[1] + 0.5) * self.size)


class HopModel:
    def __init__(self, r_node: float = 500.0, r_gw: float = 1000.0, hop_limit: int = 3, rho: float = 1.0):
        self.r = r_node
        self.r_gw = r_gw
        self.hop_limit = hop_limit
        self.rho = rho
        self.zones = Grid(r_node)
        self._occ: set = set()
        self._reach: dict = {}

    def set_occupancy(self, occupied: set) -> None:
        if occupied != self._occ:
            self._occ = set(occupied)
            self._reach = {}

    def reach(self, z0: tuple[int, int]) -> list[tuple[tuple[int, int], int]]:
        """[(zone, wave)] for the transmitters of a packet sent in zone z0:
        (z0, 0) is the origin itself; waves 1..hop_limit are relays."""
        r = self._reach.get(z0)
        if r is not None:
            return r
        out = [(z0, 0)]
        done = {z0}
        frontier = [z0]
        for wave in range(1, self.hop_limit + 1):
            nxt = []
            for z in frontier:
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    n = (z[0] + dx, z[1] + dy)
                    if n in self._occ and n not in done:
                        done.add(n)
                        nxt.append(n)
                        out.append((n, wave))
            frontier = nxt
            if not frontier:
                break
        self._reach[z0] = out
        return out


class AirtimeAccumulator:
    """Airtime per (time bin, 250 m transmit cell). Utilisation at a point is
    the sum of airtime transmitted within R of it, over the bin length."""

    def __init__(self, bin_s: int = 900, cell: float = 250.0):
        self.bin_s = bin_s
        self.grid = Grid(cell)
        self.air: dict[int, dict] = defaultdict(lambda: defaultdict(float))
        self.tx_count: dict[int, int] = defaultdict(int)
        self.by_kind: dict[str, float] = defaultdict(float)
        self.by_kind_n: dict[str, int] = defaultdict(int)

    def add(self, t: float, x: float, y: float, secs: float, kind: str, n: float = 1.0) -> None:
        b = int(t // self.bin_s)
        self.air[b][self.grid.key(x, y)] += secs
        self.tx_count[b] += n
        self.by_kind[kind] += secs
        self.by_kind_n[kind] += n

    def utilisation(self, b: int, points: dict[str, tuple[float, float]], r: float) -> dict[str, float]:
        cells = self.air.get(b, {})
        out = {}
        for name, (px, py) in points.items():
            s = 0.0
            for k, v in cells.items():
                cx, cy = self.grid.centre(k)
                if (cx - px) ** 2 + (cy - py) ** 2 <= r * r:
                    s += v
            out[name] = s / self.bin_s
        return out
