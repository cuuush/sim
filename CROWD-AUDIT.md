# Crowds, movement and GPS

**Check the recorded online count and channel order before changing how often people walk.** In one controlled hour, those two inputs mattered more than the extra GPS traffic from a single set ending. The clock test measures original requests to queue packets. Computing airtime also requires queue admissions, forwarding, cancellations and collisions.

## When are people actually at the stages?

The current afternoon and peak-night distributions assume several busy stages. The [Friday 2026 timetable](https://edmidentity.com/wp-content/uploads/2026/06/Electric-Forest-2026-Friday-Set-Times.jpeg) shows why we removed exact clock times from the two scenarios.

* Tripolee gates opened at noon and venue gates at 2 pm. Model a camp, Main Street and entry crowd separately before simulating those hours.
* The afternoon layout assigns 5,250 listeners to Ranch and 2,310 to the Observatory. Friday’s first sets there started at 4:30 pm, after the 4 pm time the simulator used to show. Waiting crowds are possible, but the model gives no evidence for their size.
* The peak-night layout places 11,700 people at Sherwood Court. On Friday night there was a break from midnight until 2:15 am there. The simultaneous-headliner distribution works best as a stress case.

The destination model weights stages by their initial audience share. No artist timetable drives stage choices, destination changes or departure times. Campers and people assigned to paths or gates stay still. Stage departures eventually stop in continuous playback.

## What controls the GPS burst?

We ran 500 EF27 client clocks with separate phases, a fixed input of 120 online nodes per handset, all groups sharing precise positions, forest-chat second, 120 s GPS fixes and a clear meter. Each request entered its queue. No received messages changed the precision used by the clock. Movement came from actual simulated routes in each crowd. Both snapshots use 50,000 people, seed 42 for radios, 2025 for the crowd and Medium Turbo.

| Ten-minute window | Afternoon requests | Night requests | Busiest night minute |
| --- | ---: | ---: | ---: |
| Stationary | 241 | 241 | 30 |
| During sets, 5% depart | 249 | 261 | 32 |
| Sherwood ends, 40% depart there | 276 | 312 | 46 |
| Same, 30 s GPS fixes | 280 | 323 | 43 |
| Same, 120 s fixes and meter held at 30% | 37 | 82 | 21 |
| Every set ends, 40% depart each | 351 | 484 | 73 |

The 82 requests at a fixed 30% meter comprised 47 fresh-fix triggers and 35 secondary copies. In the pinned [EF27 source](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L678-L745) the periodic poll waits when the meter reaches 25%. The [fresh GPS callback](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L823-L876) can still trigger a primary and a due secondary. Holding the meter high continuously is a diagnostic extreme.

## A bigger uncertainty than walking

The [firmware](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NodeDB.cpp#L3899-L3911) counts database entries seen within [two hours](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NodeDB.h#L196). The simulator freezes the number of potentially audible one-hop senders at startup to estimate that count. A physically audible radio may be silent. A radio that moved away or reached the receiver through a relay can still be in its database.

* In the stationary, clear-meter check, changing the count from 120 to 40 increased total original GPS requests per hour from 1,474 to 3,000. Secondary copies remained at 1,000.
* With 120 entries, putting the coarse channel first reduced total requests to 1,081. The stationary check considers the first enabled channel even though the private channel has greater precision.
* Perfect fixes omit movement between adjacent coordinate cells from GPS noise. With independent errors of 5 m radial RMS on 120 s fixes, stationary coarse copies rose from 1,000 to 1,239 in the afternoon and 1,233 at night. With 0.9 correlation from one error to the next they reached 1,115 and 1,111. No 200 m movement trigger fired. [Measurements under forest canopy](https://pmc.ncbi.nlm.nih.gov/articles/PMC8838512/) found substantial receiver variation, with 4.56 m DRMS on the best smartphone. These synthetic errors illustrate a mechanism. Neither the error magnitude nor its correlation has been established for the two tracker cards.

## Where the moving crowd breaks down

In the peak-night all-sets test, a 3 × 3 m cell near the approach between Tripolee and Ranch (1087, 837) briefly contained 76 people at six minutes, or 8.4 people/m². The initial maximum was 28 in a cell, and the highest count with only Sherwood ending was 44. Sampling used ten-second intervals. The [speed model](web/set-motion.mjs) slows walkers from starting density in a 12 × 12 m area. It recovers speed with elapsed time even as the path ahead fills. Arrivals can overlap stationary visitors. Do not infer a safe queue capacity from these results.

A [Roskilde study](https://arxiv.org/pdf/1306.3133) found recurring groups using Bluetooth co-occurrence. [Observations of pedestrians](https://doi.org/10.1371/journal.pone.0010047) found lower speeds in larger groups. Neither establishes the fraction of Electric Forest friends who travel together. The simulator shares choices for half the visitors in a 10 m square. It gives no speed penalty to larger groups and does not guarantee a squad leaves together.

## How often does body placement change a link?

We tested the same 5,000 sampled handheld-to-handheld directions per snapshot, retaining shadowing and checking each receiving radio’s sensitivity. The baseline cleared 1,151 directions in the afternoon and 1,339 at night. A change can move a path above or below sensitivity. No other packets or relays were present.

| Change from baseline | Afternoon directions changing outcome | Night directions changing outcome |
| --- | ---: | ---: |
| Turn the sender around | 175 | 81 |
| Lower both radios by 30 cm | 242 | 112 |
| Move both inside backpacks | 193 | 99 |
| Lower surrounding body-blockage heights by 40 cm, radios unchanged | 144 | 60 |

The last row is an assumed posture change. Loss from the surrounding crowd alone exceeded 23 dB on 1,033 afternoon and 3,414 night paths, close to the assumed 24 dB ceiling. The [Tomorrowland study](https://pmc.ncbi.nlm.nih.gov/articles/PMC7249162/) reported peaks of 19.6 and 19.0 dB in **mean attenuation over fixed links** on two days, with most Main Comfort radios about 1–1.6 m high. Those peaks cannot set a per-path cap at Electric Forest. The weighted density integral, endpoint facing penalty, open-gallery heights and posture remain estimates.

**Measure next.** At the same tracker and location, record online-node count, configured channel order, actual fixes and accuracy, precision-cell changes, fresh and periodic transmissions, local meter and queue failures. Repeat in camp, on a forest trail and in a crowd. Compare anonymous 30-second exit counts against the official set times. Test both directions at measured mounting heights on walkable paths, with people facing toward and away from one another.

Reproduce the checks with `node scripts/dynamics.mjs`. All results describe one seeded layout. The experiment does not calibrate channel utilization to any target.
