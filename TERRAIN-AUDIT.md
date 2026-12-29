# Ground height, stage links and radio loss

**The elevation grid agrees closely with USGS data. The less certain prediction is how much signal survives near the ground and through trees.** A single simulated transmission from the front of Sherwood Court clears receiver sensitivity at Center Stage by 22 dB and falls short at Ranch by 34 dB. Relays could still deliver the message. These are model results for specific points, before interference.

## How closely does the elevation map match the source?

For a short, steep section, see the [Water Road profile](WATER-ROAD.md). It traces the Tripolee to Ranch walk past the Giving Tree and tests signal paths at two antenna heights.

**The ground under the modeled Sherwood Court stage is about 7.8 m higher than the ground under Ranch Arena.** A radio 1.22 m above grade starts that much higher at the Court, but it can still face a ridge, vegetation and other obstructions. The festival artwork cannot tell us where the latest stage footprint sits to the metre.

| Mapped location | Model elevation | Mean ground return in the same 3 m cell | Returns |
| --- | ---: | ---: | ---: |
| Center Stage | 222.9 m | 222.94 m | 18 |
| Sherwood Court | 220.2 m | 220.24 m | 17 |
| Ranch Arena | 212.4 m | 212.42 m | 16 |
| Tripolee | 212.3 m | 212.31 m | 15 |
| GA entrance | 212.4 m | 212.45 m | 30 |

