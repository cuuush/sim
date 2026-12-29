# Electric Forest 2026 structure estimates

The web map and radio model share **269 estimated footprints** covering 18,401 m². Named presets saved before the venue update retain the earlier 247 footprints (16,414 m²) and original crowd layout. Older autosaves inherit the new venue layout. The published maps locate clusters of activity. No surveyed stall plan, truck inventory or measured wall losses were available. Use **Advanced → 2026 buildings and vendors** to test how the assumed obstructions affect a link. The map layer switch only hides their drawings.

## Explore the venue

Open the [venue view](https://cuuush.github.io/sim/?map=venue) to see the crowd before selecting a radio. The map button opens **Zoom to**. Pick a stage, the forest or the full site. Tap empty ground to clear the signal overlay. Use **Aerial** to compare the illustrated view with the underlying clearings.

The [2025 site map](https://edmidentity.com/wp-content/uploads/2025/06/full-map-final.jpg) and the [2026 venue guide](https://edmidentity.com/wp-content/uploads/2026/06/Electric-Forest-Venue-Map.jpg) agree on the general direction of the three main stages. We kept the aerial grid at 1.5 m per unit because the guides enlarge popular landmarks. The meadow and bright concourse greens come from open areas of the 2026 guide. Center Stage and Wander Whirled occupy the former Carousel Club area.

At overview zoom, stage illustrations, a Ferris wheel, compass, hedge pattern and service symbols help orient the viewer. The fork and market symbols each represent a row of booths. Zoom in for scale roofs. Only the registered footprints contribute structure loss. Use official festival maps for navigation or help on site.

## How the festival references shaped the map

We compared the [2024 guide](https://edmidentity.com/2024/06/16/electric-forest-2024-set-times/), [2025 map](https://edmidentity.com/wp-content/uploads/2025/06/full-map-final.jpg) and [2026 guide](https://edmidentity.com/wp-content/uploads/2026/06/Electric-Forest-Venue-Map.jpg) against the aerial. We used the latest guide for event facilities. Photographs helped distinguish buildings, open floors and stage fronts.

* [Sherwood Court](https://cuuush.github.io/sim/?map=sherwood) has an audience southwest of the stage, accessible viewing, two restroom areas, service vehicles and an approach from Good Life. [Stage photos](https://edmidentity.com/2025/06/27/electric-forest-review/) informed the façade. The [Good Life pass descriptions](https://www.electricforest.com/pass-types/) and maps informed three entrances, at Sherwood Court, the forest and the north side of Ranch. The gates mark estimated checkpoints on the venue side.
* [Sherwood Forest](https://cuuush.github.io/sim/?map=forest) has a roughly square Observatory lawn with a cut corner at the trail and [side galleries](https://edmidentity.com/2022/07/09/electric-forest-2022-review/). [Grand Artique photos](https://grandartique.com/gallery/) inspired the central stage, timber wings and courtyard. The three enclosed shop sections count as buildings. At [Honeycomb](https://edmidentity.com/2026/08/02/costa-lowdown-interview/), people can stand behind the booth as well as in front.
* The festival's [experiences guide](https://www.electricforest.com/experiences-and-activities/) informed the living arches around Center Stage and hammock areas. Wander Whirled has individual hedge runs visible at close zoom. The poster inspired the lake creature. The exact maze layout is illustrative.
* The [2024 Tripolee aerial](https://edmidentity.com/wp-content/uploads/2024/06/EF2024_0621_172450-1280_ALIVECOVERAGE-1024x683.jpg) shows a wide audience toward the Ferris wheel. The simulated crowd thins toward the back. [Main Street](https://edmidentity.com/2024/06/15/electric-forest-side-quests/) has through traffic, shoppers at both rows of stalls and short queues near kitchens.

Each attendee contributes to the crowd density used for radio paths, including someone in a hammock. Hedges and restroom banks constrain walking. We have no measured signal losses for these temporary features, so the model adds no separate attenuation for them. Decorative lights, flags, galleries and the lake illustration have no radio effect.

## What the map shows

| Fill | Registry kind | Count | Combined footprint | Model height |
| --- | --- | ---: | ---: | ---: |
| Blue-gray | `building` | 24 | 5,339 m² | 3.2–7 m |
| Stage-specific roofs | `stage` | 8 | 2,982 m² | 5–11 m |
| Amber, teal awnings | `vendor` | 98 | 4,169 m² | 3–4 m |
| Orange, red awnings | `food` | 75 | 1,915 m² | 3.4–4 m |
| White | `truck` | 23 | 437 m² | 3.6 m |
| Cream | `tent` | 41 | 3,559 m² | 3–5 m |

[The registry and drawing code](web/structures.mjs) use one center, width, depth, orientation and height per object. The vendor category includes retail booths, bars, lockers and stores. Food rows include kitchen equipment and steel prep counters. Tents include lighter covers, service points and four apparently open horse arena stands. Personal camping tents are outside this inventory.

Zoom in on **Main Street** to see food on the north side and market stalls to the south. The aisle stays open. Each vendor or food symbol on the guides anchors one row of eight adjoining booths. The venue guide has five retail and six food symbols. The campground guide has three of each. This gives 64 retail and 72 food booths, each with its own RF footprint. The other 34 vendor footprints include 24 separate facilities and ten blocks of adjoining Main Street shopfronts. Three food facilities stand alone. The registry records the source pixel of each icon on the 960 × 1,200 venue and 1,638 × 2,048 campground guides. We assume 10 × 20 ft retail and 12 × 20 ft food booths. Neither the count per symbol nor the dimensions are surveyed. Individual burners, tables, seams, shadows and truck details have no separate radio effect.

### Canopies and Lucky Lake

Zoom into occupied car pitches for fabric shelters. Each car and shelter shares one cached image. The two dry tent strips at Lucky Lake have 301 illustrative pitches with aisle breaks. The [pass options](https://electricforest.com/pass-types/) allow several camping arrangements. The number and locations of car or RV passes at Lucky Lake remain unknown, so those strips have no extra vehicle losses. Fabric shelters add no blockage to the metal roof model. The vehicle layer controls both cars and these tents.

## What the trucks represent

For this scenario, ten food locations and seven other vendors have a parked metal box truck behind them. Each truck measures 7.6 × 2.5 m and leaves a 2.4 m service gap behind the row. Its long side runs parallel to the booths. The loading side, setback, dimensions and number of trucks are assumptions. The guides give no verified vehicle locations. In addition to the vendor vehicles listed below, the web model places two production trucks and a service tent behind each of Ranch Arena, Sherwood Court and Tripolee.

| Area | Food locations | Trucks | Placement in the model |
| --- | ---: | ---: | --- |
| Main Street | 2 | 4 | Behind two northern food rows and two southern market rows |
| Tripolee and Ranch | 2 | 5 | Behind both food rows, two markets and Ranch merchandise |
| Forest and Wander Whirled | 3 | 1 | Behind Wander Whirled food. No truck assumed at Gingerbread Haus or the south forest clearing |
| Sherwood Court | 2 | 2 | Behind the southern and eastern food rows |
| Good Life | 2 | 2 | Behind village food and Woodland Kitchen & Bar |
| Other camp hubs | 1 | 3 | Behind the Barn Concessions and the Higher Love and Golden Road stores |

The [radio model](web/rf.mjs) samples each footprint on a [1.5 m grid](web/structure-loss.mjs). It compares the roof height above local ground to the sloping radio path. Each footprint contributes its highest diffraction estimate. Of the additional losses above terrain and parked cars, only the strongest contributes to the link budget. The model assumes a larger screened fraction for a truck (97%) or food row (80%) than for retail (50%) or a light cover (15%). These values describe how much power encounters the obstruction. Actual attenuation depends on clearance. A path through the service gap can still graze a roof because of raster resolution.

For each object, let `D` be its positive excess diffraction in dB and `f` the screened power fraction. The estimated added loss in dB is `−10 log10((1 − f) + f × 10^(−D/10))`. Buildings use 95% and stages 85%. This approximation combines power through the gaps with diffracted power. It avoids charging the same obstruction at every grid point. The strongest excess along a path can understate the combined effect of several separated obstacles.

## Sources

* [Electric Forest 2026 maps and food guides, June 22](https://edmidentity.com/2026/06/22/electric-forest-2026-set-times-essential-info-and-maps/) includes the [venue map](https://edmidentity.com/wp-content/uploads/2026/06/Electric-Forest-Venue-Map.jpg) and [campground map](https://edmidentity.com/wp-content/uploads/2026/06/Electric-Forest-Camping-Map.jpg). These guides show which side of a path or stage contains a cluster. Their icon sizes and spacing vary for legibility.
* The [food roster](https://edmidentity.com/wp-content/uploads/2026/06/EForest-Food.jpeg), [immersive food and drink roster](https://edmidentity.com/wp-content/uploads/2026/06/EForest-Immersive-Food.jpeg) and [festival prep guide](https://www.electricforest.com/forest-prep-guide/) support food and beverage activity in the venue and campgrounds. The roster lists names alphabetically. It supplies neither stall locations nor dimensions. Named sites such as Gingerbread Haus use map symbols.
* The [September 2022 USDA NAIP aerial](web/data/aerial.jpg) supplies positions and approximate extents for likely permanent roofs. The [terrain builder](scripts/build_site.py) records the National Map export bounds. [USGS 3DEP returns from April 2017](TREES.md) provide an older, independent height check. Both surveys predate the festival layout.
* The [festival aerial photos](https://www.electricforest.com/) illustrate the clearings and wooded perimeter. The [festival pass comparison](https://www.electricforest.com/compare/) confirms dedicated Good Life entry. A [2026 attendee account](https://exronmusic.com/2026/07/04/electric-forest-2026-magic-festival/) describes Main Street shops and food. These are qualitative references for the type of activity in each area.

## Registration

East increases x and south increases y. In NAD83 / UTM zone 16N, easting is `549500 + 1.5 × x` m and northing is `4820200 − 1.5 × y` m. The 3,600 × 3,600 aerial covers **0 to 1,800** on both axes. Divide native pixel coordinates by two. The 3 m terrain grid covers **60 to 1,740** after trimming 90 m from each edge. Using that trimmed extent on the original photograph would misplace roofs. Width, depth and height are meters. Angle is clockwise from east along the width.

Temporary features were aligned locally against [stage fronts, paths and roads](web/scene.mjs), [gates](web/footways.mjs) and [camp interiors](web/camping.mjs). A single scale for the entire poster would distort distances between camping, the forest and the stages. The coordinates below are map units.

| Landmark | Reference | Estimated center | Size in meters |
| --- | --- | --- | --- |
| Ranch Arena | Front (1248, 776) | (1255, 775) | 38 × 20 |
| Sherwood Court | Front (1240, 318) | (1243, 312) | 36 × 19 |
| Tripolee | Front (1042, 1015) | (1048, 1018) | 38 × 19 |
| Center Stage in Wander Whirled | West stage area (1123, 314) | (1123, 309) | 20 × 13 |
| The Observatory | Front (1253, 549) | (1253, 545) | 15 × 10 |
| Honeycomb | Front (1304, 597) | (1305, 594) | 12 × 8 |
| Grand Artique Trading Post | Front (1170, 565) | (1170, 562) | 14 × 8 |
| Good Life Stage | Village edge south of gate (1355, 623) | (1350, 706) | 18 × 11 |
| Main Street north food west | Path near (722, 998) | (722, 982) | 29.26 × 6.10 |
| Main Street southwest booths | Path near (710, 998) | (710, 1021) | 24.38 × 6.10 |
| Back 40 main roof | Aerial pixel (2880, 2338) | (1440, 1169) | 38 × 24 |

The first seven rectangles sit behind the existing audience fronts. The west stage uses the older Carousel Club area as an approximate anchor for the 2026 Center Stage. Good Life Stage is located from the village boundary and eastern entrances. These two positions are particularly uncertain. Stage dimensions cover the production core. Open truss wings, speaker towers and dance floors are outside the footprint. The height represents equipment or canopy that may obstruct a path. It excludes tall, mostly open rigging.

The campground map places sponsor clusters 1–3 along Main Street. The venue guide places 4–8 near Tripolee, 9–13 south of Ranch, 14 north of Ranch and 15 near Sherwood Court. Short blocks with openings represent these locations. Food, bars, lockers, medical tents, stores and camp service pods follow the same local alignment. A pod gets one compact service block. Off-site shuttle destinations, satellite parking, the Ferris wheel, water taps and hammock icons add no walls.

## Venue trails

The [2026 trails](web/footways.mjs) follow the concourse from Main Street through Tripolee to the southern Ranch market. Narrower paths pass the forest stages, continue around the edges of Sherwood Court and reach three Good Life entrances. The illustrated guide obscures some junctions with trees and icons, so the exact curves, gate positions and widths are estimates. Both map styles use the same geometry. The [trail test](simtests/footways.test.mjs) checks that the drawn aisles clear the structure footprints.

The [web crowd sampler](web/venue-crowd.mjs) leaves 4 m around stage roofs and 25 cm around other footprints in the starting scene. The main audiences widen from a line 4.1 m in front of each stage face, clipped to the paths and clearings. The front, middle and rear density weights use distance along that same axis. These are estimates of usable space. All three movement settings use the same trail network on the 2026 map. People leave at different times and finish their trips even after the departure window closes. The [movement guide](MOVEMENT.md) explains the assumptions.

The [stage checks](simtests/venue-guide.test.mjs) measure the strip within 10 m of the stage face, between the two ends of the roof. The following are reproducible model counts for the default 50,000-person crowd, before anyone walks. They are estimates, and the guides do not provide measured occupancy.

| Stage | Crowd side | Estimated depth past rail | Afternoon total | Within 10 m | Peak night total | Within 10 m |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Ranch Arena | West | 190 m | 5,250 | 253 | 14,400 | 578 |
| Sherwood Court | Southwest | 226 m | 4,200 | 94 | 11,700 | 254 |
| Tripolee | Northwest | 184 m | 3,990 | 94 | 10,800 | 221 |

The [visitor model](web/public-spaces.mjs) allocates 32% of afternoon path visitors and 24% at peak night to wooded areas. These shares include up to 2% of path visitors in hammocks across five groves. Another 12% by day and 8% by night browse Main Street. If a position is blocked, the sampler retries and can fall back to a path. These are assumptions about the path population, which totals 12,500 by day and 2,000 at peak night in the default simulation.

The afternoon snapshot assigns up to 4% of the path population to ten GA entry lanes and 0.4% to each of the three smaller Good Life entrances. Late at night these shares fall to 0.5% and 0.05%. GA lines can extend 51 m and Good Life lines 17 m. Each lane is 1.25 m wide. The remaining visitors spread along trails in proportion to length and width. Lane dimensions, crowd shares and timing are assumed. The simulator does not model security throughput.

## Checks and limitations

* The [structure tests](simtests/structures.test.mjs) verify each footprint on the radio grid and rule out overlapping interiors. The [crowd tests](simtests/crowd.test.mjs) check the initial 50,000 attendees in the afternoon and peak night snapshots for clearance from cars, stage rails and other structures. Extreme custom crowd densities can exhaust the placement retries.
* To repeat a roof check, sample the final byte grid in `web/data/site.bin.gz` on a 3 m lattice centered on the rectangle and rotated along its axes. Include offsets up to half each side. Use column `floor((x − 60) / 2)` and row `floor((y − 60) / 2)`. The Back 40 main roof had 116 positive samples out of 117 with a median height of 5 m. The pool wing had 41 of 45 with a median of 5 m. The Clay Road long roof had 47 of 55 with a median of 6 m. Nearby trees can raise these values. The grid filters out returns below 4 m. For some bright roofs, including both northeast and south roofs by the horse arena, the older grid supplies no positive height evidence. Low-confidence estimates generally use 4 m.
* The photographs cannot establish which sidewalls were open, which vehicles served food, or which material blocked a signal. Canopy classification may include roof edges. Small location errors matter most for a path grazing a corner or passing through a narrow gap. Crowd placement and walking routes are approximate.
* A missed delivery alone cannot identify a blocking wall. Check competing traffic, elevation and tree cover. For a critical link, measure signal level and delivery on both sides of the suspected obstruction at the intended radio heights. A current site plan, field observations of materials and matched link readings would improve these estimates.
