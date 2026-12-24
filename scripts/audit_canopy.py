"""Compare 15 m map canopy cover with first returns from the original lidar tiles.

Run from the repository root with the same local tile cache as build_site.py.
Reads only, with no downloads. This is an internal consistency check. Roofs
can reflect the laser and the canopy classifier uses the same 3DEP campaign.
"""
import argparse
import gzip
from datetime import datetime, timedelta, timezone
from pathlib import Path

import laspy
import numpy as np
from pyproj import Transformer


DATA = Path(__file__).resolve().parents[1] / "web" / "data"
N = 840
# Same extent as build_site.py. Group 5 x 5 terrain cells into 15 m plots.
PLOTS = N // 5


def audit(cache):
    ground = np.frombuffer(gzip.decompress((DATA / "site.bin.gz").read_bytes()), "<i2", count=N * N)
    ground = ground.reshape(N, N) * 0.1
    canopy = np.frombuffer(gzip.decompress((DATA / "canopy.bin.gz").read_bytes()), "u1")
    cover = (canopy.reshape(PLOTS, 10, PLOTS, 10) > 0).mean(axis=(1, 3))
    first = np.zeros(PLOTS * PLOTS, dtype=np.int64)
    earliest, latest = float("inf"), -float("inf")
    elevated = np.zeros_like(first)
    transform = Transformer.from_crs(6499, 26916, always_xy=True)
    for x in (587, 590, 592, 595):
        for y in (737, 740, 742, 745):
            path = cache / f"{x}{y}.laz"
            with laspy.open(path) as src:
                assert src.header.parse_crs().sub_crs_list[0].to_epsg() == 6499
                assert src.header.global_encoding.gps_time_type.value == 1
                for points in src.chunk_iterator(500_000):
                    # One return per pulse. Ignore noise and withheld points.
                    valid = ((np.asarray(points.return_number) == 1)
                             & (np.asarray(points.withheld) == 0)
                             & ~np.isin(points.classification, [7, 18]))
                    e, n = transform.transform(np.asarray(points.x)[valid], np.asarray(points.y)[valid])
                    i = np.floor((e - 549590) / 3).astype(int)
                    j = np.floor((4820110 - n) / 3).astype(int)
                    inside = (i >= 0) & (i < N) & (j >= 0) & (j < N)
                    i, j = i[inside], j[inside]
                    z = np.asarray(points.z)[valid][inside] * 0.3048
                    if not z.size:
                        continue
                    times = np.asarray(points.gps_time)[valid][inside]
                    earliest, latest = min(earliest, times.min()), max(latest, times.max())
                    ix = (j // 5) * PLOTS + (i // 5)
                    above = z >= ground[j, i] + 4
                    first += np.bincount(ix, minlength=first.size)
                    elevated += np.bincount(ix[above], minlength=first.size)
    defined = first > 0
    ratio = elevated[defined] / first[defined]
    mapped = cover.ravel()[defined]
    gap = np.abs(mapped - ratio)
    # LAS adjusted GPS time equals seconds since 1980-01-06 minus 10^9.
    # GPS was 18 s ahead of UTC throughout April 2017.
    epoch = datetime(1980, 1, 6, tzinfo=timezone.utc) + timedelta(seconds=1_000_000_000 - 18)
    dates = [epoch + timedelta(seconds=float(t)) for t in (earliest, latest)]
    print(f"GPS survey times at this site {dates[0]} to {dates[1]}")
    print(f"First returns {first.sum():,} in {defined.sum():,} observed plots of {first.size:,}")
    print(f"Average 15 m plot cover {mapped.mean():.3%}, elevated first-return fraction {ratio.mean():.3%}")
    print(f"Correlation {np.corrcoef(mapped, ratio)[0, 1]:.4f}, "
          f"median absolute difference {np.median(gap):.3%}, 90th percentile {np.percentile(gap, 90):.3%}")
    for low in (0, .25, .5, .75):
        mask = (mapped >= low) & ((mapped < low + .25) | (low == .75))
        if mask.any():
            print(f"{low:.0%}–{low+.25:.0%} cover, {mask.sum():,} plots, "
                  f"mean mapped {mapped[mask].mean():.3%}, mean elevated {ratio[mask].mean():.3%}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    audit(parser.parse_args().cache)
