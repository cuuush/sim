"""Estimate tree crowns on the 1.5 m map grid using 3DEP height support and NAIP.

This is a local, empirical classification of the Rothbury image exports. JPEG
values are display data. Band contrast is not calibrated surface reflectance.
Each output byte is estimated height in metres, or zero for no accepted crown.
The historic height support limits false positives over grass. It misses trees
absent from that survey, and shadows and green roofs can be misclassified.
"""
import gzip

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, uniform_filter


def band(image, name):
    """Average exact 2 x 2 registered 0.75 m pixels inside the 90 m inset."""
    with Image.open(image) as im:
        if im.size != (3600, 3600):
            raise ValueError(f"Unexpected NAIP image size {im.size}")
        data = np.asarray(im.getchannel(name))[120:-120, 120:-120]
        return data.reshape(1680, 2, 1680, 2).mean(axis=(1, 3), dtype=np.float32)


def classify(lidar, rgb, infrared):
    red, green, blue = (band(rgb, k) for k in "RGB")
    nir = band(infrared, "R")  # the single-band JPEG is achromatic
    ndvi = (nir - red) / np.maximum(1, nir + red)
    brightness = (red + green + blue) / 3

    # In the 2022 export, closed stands have median NDVI ~0.32 and local
    # NIR standard deviation ~10, open GA grass ~0.17 and ~3, lake NDVI < 0.
    # Measure texture over a 7.5 m window so a smooth lawn fails the tree test.
    mean = uniform_filter(nir, 5)
    texture = np.sqrt(np.maximum(0, uniform_filter(nir * nir, 5) - mean * mean))
    textured = texture > 4.5
    green_leaf = (ndvi > 0.15) & (green > blue) & (nir > 105) & (brightness < 161)
    support = green_leaf & (textured | (ndvi > 0.27))
    neighborhood = uniform_filter(support.astype(np.float32), 5)

    # Constrain the NDVI signal to historic elevated structures. Estimate the
    # height of a shifted edge from the closest measured cell, up to 4.5 m.
    height = lidar.repeat(2, 0).repeat(2, 1)
    distance, nearest = distance_transform_edt(height == 0, return_indices=True)
    interior = height > 0
    # Keep shaded parts of supported stands, including the dark conifers in
    # Sherwood. Exclude open water and pale/neutral roofs even on old returns.
    shade = (brightness < 116) & (nir > 86) & (ndvi > 0.085) & (neighborhood > 0.36)
    crown = interior & (support | shade)
    # Growth and parallax can move a silhouette. Require stronger vegetation
    # and texture than within the old footprint to avoid expanding onto lawns.
    edge = (distance <= 3) & (neighborhood > 0.34) & (ndvi > 0.24) & (brightness < 142)
    crown |= edge & green_leaf & textured
    # Remove isolated speckle without bridging roads or filling water pixels.
    crown &= uniform_filter(crown.astype(np.float32), 3) > 0.29
    result = np.where(crown, height[tuple(nearest)], 0).astype('u1')
    return result


def report(lidar, result):
    """Check fixed sample boxes for plausible cover, independently of stage layouts.

    These are visual sanity checks on recognizable areas. They do not estimate
    accuracy against an independent ground inventory.
    """
    previous = lidar.repeat(2, 0).repeat(2, 1) > 0
    present = result > 0
    print(f"Canopy {present.mean():.2%}. Removed {(previous & ~present).mean():.2%} "
          f"and added {(present & ~previous).mean():.2%} of the site.")
    print("Median and 95th percentile crown heights (m)", np.percentile(result[present], [50, 95]))
    for name, bounds in [
        ("Sherwood", (1110, 480, 1300, 695)),
        ("GA fields", (240, 990, 650, 1150)),
        ("Wildwood Lake", (1290, 935, 1330, 970)),
        ("Ranch west trees", (1140, 750, 1210, 790)),
        ("Tripolee lawn", (955, 968, 1015, 1007)),
    ]:
        l, t, r, b = (v-60 for v in bounds)
        print(f"{name}: {previous[t:b,l:r].mean():.2%} to {present[t:b,l:r].mean():.2%}")


def build_canopy(out, rgb, infrared):
    data = gzip.decompress((out / "site.bin.gz").read_bytes())
    lidar = np.frombuffer(data, 'u1', offset=840**2 * 2).reshape(840, 840)
    result = classify(lidar, rgb, infrared)
    if not (0.15 < (result > 0).mean() < 0.45 and result.max() <= 45):
        raise ValueError("Unexpected vegetation coverage or height, inspect NAIP registration")
    report(lidar, result)
    (out / "canopy.bin.gz").write_bytes(gzip.compress(result.tobytes(), mtime=0))
