# Choosing an Electric Forest mesh profile

These are planning estimates from synthetic traffic at Rothbury. Use the [EF Mesh settings](https://efmesh.com/docs/recommended-settings.html) for compatibility with the festival network. The simulated baseline is **MediumFast, three relay hops, CLIENT, 20 dBm handhelds**, and the [draft EF27 position policy](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L8-L41). Keep the fleet on the same modem, frequency slot and channel configuration. A different preset needs a coordinated test.

## Current simulations

The [traffic report](TRAFFIC.md) covers the interactive seven-stage layout and a three-headliner stress case. For the seven-stage surge, MediumTurbo reduced the mean 95th-percentile time to start a broadcast from 69.1 to 31.0 seconds compared with MediumFast. Its mean delivery fell from 64.5% to 54.8%. Check distant routes before trading range for airtime.

The [growth study](GROWTH.md) compares 500 and 800 wearers, varying chat activity and camp installations on the same terrain.

The [Higher Love outage study](BEACONS.md) compares five camp clients with four, one and none using the same traffic requests. Check **Crowd & radios → Camp coverage** for your current placements, uplinks and battery budget.

## Earlier preset and message-rate results

The preset and load sweeps below were recorded at [revision 716d3e1](https://github.com/cuuush/sim/tree/716d3e1). They retain the original crowd, 30 dBm camp assumption and scheduler for comparison. Use the current outage report for the US kit. The current simulator ages the airtime counters before simultaneous requests and limits queue eviction to higher priorities. These changes can affect individual outcomes and averages.

**Try five elevated camp clients first, then test ten for the hardest edges.** In the lone-camper test the same Ranch Arena sender reached the camper in Camp AC on **0/40, 14/40, 33/40 and 40/40** MediumFast broadcasts with 0, 1, 5 and 10 clients respectively. These are eight broadcasts on each of five seeded layouts. The trials share terrain, shadowing and traffic within a run. The last result cannot guarantee coverage. Check both directions with the return-DM scenario.

**MediumTurbo is the first alternate preset worth a coordinated trial.** Its 500 kHz bandwidth halves MediumFast airtime at a cost of about 3 dB of modelled sensitivity. ShortFast buys more headroom at a cost of about 5 dB relative to MediumFast. The long presets improve some individual links, but the airtime cost suppresses many position packets.

### Normal night and stage change

The [festival sweep](out/festival.csv) has 755 configurations and seed combinations. These rows average seeds 42–46 with 500 handhelds, 50,000 people, five camp clients at 5 m, three relay hops, all handhelds eligible to forward and the default message rate. During stage change the crowd moves and generates smart position updates. No extra text surge was added.

| Preset | Normal text reach | Normal busy | Stage change text reach | Stage change busy | Positions held during change |
|---|---:|---:|---:|---:|---:|
| ShortFast | 85.5% | 9.5% | 84.8% | 29.4% | 26.7% |
| MediumTurbo | 92.3% | 15.2% | 87.8% | 34.9% | 47.9% |
| MediumFast | 90.9% | 27.1% | 87.1% | 46.5% | 67.6% |
| LongTurbo | 91.2% | 39.4% | 86.1% | 51.1% | 91.4% |
| LongFast | 88.9% | 45.6% | 89.6% | 54.8% | 95.8% |

Text reach is the fraction of other handhelds decoding a background broadcast, averaged over texts and then layouts. It excludes the eight dedicated probes. Busy is the average of each run’s median across handhelds. Positions held is the fraction of all due position requests still blocked by the local load gate at four minutes. Requests blocked briefly and subsequently released count once. The number due varies with the preset and congestion scaling.

- **Relay limit.** Reducing MediumFast from three to two relay hops reduced normal busy time from 27.1% to 22.1% and text reach from 90.9% to 79.5%. Three is a reasonable starting point.
- **Distribution.** MediumFast direct reach from the selected sender fell from 42.1% at night to 24.4% in the afternoon. Its mean eight-probe mesh reach was 95.5% and 97.7% respectively. A single well-connected sender can paint an optimistic picture of the whole network.
- **Noise.** Adding 10 dB to the assumed noise floor reduced normal text reach to 77.3% on MediumFast, 79.1% on MediumTurbo and 76.4% on ShortFast. Small differences deserve field checks, especially for interference on wider channels.
- **Charging.** With a GPS fix every 120 seconds, normal MediumFast median runtime by device averaged 41.1 hours for a T1000-E and 87.4 hours for an X1. Plan for daily charging on the older cards. These projections assume continuous operation, manufacturer currents and 85% usable capacity.

### Increasing message demand

The separate [load sweep](out/load.csv) uses three of those layouts, seeds 42–44, for 75 runs. It holds everyone in the night distribution and applies identical text demand to the five presets at each rate. Average text demand includes direct messages and goes from 0.66 per person per hour at 1× to 19.8 at 30×. At 0× the other packet types and eight probes still run.

| Preset | Busy at 1× | Busy at 5× | Busy at 15× | Busy at 30× | Text reach at 5× | P95 wait at 5× | Positions held at 5× |
|---|---:|---:|---:|---:|---:|---:|---:|
| ShortFast | 10.0% | 16.6% | 29.0% | 45.2% | 87.0% | 0.4 s | 0.0% |
| MediumTurbo | 16.1% | 26.8% | 43.6% | 60.9% | 86.5% | 0.8 s | 4.3% |
| MediumFast | 28.2% | 40.6% | 64.8% | 78.1% | 84.0% | 1.6 s | 65.1% |
| LongTurbo | 39.7% | 64.3% | 83.0% | 89.3% | 69.4% | 10.8 s | 96.7% |
| LongFast | 46.9% | 73.2% | 85.4% | 88.8% | 61.1% | 44.2 s | 99.4% |

Here text reach is weighted by offered broadcasts across the three seeds. P95 wait is the mean of three run-level 95th percentiles for original packets that started sending. At 30× on LongFast only one of 24 test probes ever started by the cutoff. A total of 1,135 original requests remained queued and 89 were rejected or evicted across the three runs. The difference between the two baseline tables comes from the number of layouts and averaging method. The same seeded runs agree.

## What changes when cars fill the campground?

The [paired parking experiment](out/camp.csv) uses 6,000 identical endpoint pairs, the same afternoon crowd and the same terrain with and without 8,284 vehicles. The reported percentages count direct median received power above the MediumFast sensitivity estimate. Packet collisions, random shadowing and relays are excluded.

| Radio path | Empty | Packed from the entrances outward |
|---|---:|---:|
| Backpack to backpack | 49.95% | 33.65% |
| Backpack to 5 m camp mast | 83.22% | 77.18% |
| Camp mast to backpack | 88.68% | 83.42% |

At 500–1,000 m, backpack links were especially sensitive to the parking assumptions. **802 of 1,991** crossed below the threshold. In two 108 m Kilowatt examples, the path along an aisle crossed no roofs, while the path across the rows crossed eight obstructed runs and lost an estimated 17.9 dB more than its empty-field control. Both short links still cleared sensitivity. Test facing both ways. Hearing a 24.5 dBm camp client does not establish that a 20 dBm card can reach it.

A [parking sensor study at 868 MHz](https://ietresearch.onlinelibrary.wiley.com/doi/10.1049/iet-map.2013.0566) supports treating vehicles as obstructions. Its near-ground sensor differs from a backpack. We assign no fixed loss per car. The two-dimensional diffraction model can overstate the penalty when a signal can go around the sides of vehicles.

## Airtime and saturation

[EF27 preset parameters](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/MeshRadio.h#L215-L296) and the [firmware airtime calculation](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L820-L852) give the following nominal physical durations in milliseconds. Frame lengths include the 16-byte mesh header. These examples include 12 extra PKI bytes for a DM, a full GPS fix and a shared-channel EF27 proof ACK. The [frame calculator](web/frames.mjs) also supports 42-byte fixes with optional flags off and 48-byte compact fixes. Actual encoded frames vary. The radio preamble, explicit header and CRC are handled by the modulation formula.

| Preset | Text, 60 B | DM, 72 B | Position, 59 B | ACK, 39 B |
|---|---:|---:|---:|---:|
| ShortTurbo | 30.272 | 35.392 | 30.272 | 22.592 |
| ShortFast | 60.544 | 70.784 | 60.544 | 45.184 |
| ShortSlow | 110.848 | 126.208 | 110.848 | 85.248 |
| MediumTurbo | 100.608 | 115.968 | 100.608 | 75.008 |
| MediumFast | 201.216 | 231.936 | 201.216 | 150.016 |
| MediumSlow | 381.952 | 422.912 | 361.472 | 279.552 |
| LongTurbo | 476.160 | 574.464 | 476.160 | 377.856 |
| LongFast | 681.984 | 804.864 | 681.984 | 559.104 |
| LongModerate | 2297.856 | 2560.000 | 2297.856 | 1642.496 |
| LongSlow | 4071.424 | 4857.856 | 4071.424 | 3022.848 |

For spreading factor SF and bandwidth BW in Hz, symbol duration is `T = 2^SF / BW` seconds. Set DE to 1 for T above 16 ms, otherwise 0. For a coding rate of 4/R and a frame length of B bytes the model uses

```
blocks = max(0, ceil((8B − 4SF + 44) / (4(SF − 2DE))))
seconds = (16 + 4.25 + 8 + R × blocks) × T
```

The simulator keeps the fractional milliseconds on air. Firmware counters use whole milliseconds. An [independent integer calculation](simtests/load.test.mjs) checks every frame length from 1 through 252 bytes across all ten presets.

For a 60 B MediumFast message with an idle channel, the simulator adds 0–7 slots of 16 ms and a 9.216 ms scan on either warm card radio. From an empty queue to the end of the first transmission that gives **210.432–322.432 ms**, before any relay or ACK. Busy channels can add seconds of waiting. Actual scheduler, app and device latencies need hardware traces.

Traffic replays four simulated minutes. The chart compares the selected passive receiver with the median handheld over the previous minute. At each point, overlapping detectable signals count once. The one-second counts include transmission starts across the fleet, with original texts and position updates identified separately. Total airtime across radios can exceed elapsed time. The 25% and 40% lines show where local policies start holding particular types of traffic. The fleet summary calculates each handheld’s full-run busy time before taking percentiles. A rolling peak at one stage can be much higher.

First-send waits include original packets that start by the end of the extra minute allowed for the queues to drain. Always check the unsent and dropped counts too. A high number of requests still waiting can make the measured wait look deceptively short. [Model and scheduling details](SIMULATION.md) cover the queue, retransmission limits, traffic and hardware.

## How the radio budget works

The [link model](web/rf.mjs) samples a vertical section between each pair of radios. At 915 MHz, a wavelength is about 0.328 m. It uses the following contributions.

1. **Spreading and ground reflection.** Free-space loss is `20 log10(4πd/λ)` at slant distance d. A smooth-ground reference coherently sums the direct and reflected fields for vertical polarization, relative permittivity 15 and the two antenna heights. This is a baseline for low antennas. The profile only draws the ideal bounce where the terrain and roofs plausibly clear it.
2. **Terrain and roofs.** The model samples at most every 1.5 m, or 0.75 m near parking, with effective Earth radius 4/3 of the physical radius. It compares each obstacle with the first Fresnel radius `sqrt(λdu(1−u))` at fractional distance u. It borrows [Bullington horizon geometry](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.526-16-202511-I%21%21PDF-E.pdf#page=30) and the [knife-edge approximation](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.526-16-202511-I%21%21PDF-E.pdf#page=22). It adds the terrain excess above a smooth reference, then the incremental loss with roofs. This earlier study omitted full P.526 corrections, stage structures, metallic reflections and side paths. The [2026 map](STRUCTURES.md) now includes the main stage structures and [some production equipment](SITE-AUDIT.md#stage-wings-and-production-gear).
3. **Trees.** Intersections with the mapped tree layer contribute a total length L in metres along the horizontal projection. The default attenuation is `26.5 × (1 − exp(−0.17L / 26.5))` dB. This borrows the 949 MHz mixed-stand parameters in [ITU-R P.833-10, Table 1](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.833-10-202109-I%21%21PDF-E.pdf#page=5). Applying a woodland curve to multiple patches is an approximation. Survey year, tree type and wet foliage matter.
4. **Backpacks and people.** An assumed 5.5 dB loss per wearer varies by ±50% with facing direction. [ITU-R P.1238-12 `9](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.1238-12-202308-I%21%21PDF-E.pdf#page=25) provides context for body losses near 900 MHz. The surrounding crowd contributes `24 × (1 − exp(−1.7I / 24))` dB. We remove the endpoint carriers’ exact smoothing contributions before integrating the remaining crowd. The integral I measures smoothed persons per square metre along the path, weighted fully below 1.45 m and tapered to zero at 2.05 m. Trees and people use the terrain clearance path where the direct ray would go underground. The crowd curve is a stress assumption informed by the scale of [868 MHz festival measurements](https://pmc.ncbi.nlm.nih.gov/articles/PMC7249162/). It has no local fit.
5. **Reception.** The model adds transmitter power and both antenna gains, subtracts the losses above and applies reciprocal 5 dB standard-deviation Gaussian shadowing per pair. The map shows the median estimate at 12 m spacing for a generic receiver. Individual links use their own height, facing and shadow draw. Thermal noise is `−174 + 10 log10(BW) + 6` dBm plus the selected noise increase. Camp receivers use a minimum SNR of `−7.5 − 2.5(SF − 7)` dB. Handhelds use [card-specific sensitivity estimates](SIMULATION.md#reading-a-route). A receiver needs five usable preamble symbols. Capture requires 6 dB over the sum of overlapping signal powers. These are approximations that need field testing.

A 1 km direct flight takes about 3.34 microseconds. The static blue line is a [marching-squares contour](web/contour.mjs) of median signal at the reference card’s sensitivity, interpolated between centers of 12 m cells for a typical handheld. Islands and holes can reflect terrain, roofs or vegetation. The line stops at the last sample. It excludes individual shadow draws, competing packets and relays. Zooming to 5 ft does not improve the grid resolution.

The replay stretches an outward sweep over each packet’s airtime. The first transmission uses the median grid when available. For additional senders and early replays the renderer interpolates nearby radio samples within 42 m and blends in a [coarser field](web/field-sampler.mjs) at 84 m spacing as it becomes available. The wave outline leaves gaps where the displayed field has no usable samples. Unsampled areas stay blank. Live traffic highlights estimated margin during airtime. These displays leave packet outcomes unchanged. Markers change on the simulated transmission and decode events. The preview traces the first decoded copy on the next test. A direct link uses zero relays and three relay hops permit up to four links. Neither display resolves individual wavelengths or reconstructs site-specific multipath.

## Checks before a fleet decision

- Record real frame lengths, settings, firmware and radio model. On the bench, timestamp enqueue, TX start, TX done, receipt and ACK on each board. Separate app and Bluetooth delays from radio timing.
- Walk matched distances along an aisle and across packed rows, then open field, wooded trail and crowd routes. Repeat with the same backpack height and orientation, in both directions, with an authorized camp mast. Log missing packets alongside RSSI and SNR so weak links stay in the sample.
- Compare measured busy time, send delay percentiles, position holds, failed deliveries and ACK rates during a quiet period and a stage change. Use a private bench setup for deliberate saturation. Avoid adding test floods to a shared festival channel.
- Fit antenna, body, canopy and crowd losses to some routes. Check median bias, error spread and delivery on separate routes. Measure card discharge over several hours with real GPS settings before relying on battery projections.
