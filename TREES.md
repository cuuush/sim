# What the tree layer measures

The [simulator](https://cuuush.github.io/sim/) uses one [canopy grid](web/data/canopy.bin.gz) for propagation, map shading and inspection. Zoom into [Sherwood Forest](https://cuuush.github.io/sim/?map=forest) to see crowns and clearings. The illustrated map places more pine symbols in densely covered parts of the forest at close zoom. Each symbol represents a grove. Its position and size on screen have no effect on radio signals. Hiding the canopy layer only changes the display.

The [map](web/trees.mjs) shades each occupied cell by crown height and the fraction of a 15 m square nearby covered by trees. Empty cells stay transparent. The receiver inspection uses a square of the same size centered on the radio, counts partially covered cells by area and reports mean height above ground over the covered area. A 15 m window is a display choice. It has no effect on path loss.

## What changes the signal

The [link calculation](web/rf.mjs) samples the path at intervals of 1.5 m or less on the bundled site. Each sample contributes its segment length when the terrain-adjusted path passes below the mapped crown top. Gaps contribute zero. A higher antenna can clear low trees while remaining below taller crowns. More continuous cover usually means more distance exposed to vegetation. The [tests](simtests/trees.test.mjs) exercise these cases.

The default curve for total exposure L in metres is `26.5 × (1 − exp(−0.17L / 26.5))` dB. It uses [ITU-R P.833-10, Table 1](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.833-10-202109-I%21%21PDF-E.pdf#page=5) mixed-stand parameters at 949 MHz as a proxy for 915 MHz. The model treats the column below each crown as woodland. A clear understory, thick shrubs, wet foliage and individual trunks can behave differently. Multiplying the result by local cover would count some gaps twice.

**The path geometry matters.** ITU-R P.833-10 §2.1 describes a link with one terminal in woodland. The simulator extends that curve to scattered patches and to links with both radios in the forest. A 10 m exposure adds about 1.65 dB, 100 m about 12.55 dB and 300 m about 22.63 dB. Longer paths approach a ceiling of 26.5 dB. Changing the 949 MHz coefficients by log interpolation between the two nearest slant-polarized measurements in Table 1 would lower the 100 m result by about 0.23 dB. Actual differences between forests can be much larger.

For a **single isolated tree** between two outside radios, [§3.1](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.833-10-202109-I%21%21PDF-E.pdf#page=9) instead recommends a short-path estimate limited by the best path around the tree. At the same assumed rate, 10 m gives an upper estimate of 1.7 dB before that limit. The simulator cannot identify individual trunks or solve for the best lateral path. A narrow crossing near a gap has particularly uncertain loss.

At [Ranch Arena](https://cuuush.github.io/sim/?map=ranch) the aerials show the audience spreading under the trees. The model lets the starting crowd and arriving walkers use shaded ground within roughly 4.5 m of the lawn edge, checking for two adjoining open cells. The distance is an assumption. It leaves the canopy above those people in the radio calculation.

## Source and date checks

[Site preparation](scripts/build_site.py) uses 16 USGS 3DEP tiles from the Oceana County project labeled 2016. The retained laser pulses within this site have GPS times on **April 8, 2017**, from 17:34 to 20:49 UTC. The [classifier](scripts/vegetation.py) combines a 3 m height grid with September 2022 USDA NAIP color and near-infrared imagery. It requires nearby elevated returns and uses image contrast and texture to refine crown edges up to 4.5 m from their historical footprint.

The bundled 1,680 × 1,680 grid has 878,196 occupied cells, or 31.12% of the entire square. Median estimated crown height is 13 m and the 95th percentile is 24 m. Regenerating the grid from the cached source imagery and terrain reproduced every byte. For sample boxes defined in the classifier, Sherwood cover is 76.19%, the trees west of Ranch 44.14%, the GA fields 0.71% and the centers of Wildwood Lake and the Tripolee lawn 0%.

## Comparing Sherwood with satellite imagery

The [ESA WorldCover 2021 v200 map](https://doi.org/10.5281/zenodo.7254221) puts 91.78% of our Sherwood sample area in its tree class. That can coexist with 76.19% mapped crown cover. A satellite pixel containing gaps can still qualify as tree-dominated. [WorldCover's product manual, Table 3](https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/docs/WorldCover_PUM_V2.0.pdf#page=15), includes a minimum of 10% cover in the definition of class 10.

For a sensitivity check, we averaged the simulator's 1.5 m crown cells over the footprint of each native satellite pixel, nominally 10 m. We marked pixels with at least 10% crown cover. This simple test approximates just one criterion in ESA's classification. We returned both sets of labels to the local metre grid by nearest neighbour and measured their overlap by area. **Agreement** counts both positive and negative matches. Empty fields can score highly by having very few trees.

| Fixed sample | Crown cover | At least 10% on satellite grid | ESA tree class | Agreement |
| --- | ---: | ---: | ---: | ---: |
| Sherwood Forest | 76.19% | 87.62% | 91.78% | 92.60% |
| West of Ranch | 44.14% | 60.61% | 54.57% | 81.39% |
| Ranch lawn | 13.67% | 24.37% | 12.83% | 78.57% |
| Sherwood Court | 4.41% | 6.78% | 3.31% | 95.82% |
| Tripolee lawn | 0.00% | 0.00% | 0.00% | 100.00% |
| GA fields | 0.71% | 1.86% | 0.00% | 98.14% |
| Wildwood Lake centre | 0.00% | 0.00% | 0.00% | 100.00% |

The differences change direction between the forest and the Ranch lawn. Raising cover everywhere would fill real gaps in some places. The satellite check supports the broad location of stands and clearings. It cannot measure trunk spacing, radio loss or changes since the imagery was acquired.

Run [the comparison](scripts/check_tree_cover.py) with `python3 scripts/check_tree_cover.py` after installing NumPy and Rasterio. It reads a small window from the public tile. For an offline run, pass a georeferenced subset on the original pixel grid covering the entire site. The script leaves the radio grid unchanged.

You can also download the subset once with GDAL and repeat the check locally.

```sh
tile=https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N42W087_Map.tif
GDAL_DISABLE_READDIR_ON_OPEN=EMPTY_DIR GDAL_HTTP_MULTIRANGE=SERIAL \
  gdal_translate -projwin_srs EPSG:26916 -projwin 549564 4820136 552136 4817564 \
  -of GTiff "/vsicurl/$tile" worldcover-site.tif
python3 scripts/check_tree_cover.py worldcover-site.tif
```

© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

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
