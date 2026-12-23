"""FAKE festival geometry near Rothbury, MI. Nothing here is real EF geometry:
stage, camp and gateway positions are invented for the simulation.

Local frame: metres, x east, y north, origin at ORIGIN (lat, lon)."""
from __future__ import annotations

import math
from dataclasses import dataclass, field

ORIGIN = (43.5100, -86.3500)          # FAKE origin, roughly Rothbury
M_PER_DEG_LAT = 111_132.0
M_PER_DEG_LON = 111_320.0 * math.cos(math.radians(ORIGIN[0]))


def to_latlon(x: float, y: float) -> tuple[float, float]:
    return ORIGIN[0] + y / M_PER_DEG_LAT, ORIGIN[1] + x / M_PER_DEG_LON


def to_xy(lat: float, lon: float) -> tuple[float, float]:
    return (lon - ORIGIN[1]) * M_PER_DEG_LON, (lat - ORIGIN[0]) * M_PER_DEG_LAT


def cell_size_m(bits: int) -> tuple[float, float]:
    """(north-south, east-west) size in metres of a firmware position cell."""
    deg = (1 << (32 - bits)) * 1e-7
    return deg * M_PER_DEG_LAT, deg * M_PER_DEG_LON


@dataclass
class Rect:
    name: str
    cx: float
    cy: float
    w: float      # east-west, metres
    h: float      # north-south, metres
    kind: str = "stage"
    gateways: list[str] = field(default_factory=list)

    def contains(self, x: float, y: float, pad: float = 0.0) -> bool:
        return abs(x - self.cx) <= self.w / 2 + pad and abs(y - self.cy) <= self.h / 2 + pad

    def ring_latlon(self, pad: float = 0.0) -> list[list[float]]:
        hw, hh = self.w / 2 + pad, self.h / 2 + pad
        pts = [(-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh), (-hw, -hh)]
        out = []
        for dx, dy in pts:
            la, lo = to_latlon(self.cx + dx, self.cy + dy)
            out.append([round(lo, 7), round(la, 7)])
        return out


# Six FAKE stage audience areas of deliberately different sizes. The 18-bit
# cell here is ~182 m N-S x ~132 m E-W, so S5 and S6 are smaller than one cell.
STAGES = [
    Rect("S1 Main (fake)", 0, 0, 220, 160),
    Rect("S2 Big Tent (fake)", 480, 260, 150, 110),
    Rect("S3 Forest (fake)", -420, 360, 120, 90),
    Rect("S4 Grove (fake)", 320, -400, 90, 70),
    Rect("S5 Clearing (fake)", -380, -320, 70, 50),
    Rect("S6 Hideaway (fake)", 760, -120, 50, 40),
]
# Stage capacity weight (relative crowd size it can hold), used by the crowd model.
STAGE_CAPACITY = [1.0, 0.55, 0.35, 0.25, 0.15, 0.08]

# Two FAKE small stages for the 19-bit test (Will 12-22): sized like Honeycomb and Grand Artique,
# about 130 m apart (centre to centre), with no stage gateway of their own. Added only by
# add_small_stages() (run_sim.py --small-stages), so the six-stage runs above are unchanged.
SMALL_STAGES = [
    (Rect("S7 Honeycomb-size (fake)", -200, 180, 45, 35), 0.40),
    (Rect("S8 Grand Artique-size (fake)", -80, 230, 35, 25), 0.25),
]


def add_small_stages() -> None:
    for r, cap in SMALL_STAGES:
        if all(s.name != r.name for s in STAGES):
            r.gateways = []
            STAGES.append(r)
            STAGE_CAPACITY.append(cap)


WANDER = [
    Rect("Forest walk (fake)", -100, 650, 450, 220, kind="wander"),
    Rect("Vendors (fake)", 180, 180, 160, 90, kind="wander"),
]


def _camps() -> list[Rect]:
    """30 FAKE campgrounds on three sides of the venue, 0.9-1.9 km out."""
    camps = []
    i = 0
    # (angle deg, distance m) rows: north, east and south arcs
    for ring_d, angles in ((950, range(-150, 151, 30)), (1450, range(-165, 166, 25)), (1900, range(-150, 151, 50))):
        for a in angles:
            if len(camps) >= 30:
                break
            r = math.radians(a)
            x, y = ring_d * math.sin(r), ring_d * math.cos(r)
            size = 140 if ring_d < 1000 else 180
            camps.append(Rect(f"Camp {i:02d} (fake)", round(x), round(y), size, size, kind="camp"))
            i += 1
    return camps[:30]


CAMPS = _camps()


@dataclass
class Gateway:
    gid: str          # "!ef0000NN"
    x: float
    y: float
    site: str


def trusted_gateways() -> list[Gateway]:
    """30 trusted per-camp gateways: 24 in camps, 6 run by the camps nearest
    each stage and placed at that stage's edge (these are the stage RF
    cross-check gateways)."""
    gws = []
    for i, c in enumerate(CAMPS[:24]):
        gws.append(Gateway(f"!ef0000{i:02x}", c.cx, c.cy, c.name))
    for j, s in enumerate(STAGES):
        gid = f"!ef0001{j:02x}"
        gws.append(Gateway(gid, s.cx, s.cy - s.h / 2 - 15, s.name))
        s.gateways = [gid]
    return gws


GATEWAYS = trusted_gateways()


def stages_geojson(pad: float = 0.0) -> dict:
    """GeoJSON in the shape efmesh_ingest.busy.load_stages reads. pad (m)
    grows every polygon on all sides (the 'draw it at least a cell wide' variant)."""
    feats = []
    for s in STAGES:
        feats.append({
            "type": "Feature",
            "properties": {"name": s.name, "gateways": list(s.gateways), "fake": True},
            "geometry": {"type": "Polygon", "coordinates": [s.ring_latlon(pad)]},
        })
    return {"type": "FeatureCollection",
            "name": "FAKE EF stage areas for simulation - not real EF geometry",
            "features": feats}


def bounds(margin: float = 300.0) -> tuple[float, float, float, float]:
    xs = [r.cx for r in STAGES + CAMPS + WANDER]
    ys = [r.cy for r in STAGES + CAMPS + WANDER]
    return min(xs) - margin, min(ys) - margin, max(xs) + margin, max(ys) + margin
