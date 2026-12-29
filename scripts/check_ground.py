"""Compare packed terrain against the raw ground returns in the USGS 3DEP project.

From the simulator root run python scripts/check_ground.py ../ef-site-cache
with the 16 source LAZs used by build_site.py. Reads only. Optional --dem DIR compares the standard USGS one-metre product.
"""
import argparse
import gzip
from pathlib import Path

import laspy
import numpy as np
from pyproj import Transformer
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates


def report(name, values):
    print(name, "n", values.size, "mean", round(values.mean(), 4),
          "abs median, p95, p99, max", np.round(np.percentile(np.abs(values), [50, 95, 99, 100]), 4))


def compare_dem(cache, grid, missing):
    # A distinct USGS processing chain from the same survey. Query only
    # the on-site windows. The original products have six-pixel margins.
    import rasterio
    from rasterio.windows import from_bounds
    dem = np.full((2520, 2520), np.nan)
    root = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/MI_31Co_Oceana_2016/TIFF/"
    for x in [54, 55]:
        for y in [482, 483]:
            name = f"USGS_one_meter_x{x}y{y}_MI_31Co_Oceana_2016.tif"
            file = cache / name
            left, right = max(549590, x*10000), min(552110, x*10000 + 10000)
            top, bottom = min(4820110, y*10000), max(4817590, y*10000 - 10000)
            with rasterio.open(file if file.exists() else "/vsicurl/" + root + name) as src:
                assert src.crs.to_epsg() == 26916 and src.res == (1, 1)
                window = from_bounds(left, bottom, right, top, src.transform)
                z = src.read(1, window=window, masked=True)
                dem[4820110-top:4820110-bottom, left-549590:right-549590] = z.filled(np.nan)
    assert np.isfinite(dem).all()
    mean = dem.reshape(840, 3, 840, 3).mean(axis=(1,3))
    report("grid less 1 m USGS DEM averaged over cell [m]", grid - mean)
    report("infilled cells less USGS [m]", (grid - mean)[missing])
    report("observed cells less USGS [m]", (grid - mean)[~missing])
    report("grid less 1 m DEM at cell centre [m]", grid - dem[1::3, 1::3])
    for name, x0, y0, x1, y1 in [
        ("Center", 1100,290,1148,375), ("Court", 1150,305,1300,465),
        ("Forest",1120,506,1300,724), ("Ranch",1116,731,1260,822),
        ("Tripolee",924,946,1052,1035), ("GA",200,895,800,1300),
        ("Wildwood",1200,907,1338,995), ("Good Life",1330,426,1540,797)]:
        ys = slice((y0-60)//2, (y1-60)//2)
        xs = slice((x0-60)//2, (x1-60)//2)
        report(name + " minus USGS [m]", (grid-mean)[ys,xs])
    print("cells over 0.5 m, over 1 m:", np.sum(abs(grid - mean)>.5), np.sum(abs(grid - mean)>1))
    # Keep identical cells across offsets, ignoring a three-cell edge.
    a = grid[3:-3,3:-3]
    offsets = []
    for x in range(-3, 4):
        for y in range(-3, 4):
            b = mean[3+y:837+y,3+x:837+x]
            offsets.append((np.mean(abs(a-b)), x*3, y*3))
    print("best alignment sampled by MAE (m), east (m), south (m)", min(offsets))
    row, col = np.unravel_index(abs(grid-mean).argmax(), grid.shape)
    print("worst cell centre map units", 61+2*col, 61+2*row, "grid/DEM [m]", grid[row,col], mean[row,col])


def main(cache, dem):
    n = 840
    data = gzip.decompress(Path("web/data/site.bin.gz").read_bytes())
    grid = np.frombuffer(data, "<i2", count=n*n).reshape(n, n) / 10
    assert grid.shape == (840, 840)
    counts = np.zeros(n*n, np.int64)
    total = np.zeros(n*n)
    residuals, smooth = [], []
    n_withheld = 0
    for x in (587, 590, 592, 595):
        for y in (737, 740, 742, 745):
            cloud = laspy.read(cache / f"{x}{y}.laz")
            horizontal, vertical = cloud.header.parse_crs().sub_crs_list
            assert horizontal.to_epsg() == 6499 and "NAVD88" in vertical.name
            factor = vertical.axis_info[0].unit_conversion_factor
            assert abs(factor - 0.3048) < 1e-12
            transform = Transformer.from_crs(horizontal, 26916, always_xy=True)
            is_ground = np.isin(cloud.classification, [2, 9])
            east, north = transform.transform(cloud.x[is_ground], cloud.y[is_ground])
            u, v = (east - 549590) / 3, (4820110 - north) / 3
            valid = (u >= 0) & (u < n) & (v >= 0) & (v < n)
            u, v = u[valid], v[valid]
            idx = np.floor(u).astype(int) + n*np.floor(v).astype(int)
            z = np.asarray(cloud.z)[is_ground][valid] * factor
            counts += np.bincount(idx, minlength=n*n)
            total += np.bincount(idx, z, minlength=n*n)
            withheld = np.asarray(cloud.withheld, bool)[is_ground][valid]
            n_withheld += withheld.sum()
            residuals.append((grid.ravel()[idx] - z)[~withheld].astype('f4'))
            interp = map_coordinates(grid, (v - .5, u - .5), mode='nearest', order=1)
            smooth.append((interp - z)[~withheld].astype('f4'))
    counts = counts.reshape(n, n)
    missing = counts == 0
    d, nearest = distance_transform_edt(missing, return_indices=True)
    raw = total.reshape(n, n) / counts.clip(min=1)
    regenerated = np.round(gaussian_filter(raw[tuple(nearest)], 0.6), 1)
    if dem is not None: compare_dem(dem, grid, missing)
    print("vertical unit", factor, "m, withheld", n_withheld)
    print("different cells", np.count_nonzero(grid != regenerated), "out of", grid.size)
    print("min/max", grid.min(), grid.max(), "m. Filled cells", np.sum(missing), "farthest", 3*d.max(), "m")
    report("grid less cell mean [m]", (grid - raw)[~missing])
    report("grid less ground/water returns [m]", np.concatenate(residuals))
    report("interpolated less ground/water returns [m]", np.concatenate(smooth))
    for x, y, name in [(1243,312,'Court'), (1123,309,'Center'), (1240,576,'Observatory'),
                        (1255,775,'Ranch'), (1048,1018,'Tripolee'), (904,968,'GA entrance')]:
        i, j = int((x-60)/2), int((y-60)/2)
        print(name, (x, y), "grid", grid[j,i], "raw", round(raw[j,i], 3), "points", counts[j,i])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--dem", type=Path, help="DEM directory. Uses USGS range requests for missing tiffs.")
    args = parser.parse_args()
    main(args.cache, args.dem)
