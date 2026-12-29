"""Compare mapped crowns with ESA WorldCover 2021 v200 on its native pixels.

Requires rasterio and numpy. Pass a local GeoTIFF subset as the first argument
for offline runs. The default reads only relevant ranges from the public COG.
This check never changes any simulator input. See TREES.md for interpretation.
"""
import gzip
import sys
from pathlib import Path
import numpy as np
import rasterio
from rasterio.warp import reproject, Resampling, transform_bounds

SOURCE = ("https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/"
          "ESA_WorldCover_10m_2021_v200_N42W087_Map.tif")
DATA = Path(__file__).resolve().parents[1] / "web/data"
REGIONS = {
    "Sherwood Forest": (1110, 480, 1300, 695),
    "Ranch west": (1140, 750, 1210, 790),
    "Ranch lawn": (1150, 766, 1248, 799),
    "Sherwood Court": (1172, 321, 1240, 421),
    "Tripolee lawn": (955, 968, 1015, 1007),
    "GA fields": (240, 990, 650, 1150),
    "Wildwood Lake": (1290, 935, 1330, 970),
}


def audit(source):
    crowns = np.frombuffer(gzip.decompress((DATA / "canopy.bin.gz").read_bytes()), "u1")
    assert crowns.size == 1680 ** 2
    trees = (crowns.reshape(1680, 1680) > 0).astype("float32")
    transform = rasterio.Affine(1.5, 0, 549590, 0, -1.5, 4820110)
    labels = np.zeros(trees.shape, "u1")
    proxy = np.zeros_like(labels)
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MULTIRANGE="SERIAL"):
        with rasterio.open(source) as src:
            bbox = transform_bounds("EPSG:26916", src.crs, 549590, 4817590, 552110, 4820110)
            win = src.window(*bbox).round_offsets()
            win = rasterio.windows.Window(win.col_off, win.row_off, int(win.width) + 2, int(win.height) + 2)
            win = win.intersection(rasterio.windows.Window(0, 0, src.width, src.height))
            sat_transform = src.window_transform(win)
            classes = src.read(1, window=win)
            # WorldCover PUM v2, Table 3 requires at least 10% cover for
            # class 10, among other criteria. Compare a threshold proxy on
            # those same pixel footprints. Only this step averages coverage.
            fractions = np.zeros(classes.shape, "float32")
            reproject(trees, fractions, src_transform=transform, src_crs="EPSG:26916",
                      dst_transform=sat_transform, dst_crs=src.crs, resampling=Resampling.average)
            # Return both classifications to the equal-area site grid.
            # Nearest assigns the class at each cell centre without blending.
            for layer, dest in [(classes, labels), ((fractions >= 0.1).astype("u1"), proxy)]:
                reproject(layer, dest, src_transform=sat_transform, src_crs=src.crs,
                          dst_transform=transform, dst_crs="EPSG:26916", resampling=Resampling.nearest)
    if not labels.all():
        raise ValueError("Satellite subset is missing data inside the site")
    print("area,canopy_pct,worldcover_tree_class_pct,worldcover_grass_pct,proxy_ge_10_pct,agreement_pct")
    for area, bounds in REGIONS.items():
        l, t, r, b = (u - 60 for u in bounds)
        sat = labels[t:b, l:r]
        cover = proxy[t:b, l:r]
        match = cover == (sat == 10)
        values = [trees[t:b, l:r], sat == 10, sat == 30, cover, match]
        print(area, *(f"{v.mean()*100:.2f}" for v in values), sep=",")


if __name__ == "__main__":
    audit(sys.argv[1] if len(sys.argv) > 1 else SOURCE)
