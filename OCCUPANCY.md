# Why can airtime reach 80%?

**[Configuration trials and field test plan](CONFIGURATION.md)** compare group delivery within 30 seconds, position freshness, modem presets and queues after two hours. They also test how much depends on having elevated camp radios.

**Read the two meters separately.** A local **Detectable** reading of 80% means detectable signals occupied 48 of the last 60 seconds. Overlaps count once, including collisions. The current **Airtime** chart shows **Radio est.** It approximates the receiver's utilization counter. It credits completed packets, including payload CRC failures, and ages six ten-second buckets. The thresholds at 25% and 40% are guides to automatic traffic controls. They do not predict whether a particular message will arrive.

**Local readings in this experiment were nearly twice as high as the values in remote reports.** In a ten-minute telemetry experiment, the typical handheld meter read 41.35%. The typical receiver saw 21.05% in reports from other radios. [Busy senders often skipped reporting](#why-a-remote-report-can-look-quieter).

In **Network load → Live**, tap the area status and open **Sender radio**. That radio has its own transmissions, queue and forwarding decisions. The stage and camp listeners on the graph are passive. A single observer samples only its location and time. The following studies contain synthetic traffic only.

## What generates the load at 500 handhelds?

**Forwarded copies dominate the simulated meter.** At the Baseline setting, the model expects 5.5 new texts per minute across 500 handhelds. The five runs averaged 5.86. They also started 2.02 original position transmissions and 1,147 relay transmissions of all types per minute across the site. Many can overlap or be out of range of a given receiver. Dividing fleet-wide transmissions by elapsed time cannot tell you the airtime at a stage.

The [experiment](scripts/load_sources.mjs) holds 50,000 people still in Afternoon, with five camp Clients, MediumFast and three hops. Each row averages the same five seeds, 42–46, with one minute of warm-up and ten measured minutes per run. Within a seed, cases at the same text rate use identical text requests. No test packet, surge, stage movement or device telemetry is added. These are simulated values. The [individual runs](out/load-sources.csv) include the Ranch listener, packet types, relay activity and cancellations.

| Setup | New texts/min | Position starts/min | Detectable airtime | Radio meter |
|---|---:|---:|---:|---:|
| EF27 default | 5.86 | 2.02 | 59.66% | 44.09% |
| Half rate (165/h) | 3.10 | 2.86 | 57.08% | 43.27% |
| Quarter rate (82.5/h) | 1.86 | 3.38 | 54.58% | 42.11% |
| No texts | 0 | 5.42 | 50.33% | 38.96% |
| Private GPS off | 5.86 | 0.22 | 55.95% | 42.01% |
| All GPS sharing off | 5.86 | 0 | 55.61% | 42.06% |
| Quarter rate (82.5/h), all GPS sharing off | 1.86 | 0 | 33.89% | 27.65% |
| No texts or GPS sharing | 0 | 0 | 4.57% | 2.90% |
| Stock with community GPS settings | 5.86 | 0.48 | 56.42% | 42.18% |
| Stock with those settings, quarter rate (82.5/h) | 1.86 | 1.00 | 49.57% | 38.45% |

The first two columns are totals across the site. Texts count requests once, including DMs. Positions count transmissions started by the original sender. Detectable airtime is the median handheld's fraction of time with at least one detectable transmission. The meter is the median across handhelds of their median once-per-second firmware estimates. The meter counts packet airtime when the radio finishes a send or a qualifying receive.

**What the meter counted.** In the default runs, private group texts accounted for 52.1% of credited milliseconds, precise positions 22.0%, DMs 17.9%, public texts 4.3%, and everything else 3.7%. Counting the same milliseconds by forwarding status, 91.6% came from relays that could not read the payload. These percentages describe the packet mix. Switching one source off can free capacity for another. With fewer texts, more radios fell below the 25% gate and sent due positions. With private GPS off, more private messages and their copies occupied the channel. Node announcements remain even with texts and GPS off.

**Which GPS settings?** The [2026 community guide](https://efmesh.com/docs/recommended-settings.html) turns off position sharing on the primary channel. It recommends precise squad sharing, a one-hour base interval and smart updates after 100 m and at least 30 seconds. The stock rows use these settings, a 30-second GPS poll, no optional flags and no optional public position sharing. These are stationary tests, so the movement thresholds have no effect here.

The [EF27 draft](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L8-L41) blocks positions on the event channel. It has a 900-second base interval, a 200 m and 300-second smart threshold, and a separate coarse forest-chat option. The sample squad key cannot share positions. Both test setups assume that the 65% of users active in squads have configured their own keys and enabled precise sharing. That fraction, the private text rate and the fraction of radios able to hear one another need field measurements.

In **Network load → Still**, try entering **82.5** in **Messages per hour**. This gives the same expected volume as the historical quarter-rate experiment. The individual request times will differ. Check **Sender radio**. Repeat with **Private GPS** at 0% and **Forest-chat GPS** off. Compare reach, wait times and drops at the same locations. The 25% and 40% firmware checks apply to each radio's own counter. A reading of 20% leaves some headroom for scheduled traffic. A sustained 50% can delay it, but neither number implies a specific delivery rate.

Run `node scripts/load_sources.mjs 42 43 44 45 46 > out/load-sources.csv` to reproduce the table.

## Short check-ins and hop limits

**How often does one person text?** Baseline assumes each person sends 0.25 public texts and 0.15 DMs per hour. An active squad member sends an additional 0.4 group texts per hour. At 65% active membership, 500 handhelds average 125 public, 130 group and 75 direct messages per hour. That comes to one text every 91 minutes per handheld on average. A single receiver cannot establish how often attendees send private messages across the festival.

**How to use the controls.** The default scales with headcount. Entering or sliding to a total fixes the expected number of new messages across all handhelds, even when the population changes. Select **Baseline** to restore scaling. The ratio sliders adjust probabilities, so a short run can differ from the expected split. After you change one percentage, adjusting another holds the first steady as far as possible. Automatic packets, retries, relays, scheduled surges and manually triggered tests sit outside this budget.

**What the simulator sends.** A fixed total uses random arrivals at equal rates per handheld. Group requests go to active squad senders when available. If nobody is active, an explicit group mix draws from assigned members. Active members DM groupmates and others pick a peer. Each group text uses one encrypted channel broadcast. Each DM targets one radio and can trigger replies and retries. A short “where u at” is 32 bytes in the group and 44 bytes in a DM, including modeled headers and overhead. On MediumFast one transmission takes about 140 ms or 160 ms respectively. Channel access, forwarding and retries take additional time.

**The [50 runs](out/check-ins.csv)** use the same stationary EF27 setup, seeds and time windows as above. Baseline retains its original per-member arrival rates. Fixed rates reuse the same arrival times across mix, length and hop changes. The private-heavy mix is 10% public, 60% group and 30% DM. **Check-ins** combines this mix with short texts at 150 per hour. The sliders and these examples are planning assumptions. No observed utilization was used as a target.

| Expected messages/h | Mix and length | Hops | Detectable airtime | Radio meter | Group recipients reached | DMs delivered | DM ACKs returned |
|---|---|---:|---:|---:|---:|---:|---:|
| Baseline (330) | Baseline, varied | 3 | 59.66% | 44.09% | 359/420 | 56/57 | 37/57 |
| 330 | Baseline, varied | 3 | 60.07% | 44.51% | 348/388 | 65/66 | 44/66 |
| 330 | Private-heavy, varied | 3 | 61.81% | 45.13% | 521/680 | 72/76 | 47/76 |
| 330 | Private-heavy, short | 3 | 56.22% | 42.02% | 560/680 | 73/76 | 49/76 |
| 150 | Baseline, varied | 3 | 57.08% | 43.17% | 206/208 | 40/40 | 27/40 |
| 150 | Private-heavy, varied | 3 | 58.60% | 43.68% | 355/380 | 42/42 | 27/42 |
| 150 | Check-ins | 3 | 54.46% | 41.42% | 365/380 | 41/42 | 29/42 |
| 150 | Check-ins | 2 | 49.41% | 38.37% | 344/380 | 40/42 | 19/42 |
| 150 | Check-ins | 1 | 34.26% | 27.96% | 246/380 | 28/42 | 10/42 |
| 150 | Check-ins, GPS sharing off | 3 | 44.75% | 35.67% | 379/380 | 42/42 | 31/42 |

Airtime and meter values average the five runs. Delivery counts pool requests from the five ten-minute windows and allow one extra minute for outstanding packets. Each group request targets four other people. The 150/h Check-ins runs actually generated 11 public, 95 group and 42 direct requests over the 50 minutes. An undelivered ACK can leave the sender uncertain even when the friend received the DM.

**Why is the meter still high?** In the three-hop Check-ins runs, 94% of credited radio time came from relays forwarding packets they could not read. That includes positions. Shorter messages lowered the meter from 43.68% to 41.42% at the same demand, while allowing more relays to transmit. One hop reduced the meter further but group delivery fell from 96% to 65%. Disabling GPS also lowered the meter and improved delivery here, at the cost of automatic location sharing. Movement, stage crowds and real sender behavior could change the tradeoff. These small stationary samples cannot predict festival-wide delivery.

Run `node scripts/load_sources.mjs --check-ins 42 43 44 45 46 > out/check-ins.csv` to reproduce this comparison.

## Matched 400-radio experiment

Five afternoon layouts (seeds 42–46) each have 50,000 attendees, 400 handhelds and five camp clients. Each run uses MediumFast with three relay hops, a minute of warm-up and four minutes of observation. All radios can forward. Each handheld has a 65% chance of actively using its private group and sharing precise fixes there. Coarse forest-chat updates are enabled.

The [test script](scripts/observer_check.mjs) keeps text requests fixed across forwarding and timing comparisons. Automatic traffic responds to each radio's local conditions. Every row uses the [current simulator](web/network.mjs), including the rule that a readable retry from the original sender can replace a queued copy with fewer hops left. The first row restores earlier timing and receiver assumptions for comparison.

| Model or single change | Detectable airtime | Radio meter | Good frames/min | Bad frames/min | Relayed/min | Canceled/min | Canceled share |
|---|---:|---:|---:|---:|---:|---:|---:|
| Earlier timer and receiver, no structures | 69.04% | 52.15% | 140.43 | 28.81 | 3.08 | 1.22 | 28.44% |
| **Current web defaults** | **54.40%** | **41.07%** | **116.89** | **17.88** | **2.39** | **1.60** | **39.91%** |
| Current without 2026 structures | 56.04% | 42.28% | 121.48 | 18.63 | 2.44 | 1.55 | 38.70% |
| Keep the queued timer after reception | 66.95% | 48.82% | 141.75 | 16.61 | 3.07 | 1.34 | 30.29% |
| No precise private fixes | 48.32% | 36.17% | 109.59 | 14.99 | 2.14 | 1.65 | 43.51% |
| Check forest-chat before the private channel | 49.70% | 37.79% | 112.93 | 14.87 | 2.18 | 2.58 | 53.44% |
| Half the routine text rate | 49.35% | 38.53% | 108.66 | 14.94 | 2.08 | 1.61 | 43.49% |
| No routine texts | 46.84% | 36.80% | 98.24 | 12.80 | 1.78 | 1.73 | 49.00% |
| Also cancel queued unreadable relays on duplicates, experimental | 24.87% | 19.71% | 53.69 | 5.92 | 1.01 | 11.33 | 91.76% |

Each entry averages five run summaries. Detectable airtime uses the lower of the two middle per-radio fractions over the whole window. The meter uses the median of each handheld's once-per-second readings, then the median across handhelds. Rates average the 400 handhelds, including zero counts. Canceled share is cancellations divided by sent relays plus cancellations in each run. These counts include relay cancellations triggered by duplicates. They exclude queue drops, ACK removals and replacements by copies with more hops left. The window can include work from warm-up and exclude work still waiting at the end. See [all cases and seeds](out/observer-400.csv).

**Repeated traffic dominates.** Of the 116.89 good frames per minute per handheld, 6.39 were first copies, 103.64 were repeats of packets that radio could not read and 6.86 were readable repeats. Figures are rounded. Removing routine texts still leaves position traffic and other automatic packets. The five short windows offered 33 public, 43 group and 19 DM requests in total, roughly 0.079 text requests/s across the fleet. These rates are assumptions about human behavior.

Across the five windows, 17,656 of 19,270 relay transmissions carried a packet unreadable to that relay. In 15,971 of those cases the relay had already heard another forwarded copy while waiting. These counts cover transmission starts across all 405 radios. They include forwarded positions and DMs as well as private group texts. See the [per-run counts](out/observer-400.csv) under `opaqueCopies` and `keptAfterDupe`.

### Which packets fill the radio meter?

The simulation can trace each credited millisecond back to a transmission. **98.97% came from a relay copy. In 91.16% of all credited milliseconds the forwarding radio lacked the key to that packet.** This measures the cost of forwarding, including first receptions via a relay. Seeing a forwarded copy does not imply the listener had already heard it.

| Original message | Share of credited time |
|---|---:|
| Private group text | 44.64% |
| Precise private position | 30.88% |
| Direct message, outbound | 16.18% |
| Public text | 3.22% |
| Node identity | 2.34% |
| Coarse position | 1.56% |
| ACK and receipt | 1.15% |
| Camp announcement | 0.02% |

These shares pool completed sends, reads and estimated payload errors from the 400 handhelds across the five observation windows. A packet received by 200 radios contributes to 200 meters. The shares differ from a median rolling meter or the fraction of time one transmitter is on air. A field receiver cannot generally classify an unreadable packet this way. Turning off private fixes also frees transmission opportunities for other traffic, so subtracting 30.88% from a utilization reading will give the wrong answer.

**Location matters.** The mean of the five handheld medians was 35.65% in camp, 42.02% at stages and 43.25% on paths. The five fleet medians ranged from 36.46% to 43.18%. The average 10th and 90th percentiles within a run were 30.94% and 46.24%. A fixed listener by the stage can have a different view from a participant in camp.

### Which assumptions move the result?

| Change from the 41.07% reference | Radio meter | Interpretation |
|---|---:|---|
| All T1000-E / all MeshTracker X1 | 41.10% / 40.81% | Changing the receiver mix alone explains little here. |
| Handhelds at 22 dBm instead of 20 dBm | 41.69% | Output power is an assumption. Antenna efficiency and body orientation also affect a link. |
| Capture at 3 / 10 dB instead of 6 dB | 41.62% / 39.07% | Interference changes which radios can decode and forward. |
| Add 6 dB to the noise floor | 39.24% | A sensitivity check, with no measured spectrum at the site. |
| Align all radio meter windows | 41.34% | The experiment normally gives each device a reproducible uptime phase. |
| 0% / 30% / 100% active in private groups | 16.18% / 37.99% / 44.10% | Changes private traffic demand and position eligibility together. Actual participation is unknown. |
| Scheduled device telemetry enabled for all | 40.86% | Busy radios often defer it. |
| 70% / 0% of handhelds eligible to forward | 37.67% / 10.35% | Camp clients still participate. Delivery also changes. |
| Give every relay the private channel keys | 25.84% | Artificial test of duplicate filtering, including private fixes. |
| Two hops / one hop | 37.40% / 26.06% | One hop produced only 1.18 relays per handheld per minute. Test coverage before reducing hops. |
| MediumTurbo at three hops | 32.56% | Shorter frames allowed more successful reads and 3.82 relays per minute. The receiver loses sensitivity. |

Use the **same** sender, destination, placement and workload to compare delivery and time to receipt as well as utilization. A low meter can mean the path is worse. The absolute rates depend strongly on group membership, GPS permissions, which channels people monitor and the firmware mix. Those are more valuable to measure next than refining a nominal chip sensitivity by a fraction of a dB. Five layouts test sensitivity to the simulator's randomness. They cannot give field confidence intervals.

## Firmware decisions that affect the result

The [community settings](https://efmesh.com/docs/recommended-settings.html), [Meshtastic routing overview](https://meshtastic.org/docs/overview/mesh-algo/) and [radio settings](https://meshtastic.org/docs/overview/radio-settings/) describe interoperability and general behavior. The model follows the [EF27 build](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/BUILD.md) where it differs. It approximates that source revision in software. Actual devices may run other builds.

- **Who gets a turn?** Each radio has one [16-slot queue](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/MeshPacketQueue.cpp) and a timer. A higher-priority entry can displace a lower one. [Relay waits](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L872-L952) depend on received SNR and random slots. Weaker decodable copies generally get earlier turns. Independent radios can pick the same slot or fail to hear each other.
- **What restarts a wait?** The [driver](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.cpp#L612-L708) schedules another delay after a busy check. In the current model, a completed reception during backoff can restart the wait, even for a payload CRC error. Losing synchronization before a [valid header](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.cpp#L919-L941) does not credit a whole packet. We approximate one interrupt per completed read and omit coalescing and resets during the final channel scan.
- **Does hearing another relay cancel mine?** Often for a readable public packet. For an unreadable packet [EF27 dispatches to a separate relay path](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L1981-L1997). Its [32-entry list](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L30-L99) can reject an extra enqueue while leaving an earlier copy queued. Repeated origins and evictions complicate this. The [older routing order](https://github.com/meshtastic/firmware/blob/104df5f/src/mesh/Router.cpp#L874-L882) differed. The experimental cancellation row in the 400-radio table changes just that rule. It does not reproduce that entire older firmware.
- **What affects reception?** [The RF model](SIMULATION.md#reading-a-route) computes a separate link budget and timelines of overlapping signals. The [2026 estimated buildings, vending rows and service trucks](STRUCTURES.md) make a small aggregate difference here. A particular obstructed path can change considerably more. Terrain, body and antenna position, canopy, car roofs, interference and radio timing still matter.

### Airtime math and hardware

The [duration test](simtests/device-airtime.test.mjs) compares the simulator with an independent implementation of the pinned RadioLib [LR series](https://github.com/jgromes/RadioLib/blob/5878f990bdb4c95c75494a21562c0c5a49659c6f/src/modules/LR11x0/LR_common.cpp#L90-L119) and [SX126x](https://github.com/jgromes/RadioLib/blob/5878f990bdb4c95c75494a21562c0c5a49659c6f/src/modules/SX126x/SX126x.cpp#L739-L769) equations. All 2,400 combinations of 16–255 total bytes and ten presets matched. A 60-byte frame including its mesh header takes 201.216 ms on MediumFast or 100.608 ms on MediumTurbo. Its meter credit is 201 or 100 whole ms. Radio waiting time adds latency without increasing the frame's airtime. Actual encoded size matters. For example, modeling the [camp client](BEACONS.md) as a RAK3401 reduces its assumed identity frame from 103 to 102 bytes, crossing a MediumFast coding boundary from 303.616 to 293.376 ms.

The [hardware and link model](SIMULATION.md#reading-a-route) assumes equal shares of T1000-E and X1 cards. The carrier approximation is 915 MHz. The channel scan and capture model cannot reproduce chip-specific preamble detection, interrupt coalescing, actual antenna patterns, moving bodies or activity in neighboring channels. The manufacturer’s peak detector settings are register values, distinct from dB thresholds. Reception and traffic generation remain less certain than frame duration.

### What happens after an hour?

[Continuous sessions](out/long-airtime.csv) use the same five afternoon layouts for two hours each with no injected tests. Each row covers one simulated minute. The local radio is Node 001 at Ranch. The Ranch and GA listeners have no transmit queue. The table averages seconds for meters, minute-end snapshots for queues and full minutes for drops.

| Measure | First hour | Second hour |
|---|---:|---:|
| Node 001 meter | 43.99% | 44.11% |
| Ranch passive meter | 45.29% | 45.31% |
| GA camping passive meter | 43.32% | 43.11% |
| Copies waiting across 405 radios | 2,503 | 3,702 |
| Waiting per radio | 6.18 | 9.14 |
| Queue drops per minute across all radios | 357 | 605 |

**A steady meter can hide a growing queue.** Across ten simulated hours there were 2,600 text requests, 654,264 transmission starts of all types and 649,014 relay starts. Of 288,420 queue drops, 51 were locally originated copies, including automatic packets and retries. Losing a relay copy does not establish that an intended recipient missed a message. The oldest queued copy observed at any minute boundary had waited 107.8 minutes (seed 45, minute 108). Its eventual fate is unknown from that snapshot. These extreme waits require field validation.

- [Radio clocks](web/radio-time.mjs) follow [EF27 airtime accounting](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/airtime.cpp#L35-L149). Six rotating buckets cover 50–60 seconds of history divided by 60 seconds. The smoothed meter samples the full window before rollover. A blocked [telemetry check](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/Telemetry/DeviceTelemetry.cpp#L26-L51) retries once per minute without spawning a second schedule.
- [Adaptive hops](web/adaptive-hops.mjs) use the [hourly sender histogram](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/HopScalingModule.cpp#L180-L293) and [originating packet rules](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L631-L650). Three five-minute checks at or above 20% smoothed utilization engage congestion control. Three at or below 12% release it. The hourly update can reduce automatic traffic to zero relay hops. The sender's routine limit was 3 at minute 1, 1 or 2 at minute 61 and 0 or 1 at minute 120. Texts, DMs and ACKs retain their separate budgets.
- Each live session starts with synthetic device IDs and empty routing and sender histories. The direct count for repeat scaling starts at zero. The position interval still estimates network size from initial usable links. The model omits restored state, node database admission delays and device restarts. The short timed experiments do not measure the hourly adaptation.

## Why a remote report can look quieter

In a separate [ten-minute study](out/reporting-current.csv) every handheld enabled scheduled telemetry. Across five runs, 170 handhelds became due to report. They checked whether they could transmit 780 times, including rechecks. Local conditions blocked 743 checks. At least one other radio heard each of the 37 reports that were generated. The [firmware checks local utilization](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/Telemetry/DeviceTelemetry.cpp) before routine transmissions. Busy periods can be missing from the sample before reception losses even occur.

| Statistic, averaged over five runs | Utilization |
|---|---:|
| Median handheld's local meter over time | 41.35% |
| Median of the remote values seen by a typical receiving radio | 21.05% |
| Median of remote packets heard anywhere, each counted once | 20.89% |

The receiving-radio statistic takes the median within each listener and then across listeners with at least one report. Of the 2,000 simulated listeners across all five runs, 1,811 received at least one report and 189 heard none. These small samples demonstrate selection bias. They cannot recover the true event-wide load.

## How much does it matter to a sender?

[35 matched afternoon pairs](out/paired-broadcast.csv) use one predetermined sender per stage in each layout. Among 499 intended handhelds the median direct count fell from 117 to 75 with routine traffic. The median final count fell from 497 to 339. Under load, final reach ranged from 186 to 496. In seed 42 a Tripolee sender with 73.30% detectable airtime in the minute before sending reached 492 of 499, 109 directly.

Routine traffic reduced reach in 34 pairs. The exception was Grand Artique in seed 43, where 496 received under load and 493 on a quiet channel. Competing transmissions change relay timing and which copies survive. A meter reading cannot diagnose a specific dead zone. Compare that sender on a quiet channel and inspect the first failed link.

Run the following with Node 24. Older results are preserved below for comparison.

```sh
node scripts/observer_check.mjs 42 43 44 45 46 > out/observer-400.csv
node scripts/reporting_bias.mjs --current > out/reporting-current.csv
node scripts/long_airtime.mjs 42 43 44 45 46 > out/long-airtime.csv
node scripts/paired_broadcast.mjs 42 43 44 45 46 > out/paired-broadcast.csv
```

## Earlier occupancy studies

The remainder describes earlier releases and receiver assumptions. The 80% result used a different fleet size and model.

### Three-zone crowds and carrying positions

The earlier five-seed study below used revision 73d3452. For a matched spot check run `node scripts/airtime_check.mjs 42` against each version of the model. Use the same script in the older checkout. This test holds settings fixed, including 100% handheld relay eligibility. Changes in crowd placement also change which paths packets take.

| Stationary test | Earlier occupancy | Updated occupancy | Detectable | Acquired estimate | Clean only |
|---|---:|---:|---:|---:|---:|
| Afternoon | 86.20% | 80.06% | 79.21% | 62.36% | 50.44% |
| Peak night | 88.00% | 85.40% | 85.55% | 72.39% | 67.91% |

The first two columns use four-minute median handheld occupancy. The last three replay the updated transmission log over minutes 2–4. Detectable counts overlapping signals once. Acquired counts TX, successful RF receptions and frames lost after modeled preamble lock. Clean excludes those failed frames. None reproduces a physical device counter exactly. Changing the observer leaves the simulated traffic and automatic traffic gates unchanged. Missing packets before the start of the replay and partial frames near the endpoints are sources of uncertainty.

### What drove the load

Five stationary afternoon simulations produced 26,746 transmission starts. Of those, 26,578 were relay copies, including 25,324 that the forwarding radio could not decrypt. These are counts, not shares of time on air. Transmissions have different durations and can overlap. The visible interval includes traffic still queued from warm-up.

The [draft EF27 router](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L1981-L1991) handles unreadable packets separately. [Its forwarding code](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L30-L96) checks eligibility and remaining hops and remembers recent packets. A duplicate can prevent another enqueue without canceling an already queued relay. Many radios outside a small group can therefore forward the same encrypted message. Only group members can read it.

The model assumes about 65% of handhelds actively use private squads, including precise position updates. The [draft configuration](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L11-L35) requires actual provisioning for that use. Squad adoption, relay eligibility, traffic rates and radio timing are major field uncertainties.

### Sensitivity tests

Each row averages five runs. The handheld column uses each run’s median of four-minute per-radio occupancy. Ranch uses the fixed Ranch Arena listener over the same four minutes. The dashboard shows a moving minute, so its readings can be higher or lower.

| Change from baseline | Handheld | Ranch | Mean relay starts | Mean queue drops |
|---|---:|---:|---:|---:|
| MediumFast, three relay hops | 77.30% | 74.48% | 5,316 | 1.4 |
| No forwarding | 3.04% | 2.51% | 0 | 0 |
| No routine texts | 54.07% | 50.68% | 3,251 | 0 |
| GPS off | 71.62% | 68.35% | 4,865 | 0.6 |
| Channel retries off | 77.05% | 73.40% | 5,249 | 0.2 |
| Restart waiting timer after clean reception | 67.53% | 61.31% | 4,241 | 4.4 |
| MediumTurbo | 59.66% | 55.15% | 8,037 | 0 |

Disabling forwarding diagnoses how strongly relay traffic affects the result. It also changes reach, retry behavior and how often automatic traffic is held. MediumTurbo reduced modeled airtime even as more transmissions started. Check delivery and queue delay with the same senders before choosing a preset. Lower occupancy alone cannot establish better delivery.

### Reproduce and check

Run `node scripts/occupancy_audit.mjs 42 43 44 45 46 > out/occupancy.csv` from the repository root. See [results by seed](out/occupancy.csv) and [audit code](scripts/occupancy_audit.mjs). The baseline uses 50,000 attendees, 500 handhelds, five camp beacons, Mixed traffic at 1×, phone broadcast retries, 60 seconds of warm-up and 240 seconds of observation without probe messages. Each seed fixes the layout across its seven runs. Traffic responds to congestion.

The audit recomputed the handheld median from the transmission intervals and independently integrated the union of signal intervals at nine listeners. Across 35 runs and 57,015 complete one-minute listener windows the largest difference from the chart was under 0.000004 percentage points. These checks use the same modeled sensitivity and path losses. They verify accounting only.

Real radios [log transmit and receive events](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.cpp#L952-L1064) and [aggregate utilization in buckets](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/airtime.cpp). Their counters can differ from the simulated union of all detectable signals. To calibrate this estimate, record channel use, packet IDs, transmission starts and queue drops at the same locations during matched public and private sends.
