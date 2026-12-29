# The hill at Water Road

**The simulator picks up a 4.9 ft climb on the walk toward Ranch Arena.** The pavement at the [Giving Tree crossing](https://cuuush.github.io/sim/?map=givingtree) is fairly level. Walking from Tripolee, you pass a small crest about 25 m beyond the road, dip down, then climb from 65 to 115 m past the crossing. A 15 m stretch of that climb has a 7.3% grade.

![Elevation on the walk from Tripolee to Ranch Arena, showing the crest, dip and 4.9 ft climb after Water Road](charts/water-road.svg)

## Where is the steep bank?

There is a second, steeper slope 45 m south of the crossing. The east verge drops nearly six feet there. At the crossing, the road and the points 15 m to either side differ by only 0.2 m.

| Section | Simulator | USGS 1 m grid |
| --- | ---: | ---: |
| Tripolee approach, 180 to 20 m before crossing | +1.0 m | +1.11 m |
| Ranch climb, 65 to 115 m past crossing | +1.5 m | +1.43 m |
| Water Road, 50 m south to 50 m north | +1.5 m | +1.46 m |
| South bank, road centre to 15 m east | −1.8 m | −1.85 m |

## Can the crest weaken a signal?

For two cards 1.22 m high, one 60 m before the crossing and the other in the dip, the straight line clears the ground by just 17 cm. The hill intrudes into the space around that line where radio waves travel. The [radio model](web/rf.mjs) estimates **3.6 dB of extra terrain loss** here and 1.6 dB between the dip and the top of the climb. Both estimates drop to zero with both antennas at 3 m. Trees, crowds and interference can still affect reception.

## How to check

Run [`node scripts/water_road.mjs`](scripts/water_road.mjs) to regenerate the chart and radio tests. With Python and Rasterio installed, pass the local [USGS 1 m GeoTIFF](https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/MI_31Co_Oceana_2016/TIFF/USGS_one_meter_x55y482_MI_31Co_Oceana_2016.tif) as the first argument to compare elevations. Both grids use [the same 2017 survey](TERRAIN-AUDIT.md). The 3 m cells smooth sharp edges. Later grading and the exact route of temporary paths remain uncertain.