The [ground check](scripts/check_ground.py) read all 16 [USGS 3DEP](https://www.usgs.gov/3d-elevation-program) lidar tiles and reproduced every one of the 705,600 packed elevations. The source headers give Michigan South coordinates in feet and NAVD88 heights in international feet. We converted heights at 0.3048 m per foot. Across 11,852,169 ground and water returns the median absolute difference from the model was 4.0 cm. The 95th percentile was 14.8 cm.

We also compared the grid to the [USGS one-metre elevation product](https://prd-tnm.s3.amazonaws.com/?list-type=2&prefix=StagedProducts/Elevation/1m/Projects/MI_31Co_Oceana_2016/TIFF/) averaged over the same 3 m cells. This checks a separate processing method using the same 2017 survey. It cannot verify changes since then. The unshifted overlay gave the best agreement among 49 offsets spanning ±9 m in both directions. That check covers the elevation grids. Temporary buildings, paths and fences still rely on visual estimates.

* The median absolute difference was 2.9 cm. The 95th percentile was 21.8 cm over the full site and 5.9 cm in the Sherwood Court sample.
* 19,305 cells lacked a direct ground or water return. Their 95th percentile difference was 42.7 cm. Across the entire map 372 cells differed by more than half a metre.
* The [canopy survey](TREES.md) is separate. Crowns can extend over temporary roofs. When we omitted all vegetation samples falling in the rasterized structure footprints, the 95th percentile change was about 0.4 dB. We retained the canopy because a roof need not displace the branches above it.

## Which ground assumption matters most?

We sampled 10,000 distinct radio pairs in the afternoon and 10,000 at night using the default Medium Turbo layout, 500 handhelds and ten camp radios. The [path probe](scripts/terrain_probe.mjs) independently reconstructed the horizon slopes and the knife-edge part of the [Bullington construction](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.526-16-202511-I%21%21PDF-E.pdf#page=30). It matched the implemented terrain term within 0.000001 dB. The simulator omits other corrections in the complete method, as illustrated in [this open implementation](https://github.com/eeveetza/p452/blob/main/matlab/private/dl_bull.m).

Interpolating the heights between cell centres instead of reading one elevation per cell changed the terrain term by about 0.3 dB at the 95th percentile. With every other term held fixed, only 18 of 20,000 afternoon directions and 8 of 20,000 nighttime directions moved across receiver sensitivity. This isolates terrain diffraction. It leaves roof and crowd calculations unchanged.

**The smooth-ground reference deserves field testing first.** The solver uses the loss over an ideal flat plane as a baseline, then adds excess losses. Only 390 afternoon and 1,087 night pairs passed the stricter test for drawing a possible reflection. Among the remaining pairs the reference term was a median 21.6 dB by day and 19.4 dB by night. These figures measure the size of the term, not the error. Removing it whenever the graphic disappears would assume free-space spreading near the ground and could inflate coverage.

Compare received power and misses on matched open-field, sloping and wooded paths at 1.22 m and 3 m. Keep antenna orientation fixed and repeat at several distances. Separate errors that increase with distance from local effects at an individual crossing. [Signal Server](https://github.com/Cloud-RF/Signal-Server) includes the [NTIA Irregular Terrain Model](https://github.com/NTIA/itm), whose documented range starts beyond 1 km. Most sampled links were shorter. Use that model as a cross-check only on eligible longer paths.

### Repeat the elevation checks

Run from the repository root with the same LAZ cache as the site build. Python requires Laspy with a LAZ backend, NumPy, SciPy, PyProj and Rasterio. The optional `--dem` directory can hold the four USGS GeoTIFFs for x54–55 and y482–483. Missing files use HTTP range requests.

```sh
python scripts/check_ground.py ../ef-site-cache --dem ../ef-site-cache
node scripts/terrain_probe.mjs
```


## Should a higher radio always reach farther?

A mast can clear vehicles and get above a crowd. Its gain under trees is harder to predict. [Hejselbæk et al.](https://vbn.aau.dk/ws/files/293132166/08468151.pdf) measured received power in a mixed Danish forest at 917.5 MHz. Across 265 observations at 1.5 m on both ends and 106 at 3.5 and 2.5 m, they found no significant difference between height combinations. Their test used a continuous signal and different trees from Rothbury.

At 500 m, our smooth-ground term alone favors the taller pair by 11.2 dB. Raising only one end from 1.22 to 3 m gives 7.4 dB in that calculation. This is a reason to test height separately in the woods and across open camp. The [ITU guidance on reflection](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.530-19-202509-I%21%21PDF-E.pdf#page=48) addresses the size, roughness and location of the reflecting surface. A single smooth plane cannot capture those details. We also checked [P.1411 §4.3.1](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.1411-13-202509-I%21%21PDF-E.pdf). Its street-level model used antennas at 1.9–3.0 m, higher than our backpack radios.

## Which stages can hear a direct signal from Sherwood Court?

The [stage probes](scripts/stage_profiles.mjs) place two virtual radios on the centre lines, each 12 m in front of a stage. We used the 2026 afternoon crowd, a 20 dBm sender, both radios at 1.22 m, the average clip orientation and the T1000-E Medium Turbo threshold of −126.2 dBm. Margin means estimated received power minus that threshold. This isolates one transmission without pair shadow, background traffic, collisions or relays.

| Other stage | Distance | Ground height change from Court | Terrain diffraction | Trees | Crowd | Structure | Direct margin |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Center Stage | 170 m | +2.9 m | 0 dB | 0 dB | 20.3 dB | 3.0 dB | +22.1 dB |
| Observatory | 348 m | +1.3 m | 0 dB | 18.4 dB | 22.4 dB | 8.0 dB | −15.6 dB |
| Grand Artique | 384 m | −1.0 m | 0 dB | 15.9 dB | 23.7 dB | 11.9 dB | −20.0 dB |
| Honeycomb | 431 m | −1.5 m | 9.0 dB | 18.7 dB | 23.7 dB | 1.6 dB | −23.4 dB |
| Good Life Stage | 593 m | −7.1 m | 10.8 dB | 23.9 dB | 23.9 dB | 2.8 dB | −37.3 dB |
| Ranch Arena | 679 m | −7.6 m | 9.6 dB | 21.9 dB | 24.0 dB | 0 dB | −33.8 dB |
| Tripolee | 1,074 m | −7.7 m | 5.4 dB | 25.7 dB | 23.6 dB | 2.3 dB | −43.2 dB |

The Honeycomb point uses a radial offset on the round floor. Good Life is an equipment location here, with no assumption that a set is in progress. The margin also includes free-space loss, the smooth-ground reference, antenna gains and body losses. On the Ranch link, the ground reference, tree and crowd terms alone add up to 67.1 dB. A slope and the difference in elevation between stages explain only part of the prediction. Trees, crowds and ground may alter the same reflected and diffracted paths. Whether these losses should add independently is a larger uncertainty than the precision of the elevation grid. Test the same path before a set and at peak attendance. Record missed packets to avoid measuring only successful links.

## What does another simulator predict?

We compiled [NTIA's Irregular Terrain Model](https://github.com/NTIA/itm/tree/62168e686e8af4a234cf3f8067d80b543a5d52ef) and verified all five published point-to-point examples to within 0.005 dB. Of 20,000 sampled pairs, 4,121 exceeded ITM's 1 km lower distance limit. We compared just free space, the ground reference and terrain diffraction to ITM's median basic transmission loss. We excluded all people, trees, vehicles, buildings, antenna gains and added shadow. Positive differences mean more loss in Forest Mesh.

| Scene | Eligible paths | Median difference | Middle 90% | Unflagged paths | Median difference on unflagged paths |
| --- | ---: | ---: | ---: | ---: | ---: |
| Afternoon | 2,837 | +3.95 dB | −0.87 to +11.91 dB | 1,349 | +5.95 dB |
| Peak night | 1,284 | +3.14 dB | −0.65 to +9.26 dB | 480 | +2.25 dB |

ITM [flagged short horizon distances](https://github.com/NTIA/itm/blob/62168e686e8af4a234cf3f8067d80b543a5d52ef/ERRORS_AND_WARNINGS.md) at one or both ends of 2,292 paths. The comparison used 915 MHz vertical polarization, relative permittivity 15, conductivity 0.008 S/m, continental temperate climate, 301 N-units, mode 12, median time, location and situation, and terrain sampled at intervals no larger than 3 m. These reference inputs are assumptions. Neither model has measured these paths. Do not subtract the median difference from every link or infer channel use from it.

## Why the sides of metal screens matter

The 2026 solver checks whether the ray intersects each rotated footprint. It uses an effective screened fraction and keeps the strongest excess obstruction. It does not calculate a separate diffracted field around each side. [ITU-R P.526-16 §5.1, equation 72](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.526-16-202511-I%21%21PDF-E.pdf) allows a useful diagnostic for isolated, opaque thin screens.

For a 3.6 m high panel halfway along a 100 m path between 1.22 m antennas, the first Fresnel radius is 2.9 m. An ideal top edge alone gives 15.0 dB. Including both side edges gives average diffraction estimates of 7.4 dB at 2.5 m width, 12.3 dB at 7.6 m and 14.8 dB at 36 m. These are ideal free-space screen calculations. An actual truck has thickness, ground clearance and nearby vehicles. A stage has hanging arrays and open trusses as well as opaque panels. Applying these numbers directly to all objects would be misleading.

**Highest-value field checks**

1. Compare matched open, wooded and sloping paths at 100, 300 and 500 m. Repeat with one elevated end, holding radio model and orientation fixed. Test a second day or route before changing the ground coefficient.
2. Measure identical stage-to-stage points during low and high attendance. Check channel energy, packet counts, received power and both directions to separate interference from obstruction.
3. Compare reception across the side and end of a parked service vehicle and around a stage wing. Include an adjacent clear line. Record width, lower edge height, clearance and whether the equipment is operating.

### Reproduce the ground comparison

Use a local checkout of the linked NTIA commit, Python 3.10+ with NumPy, Node.js and g++ on Linux. The [terrain profile generator](scripts/ground_profiles.mjs) provides the inputs to the [ITM comparison](scripts/compare_itm.py). The comparison compiles in a temporary folder. It changes only Windows include separators and the DLL export attribute for portability.

```sh
node scripts/stage_profiles.mjs
node scripts/ground_profiles.mjs | python scripts/compare_itm.py ../itm
```
