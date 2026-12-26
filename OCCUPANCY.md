# Why can airtime reach 80%?

**Read the two meters separately.** A local **Airtime** of 80% means detectable signals occupied 48 of the last 60 seconds. Overlaps count once, including collisions. **Radio est.** approximates the receiver's utilization counter. It credits completed packets, including payload CRC failures, and ages six ten-second buckets. The thresholds at 25% and 40% are guides to automatic traffic controls. They do not predict whether a particular message will arrive.

In **Network load → Live**, tap the area status and open **Sender radio**. That radio has its own transmissions, queue and forwarding decisions. The stage and camp listeners on the graph are passive. A single observer samples only its location and time. The following studies contain synthetic traffic only.

## Matched 400-radio experiment

Five afternoon layouts (seeds 42–46) each have 50,000 attendees, 400 handhelds, five camp clients, MediumFast, three relay hops, mixed traffic, a minute of warm-up and four minutes of observation. The starting assumptions are 65% active private groups, precise fixes enabled for those users, coarse forest-chat enabled and all radios eligible to forward. Compare [the same application requests](scripts/observer_check.mjs) across timing and forwarding models. Automatic traffic responds to each radio's local conditions.

| Model or single change | Detectable airtime | Radio meter | Good frames/min | Bad frames/min | Relayed/min | Canceled/min | Canceled share |
|---|---:|---:|---:|---:|---:|---:|---:|
| Earlier timer and receiver, no structures | 69.04% | 52.15% | 140.43 | 28.81 | 3.08 | 1.22 | 28.44% |
| **Current web defaults** | **54.32%** | **41.04%** | **118.80** | **18.32** | **2.45** | **1.64** | **38.94%** |
| Current without 2026 structures | 55.79% | 41.86% | 120.64 | 18.13 | 2.42 | 1.57 | 38.37% |
| Keep the queued timer after reception | 66.08% | 48.52% | 140.40 | 16.53 | 3.07 | 1.43 | 31.70% |
| No precise private fixes | 48.70% | 37.03% | 110.44 | 14.76 | 2.10 | 1.78 | 45.91% |
| Check forest-chat before the private channel | 51.38% | 38.88% | 115.26 | 16.00 | 2.26 | 2.22 | 48.65% |
| Half the routine text rate | 50.73% | 39.65% | 110.65 | 15.21 | 2.10 | 1.50 | 41.47% |
| No routine texts | 46.09% | 36.61% | 97.39 | 12.36 | 1.76 | 1.70 | 47.88% |
| Also cancel queued unreadable relays on duplicates, experimental | 25.14% | 19.96% | 54.23 | 6.12 | 1.02 | 11.35 | 91.72% |

Each entry averages five run summaries. Detectable airtime uses the median per-radio fraction over the whole window. The meter uses the median of each handheld's once-per-second readings, then the median across handhelds. Rates average the 400 handhelds, including zero counts. Canceled share is cancellations divided by sent relays plus cancellations in each run. A cancellation is a saved copy, distinct from a queue drop. The window can include work from warm-up and exclude work still waiting at the end. See [all cases and seeds](out/observer-400.csv).

**The largest remaining load is repeated traffic.** Of the 118.80 good frames per minute per handheld, 6.40 were first copies, 104.53 were repeats of packets that radio could not read and 7.88 were readable repeats. Rounding accounts for the extra 0.01. Removing routine texts still leaves position traffic and other automatic packets. The five short windows offered 33 public, 43 group and 19 DM requests in total, roughly 0.079 text requests/s across the fleet. A requested text can lead to many physical transmissions. Those rates are assumptions about human behavior.

## Firmware decisions that affect the result

The [community settings](https://efmesh.com/docs/recommended-settings.html), [Meshtastic routing overview](https://meshtastic.org/docs/overview/mesh-algo/) and [radio settings](https://meshtastic.org/docs/overview/radio-settings/) describe interoperability and general behavior. The model follows the [EF27 build](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/BUILD.md) where it differs. It approximates that source revision in software. Actual devices may run other builds.

- **Who gets a turn?** Each radio has one [16-slot queue](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/MeshPacketQueue.cpp) and a timer. A higher-priority entry can displace a lower one. [Relay waits](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L872-L952) depend on received SNR and random slots. Weaker decodable copies generally get earlier turns. Independent radios can pick the same slot or fail to hear each other.
- **What restarts a wait?** The [driver](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.cpp#L612-L708) schedules another delay after a busy check. In the current model, a completed reception during backoff can restart the wait, even for a payload CRC error. Losing synchronization before a [valid header](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.cpp#L919-L941) does not credit a whole packet. We approximate one interrupt per completed read and omit coalescing and resets during the final channel scan.
- **Does hearing another relay cancel mine?** Often for a readable public packet. For an unreadable packet [EF27 dispatches to a separate relay path](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L1981-L1997). Its [32-entry list](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L30-L99) can reject an extra enqueue while leaving an earlier copy queued. Repeated origins and evictions complicate this. The [older routing order](https://github.com/meshtastic/firmware/blob/104df5f/src/mesh/Router.cpp#L874-L882) differed. The last row is a diagnostic change to a single rule. It does not reproduce that entire older firmware.
- **What affects reception?** [The RF model](SIMULATION.md#reading-a-route) computes a separate link budget and timelines of overlapping signals. The [2026 estimated buildings, vending rows and service trucks](STRUCTURES.md) make a small aggregate difference here. A particular obstructed path can change considerably more. Terrain, body and antenna position, canopy, car roofs, interference and radio timing still matter.

## Why a remote report can look quieter

In a separate [ten-minute study](out/reporting-current.csv) every handheld enabled scheduled telemetry. Across five runs, 761 of 798 due checks were blocked, including repeat checks of a still-due report. The remaining 37 generated reports. The [firmware checks local utilization](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/Telemetry/DeviceTelemetry.cpp) before routine transmissions. Busy periods can be missing from the sample before reception losses even occur.

| Statistic, averaged over five runs | Utilization |
|---|---:|
| Median handheld's local meter over time | 41.70% |
| Median of the remote values seen by a typical receiving radio | 20.67% |
| Median of remote packets heard anywhere, each counted once | 20.22% |

The receiving-radio statistic takes the median within each listener and then across listeners with at least one report. Excluding silent observers, reporter locations and reporting policy all affect the answer. These small samples demonstrate selection bias. They cannot recover the true event-wide load.

## How much does it matter to a sender?

[35 matched afternoon pairs](out/paired-broadcast.csv) use one predetermined sender per stage in each layout. Among 499 intended handhelds the median direct count fell from 117 to 83 with routine traffic. The median final count fell from 497 to 330. In one case a Tripolee sender with 74.84% detectable airtime reached 303 of 499, 95 directly. A meter reading cannot diagnose a specific dead zone. Compare that sender on a quiet channel and inspect the first failed link.

Run the following with Node 24. Older results are preserved below for comparison.

```sh
node scripts/observer_check.mjs 42 43 44 45 46 > out/observer-400.csv
node scripts/reporting_bias.mjs --current > out/reporting-current.csv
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
