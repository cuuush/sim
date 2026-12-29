# Six sources of uncertainty in the radio model

**For channel use, first check what the radio counted. For coverage, test both directions and move the radios a few metres.** Those checks address the biggest risks we found when interpreting the simulator. Entry queues also need a separate model before we can use this tool to predict a gate rush.

We tested the updated 2026 [venue map](STRUCTURES.md) with 50,000 attendees, 500 handhelds, ten camp radios and Medium Turbo. The results below come from code checks and controlled simulations. We have no simultaneous field measurements for these paths. The tests do not establish a festival-wide airtime target.

## What to trust

| Question | What the checks tell us |
| --- | --- |
| [Can I compare the meter to an observer?](#local-interference) | The meter arithmetic matched EF27. Which frames reached the observer is still a major uncertainty. |
| [Will a set change jam the gates?](#crowd-bottlenecks) | The model moves stage audiences. The same people remained in the gate queues throughout the test. |
| [Will a camp beacon hear my reply?](#card-orientation-and-beacon-mounts) | Even with an identical path, a return transmission can have 7–8.5 dB less margin in the model. |
| [Where should I put it?](#camp-lanes-and-service-parking) | Test several spots near the proposed mount. Regular parking rows create unusually clear paths. |
| [Are the sides of the stage blocked?](#stage-wings-and-production-gear) | The map includes the production core and mixing booth. We need heights and positions for the side equipment. |
| [What changes after rain?](#understory-and-wet-vegetation) | The canopy map cannot tell how much wet vegetation sits at backpack height. |

## Local interference

**The meter can miss a busy channel.** Detectable airtime is the fraction of the last 60 seconds covered by at least one signal above a listener’s threshold. [EF27’s meter](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/airtime.cpp#L35-L61) counts transmissions and completed reads in six rotating ten-second buckets. A duplicate or damaged payload can count. A lost header with no completed read earns nothing. The map listeners are passive, so they add no transmissions of their own.

We ran [100 controlled events](scripts/noise-probe.mjs) spaced 400 milliseconds apart. Each frame was 60 bytes on air, took 100.608 ms and reached the listener at −90 dBm. We gave the competing frame equal power.

| Frames per event | Detectable airtime | Meter | Time credited as bad reads |
| --- | ---: | ---: | ---: |
| One clean frame | 16.77% | 16.67% | 0 s |
| Two starting together | 16.77% | 0% | 0 s |
| Second starts 10 ms later | 18.43% | 0% | 0 s |
| Second starts 40 ms later | 23.43% | 16.67% | 10 s |

In the last case the receiver had acquired the first header before the second frame arrived. The collision spoiled the payload. The meter credited that damaged read in whole milliseconds. These deliberately extreme overlaps illustrate the counting rule. They give no estimate of how frequently festival traffic collides.

A [replay through EF27’s C++ counter](scripts/check_ef_meter.mjs) matched all **19,280 readings** to the millisecond for the afternoon and night runs. That verifies the arithmetic given the simulated radio events. It leaves open the question of which events a real receiver would produce.

The [simulator](web/network.mjs) uses a common noise increase across the grounds and a 6 dB capture rule for overlapping mesh signals. EF27 checks ongoing reception and uses chip-specific channel detection on the [LR1110](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR11x0Interface.cpp#L711-L781) and [LR2021](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR20x0Interface.cpp#L763-L815). Turning up global noise also changes simulated forwarding delays. It cannot reproduce local bursts or receiver overload.

**Field check.** Record local counters, in-band power, header errors, bad reads and duplicates simultaneously at a stage and in camp. Include modem settings, uptime and known test sends. [Remote telemetry](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/Telemetry/DeviceTelemetry.cpp#L24-L51) can omit busy periods. Compare the same device, location and time window before adjusting the model.

## Crowd bottlenecks

We tracked individual positions in all four security queues every five seconds for a ten-minute Sherwood Court set change. **Nobody entered or left those queue rectangles.** Afternoon counts stayed at 531 at GA and 34, 36 and 34 at the three Good Life entrances. At night they stayed at 24, 1, 6 and 3. Counts include bystanders. The [route planner](web/set-motion.mjs) selects walkers from seven stage audiences. It leaves people assigned to paths, gates and camps in place.

[Moving radios](web/moving-links.mjs) update position every five seconds. The surrounding crowd on those paths uses the nearest minute, which can be 30 seconds early or late. We recomputed crowd loss every five seconds for nine 12 m paths at backpack height. The table shows absolute differences from that reference, with 1,089 comparisons per crowd.

| Crowd | Median difference | 95th percentile | Maximum | 95th percentile if updated every 15 s |
| --- | ---: | ---: | ---: | ---: |
| Afternoon | 0.16 dB | 1.77 dB | 5.00 dB | 0.98 dB |
| Peak night | 0.36 dB | 4.06 dB | 8.35 dB | 2.04 dB |

The biggest difference occurred 210 seconds into the night run on the Tripolee–Ranch approach. These numbers measure the effect of sampling frequency in one simulated crowd. They do not measure field error or imply a particular change in channel use.

**Next check.** Try refreshing changed crowd cells every 15 seconds during departures, keeping each wearer’s own density contribution aligned with their location. Benchmark delivery and phone workload. At each gate, record arrivals, exits, open lanes and line length every 30 seconds. Use actual processing rates to test queue buildup and drainage on another set.

## Card orientation and beacon mounts

**Hearing a camp beacon does not guarantee a reply will get back.** At 24.5 dBm camp power and 20 dBm handheld power, the model gives the downlink 7.2 dB more margin for a T1000-E and 8.5 dB for an X1. That includes [modeled receive thresholds](web/receivers.mjs) of −123.51 dBm at camp, −126.2 dBm for the T1000-E and −127.5 dBm for the X1.

The camp threshold is generic. [RAK’s kit](https://store.rakwireless.com/products/meshtastic-1w-lora-booster-kit-rak3401) includes a receive amplifier and filter. [EF27’s build notes](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/BUILD.md#L67-L75) leave the exact board uncertain. Camp map labels sample a direction-averaged handheld at that spot.

Both [T1000-E](https://wiki.seeedstudio.com/t1000_e_intro/) and [X1](https://wiki.seeedstudio.com/meshtracker_x1_intro/) use internal antennas. Both get −2 dBi in the model. Turning a wearer from facing away to facing the other radio raises assumed body loss from 2.75 to 8.25 dB for an exterior clip and from 4.13 to 9.63 dB inside a pack. The [camp antenna](https://docs.rakwireless.com/product-categories/meshtastic/wismesh-starter-kit-rak3401/overview/) gets 2 dBi without a separate cable, tilt or metal canopy correction.

**Field check.** Swap cards on the same wearer and rotate in 90° steps. Compare an exterior clip, bottle sleeve and inside-pack placement at equal height. At camp, keep the cable and height fixed while moving the antenna away from the metal canopy. Test height separately. Alternate transmission directions and record misses.

## Camp lanes and service parking

**Moving one endpoint 3 m along its aisle changed modeled roof loss by at least 6 dB on 271 of 480 paths.** The [parking generator](web/vehicles.mjs) aligns adjacent rows with 5.5 m aisles. The [GA aerial](https://aegwebprod.blob.core.windows.net/content/electric-forest/2025/photo-carousels/ga-amenities/1.jpg) supports rows of cars. The [pass guide](https://www.electricforest.com/pass-types/) gives approximately 12 × 35 ft per GA car site. Actual row offsets, RV mixtures and companion parking remain uncertain.

We sampled 120 positions on each of four Camp Bass aisles. Each test subtracted a calculation with the same path and parked roofs disabled. There was no crowd or packet traffic in this comparison.

| Path of about 54 m | Median extra loss | Zero extra loss |
| --- | ---: | ---: |
| Along an aisle at 1.22 m | 0 dB | 480/480 |
| Across two aisle spacings at 1.22 m | 9.5 dB | 225/480 |
| Across, receiver raised to 3 m | 3.3 dB | 229/480 |
| Across, receiver shifted sideways 3 m at 1.22 m | 12.8 dB | 34/480 |

Service trucks have a separate geometry issue. Across 50,000 handheld-to-camp paths, exact horizontal intersections identified 6,986 paths through at least one of the 41 vehicle footprints. The [1.5 m grid](web/structure-loss.mjs) missed 346 and marked 387 more where the line cleared every truck. Whether those differences matter for delivery depends on height and signal margin.

**Next check.** Compare continuous truck intersections to grid sampling in the link budget. Repeat camp placement tests with several parking alignments. Measure paths along and across real aisles at backpack and canopy heights before ranking sites.

## Stage wings and production gear

All three main stages have a production core, mixing booth and backstage equipment. The footprints omit separate speaker arrays, LED wings and low speaker stacks. The photographs show their presence but cannot establish the gaps underneath.

To find potentially sensitive paths we placed an imaginary 5 × 1 m strip just beyond each end of the three stage fronts. We counted paths through a strip that missed all three cores. We assigned no signal loss to the strips.

| Direct links to camp | Afternoon | Peak night |
| --- | ---: | ---: |
| Crossed a strip, out of 25,000 | 106 | 132 |
| Crossed a strip and exceeded camp sensitivity | 24 | 44 |
| Handhelds whose only audible routes to camp crossed strips, out of 2,500 | 2 | 18 |

The test suggests a localized risk near stage edges. It excludes handheld relays, reflections and interference. Measure the lower and upper edges of solid screens, then compare paths on each side during setup and a set. Record idle noise to distinguish physical screening from interference.

## Understory and wet vegetation

The [canopy map](TREES.md) combines 2017 lidar with 2022 imagery. The model assigns the same loss below open trunks and dense brush under the same crown. Unmapped brush contributes none. These simplifications can bias different links in opposite directions.

[ITU-R P.833-10](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.833-10-202109-I%21%21PDF-E.pdf#page=5) describes the curve using 949 MHz mixed woodland measurements with one terminal in the woods. Applying it near 915 MHz to several tree stands is an extrapolation. The roughly 20% change discussed there concerns the loss rate for leaf-on versus leafless trees. It supplies no rain adjustment.

On a 259 m Sherwood path, 223 m of modeled woodland produced 20.16 dB of vegetation loss. Halving the effective depth gave 13.54 dB. Raising the per-metre rate 20% gave 21.74 dB. Raising the entire loss by 20% gave 24.19 dB because the current slider also raises the ceiling. These are sensitivity tests.

**Field check.** Compare clear-trunk, brushy and open paths when dry and after rain. Hold crowd density, fence crossings and orientation as constant as possible. Record misses as well as signal levels. Verify any adjustment on separate routes and days.

## Reproduce the checks

Run these commands from the simulator repository. The [camp and stage checks](scripts/camps-obstructions.mjs) use five radio layouts per scene, seeds 42–46. The [crowd check](scripts/gates-probe.mjs) uses radio seed 42, with 40% leaving Sherwood and 5% leaving other stages. The crowd seed is 2025. The last command needs a local EF27 Git checkout containing commit `5741a58` and a C++17 compiler.

```sh
node scripts/camps-obstructions.mjs
node scripts/gates-probe.mjs
node scripts/noise-probe.mjs
node scripts/check_ef_meter.mjs ../firmware --current
```

See also the [fence comparison](STRUCTURES.md#what-happened-in-the-simulation) and the [guide to airtime readings](CHANNEL-USE.md).
