"""Build 3 m terrain and 1.5 m tree cover from USGS 3DEP and NAIP.

Usage: python scripts/build_site.py <cache directory> [--canopy-only]
See FIELD.md for the source, footprint and limitations. Source LAZs stay in the cache.
"""
import gzip
import argparse
from pathlib import Path
from urllib.request import urlretrieve

import numpy as np
from scipy.ndimage import distance_transform_edt, gaussian_filter, median_filter

from vegetation import build_canopy

LPC = ("https://rockyweb.usgs.gov/vdelivery/Datasets/Staged/Elevation/LPC/Projects/"
       "USGS_LPC_MI_31Co_Oceana_2016_LAS_2018/laz/USGS_LPC_MI_31Co_Oceana_2016_{}_LAS_2018.laz")
NAIP = ("https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?"
        "bbox=549500,4817500,552200,4820200&bboxSR=26916&size=3600,3600&imageSR=26916&format=jpg&f=image")
NIR = NAIP.replace("&f=image", "&bandIds=3&f=image")
CONTEXT = NAIP.replace("549500,4817500,552200,4820200", "546800,4814800,554900,4822900").replace("3600,3600", "2400,2400")
OUT = Path(__file__).resolve().parents[1] / "web" / "data"
N = 840  # 2520 m, excluding a 90 m border of the orthophoto


def fetch(cache, filename, url):
    path = cache / filename
    if not path.exists():
        temp = path.with_suffix(".part")
        urlretrieve(url, temp)
        temp.replace(path)
    return path


def build_terrain(cache):
    import laspy
    from pyproj import Transformer

    total = np.zeros(N*N)
    count = np.zeros(N*N, dtype=np.int32)
    top = np.zeros(N*N)
    extent = np.zeros(N*N, dtype=bool)
    transform = Transformer.from_crs(6499, 26916, always_xy=True)  # Michigan South (ft) -> UTM 16N
    for x in (587, 590, 592, 595):
        for y in (737, 740, 742, 745):
            tile = f"{x}{y}"
            laz = laspy.read(fetch(cache, tile + ".laz", LPC.format(tile)))
            assert laz.header.parse_crs().sub_crs_list[0].to_epsg() == 6499
            e, n = transform.transform(laz.x, laz.y)
            i = np.floor((e - 549590) / 3).astype(int)
            j = np.floor((4820110 - n) / 3).astype(int)
            valid = (i >= 0) & (i < N) & (j >= 0) & (j < N)
            index = j*N + i
            z = np.asarray(laz.z) * 0.3048  # NAVD88 international feet
            cls = np.asarray(laz.classification)
            floor = valid & np.isin(cls, [2, 9])  # ground and water
            np.add.at(total, index[floor], z[floor])
            np.add.at(count, index[floor], 1)
            surface = valid & (cls == 1)
            np.maximum.at(top, index[surface], z[surface])
            extent[index[valid]] = True
            print(tile, valid.sum(), flush=True)
    missing = (count == 0).reshape(N, N)
    near = distance_transform_edt(missing, return_distances=False, return_indices=True)
    ground = (total / np.maximum(count, 1)).reshape(N, N)[tuple(near)]
    ground = gaussian_filter(ground, 0.6)
    height = np.maximum(0, top.reshape(N, N) - ground)
    # LiDAR includes roofs and outliers. Require local support for elevated returns.
    height = np.clip(median_filter(height, 3), 0, 45)
    height[height < 4] = 0
    print(f"Observed cells {extent.mean():.2%}, infilled ground {missing.mean():.2%}, "
          f"ground {ground.min():.1f}..{ground.max():.1f} m, high cover {(height>0).mean():.2%}")
    assert extent.mean() > 0.95 and 180 < ground.min() < ground.max() < 260
    data = np.rint(ground * 10).astype("<i2").tobytes() + np.rint(height).astype("u1").tobytes()
    (OUT / "site.bin.gz").write_bytes(gzip.compress(data, mtime=0))


def build(cache, canopy_only=False):
    cache.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    if not canopy_only:
        build_terrain(cache)
        (OUT / "context.jpg").write_bytes(fetch(cache, "context.jpg", CONTEXT).read_bytes())
        (OUT / "aerial.jpg").write_bytes(fetch(cache, "aerial.jpg", NAIP).read_bytes())
    build_canopy(OUT, OUT / "aerial.jpg", fetch(cache, "nir.jpg", NIR))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--canopy-only", action="store_true",
                        help="Use the existing site.bin.gz and aerial.jpg and skip LAZ processing")
    args = parser.parse_args()
    build(args.cache, args.canopy_only)
