# What the tree layer measures

The [simulator](https://cuuush.github.io/sim/) uses one [canopy grid](web/data/canopy.bin.gz) for propagation, map shading and inspection. Zoom in to see the mapped crowns and clearings. Illustrated pines mark groves at overview scale and fade out as you zoom. Hiding the canopy layer only changes the display.

The [map](web/trees.mjs) shades each occupied cell by crown height and the fraction of a 15 m square nearby covered by trees. Empty cells stay transparent. The receiver inspection uses a square of the same size centered on the radio, counts partially covered cells by area and reports mean height above ground over the covered area. A 15 m window is a display choice. It has no effect on path loss.

## What changes the signal

The [link calculation](web/rf.mjs) samples the path at intervals of 1.5 m or less on the bundled site. Each sample contributes its segment length when the terrain-adjusted path passes below the mapped crown top. Gaps contribute zero. A higher antenna can clear low trees while remaining below taller crowns. More continuous cover usually means more distance exposed to vegetation. The [tests](simtests/trees.test.mjs) exercise these cases.

The default curve for total exposure L in metres is `26.5 × (1 − exp(−0.17L / 26.5))` dB. It uses [ITU-R P.833-10, Table 1](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.833-10-202109-I%21%21PDF-E.pdf#page=5) mixed-stand parameters at 949 MHz as a proxy for 915 MHz. The model treats the column below each crown as woodland. A clear understory, thick shrubs, wet foliage and individual trunks can behave differently. Multiplying the result by local cover would count some gaps twice.

## Source and date checks

[Site preparation](scripts/build_site.py) uses 16 USGS 3DEP tiles from the Oceana County project labeled 2016. The retained laser pulses within this site have GPS times on **April 8, 2017**, from 17:34 to 20:49 UTC. The [classifier](scripts/vegetation.py) combines a 3 m height grid with September 2022 USDA NAIP color and near-infrared imagery. It requires nearby elevated returns and uses image contrast and texture to refine crown edges up to 4.5 m from their historical footprint.

The bundled 1,680 × 1,680 grid has 878,196 occupied cells, or 31.12% of the entire square. Median estimated crown height is 13 m and the 95th percentile is 24 m. Regenerating the grid from the cached source imagery and terrain reproduced every byte. For sample boxes defined in the classifier, Sherwood cover is 76.19%, the trees west of Ranch 44.14%, the GA fields 0.71% and the centers of Wildwood Lake and the Tripolee lawn 0%.

## Cross-check against the laser returns

The [read-only audit](scripts/audit_canopy.py) groups 17,529,856 first laser returns into fixed 15 m plots. It excludes withheld points and noise. In each plot it compares the fraction of returns at least 4 m above ground with the fraction of the plot covered by classified crowns. It weights each observed plot equally. Of 28,224 plots, 134 lack valid samples and are excluded.

| Mapped cover | Plots | Mean mapped cover | Mean first returns ≥4 m |
|---|---:|---:|---:|
| Below 25% | 17,298 | 1.52% | 1.10% |
| 25% to below 50% | 1,847 | 36.73% | 17.90% |
| 50% to below 75% | 1,839 | 61.97% | 31.86% |
| 75% or more | 7,106 | 94.32% | 50.39% |

The two measures track one another across observed plots with Pearson correlation 0.868. Their means differ substantially, 31.26% mapped cover versus 16.69% elevated first returns. The classifier and the audit share lidar data, so this is an internal check. Early-spring laser pulses can pass between branches, and roofs can also produce high returns. Neither source establishes summer leaf density or radio attenuation under the canopy. The imagery can miss new growth and clearing since the surveys.

To repeat this check from the repository root, use the same 16 cached LAZ files as [the site build](SIMULATION.md#ground-trees-and-camps).

```sh
python3 scripts/audit_canopy.py ../ef-site-cache
node --test simtests/trees.test.mjs
```

For calibration, compare matched open, broken-cover and continuous-forest routes in both directions at measured antenna heights. Keep the hardware, output power, orientation and preset fixed. Log received power, signal-to-noise ratio, missing packets, crowd levels and wet or dry foliage. Reserve separate routes for validating the model before using a new loss coefficient.
