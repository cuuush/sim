# Can a broadcast get out of Sherwood Court?

**Yes, in all 20 tested layouts. How far it went varied sharply.** With 500 handhelds in the afternoon, a public broadcast reached 1,451 of 2,495 intended recipients across five runs. With the same people, radios, modem and terrain on a quiet channel, it reached 2,494. The simulator predicts a real sensitivity to competing traffic. The size of that effect at Electric Forest remains unmeasured.

[Open Sherwood Court](https://cuuush.github.io/sim/?map=sherwood) · [See every run](out/court-delivery.jsonl) · [Field priorities](#what-to-measure-first)

The [500-radio follow-up](SHERWOOD-RF.md) tests the receiver, ground model and overlapping losses across 12 layouts per crowd, including the five below.

<!-- court -->

## The same sender with three kinds of traffic

We picked the actual handheld closest to the middle of the Sherwood Court front rail in each layout. These wearers stood about 5–29 m from the reference point. Each sent a public message at simulation second 130. We scored each other handheld once, after all copies finished. Ten camp clients could help relay. The simulation used EF27, Medium Turbo, three relay hops, stationary crowds of 50,000 and an assumed 80% of cards worn outside packs. Of the 20 selected senders, 15 wore the radio outside and five carried it in a pack. The simulator splits the fleet evenly between T1000-E and X1.

| Crowd | Handhelds | Quiet | Automatic only | With routine texts |
| --- | ---: | ---: | ---: | ---: |
| Afternoon | 250 | 99.92% | 68.4% | 63.2% |
| Afternoon | 500 | 99.96% | 70.0% | 58.2% |
| Peak night | 250 | 90.4% | 49.9% | 48.8% |
| Peak night | 500 | 94.6% | 56.8% | 72.0% |

**Quiet** removes unrelated traffic. Copies of the selected packet still contend. **Automatic only** sets routine texts to zero and retains configured background activity, including location updates and forwarding. **With routine texts** adds an average of 200 or 400 new texts per hour for 250 or 500 people. Each pair uses the same sender and radio layout. Changing fleet size resamples radios and changes offered traffic. It cannot isolate the benefit of adding another relay.

**Why did a nearby radio miss it?** In the afternoon runs with 500 handhelds with texts, 790 of 1,044 missed recipients had no copy above sensitivity. For the strongest copy at the other 254, interference prevented 156 decodes, another reception occupied 96 radios and two radios were transmitting. A distant miss can originate at an earlier relay. Average distinct forwarders fell from 37.6 on a quiet channel to 13.8. This tally describes what reached each receiver, without attributing the entire failure to its final link.

At peak night with 500 radios, automatic traffic alone produced **lower** delivery than the runs with texts. Changing traffic changes when relays defer, cancel or collide. With routine texts the five senders read roughly 31–33% on their own meters, yet their broadcasts reached anywhere from 227 to 482 other handhelds. Five radio seeds, one crowd and one send time per layout are insufficient to establish a benefit from extra texts or a failure threshold at 40%.

## What the airtime readings mean

**A local 20% reading can coexist with failures elsewhere.** The radio counts its own sends and completed reads, including duplicates and some damaged frames. Detectable airtime measures time covered by one or more strong signals. A collision can raise the latter without producing a read. A local utilization gate in the firmware governs specific automatic traffic. There is no universal healthy percentage.

In a separate four-minute afternoon example the Court listener measured **37.25%** on its radio meter and **47.93%** detectable airtime. Of those 37.25 points, group texts contributed 15.98 and private position traffic 14.73. Across message types, copies forwarded by radios without the key contributed 33.37 points. Those categories overlap. Turning GPS off in a paired run yielded 36.31% because forwarding and contention changed too.

**What could still be wrong?** Three assumptions deserve priority. The simulator estimates the two-hour online population using potential one-hop neighbors. It assumes every squad has provisioned private GPS. The receiver also loses some late, equal-power overlaps that survived in a different LoRa lab setup. Each can change which copies get sent, heard and cancelled. See [GPS and count sensitivity](CROWD-AUDIT.md) and the [receiver tests](EVIDENCE.md).

The earlier observer estimate near 20% has no matched sender log, location, traffic and receiving conditions for these trials. A receiving log cannot reveal every failed or unheard transmission. We left the loss and utilization scales unchanged. [Load trial inputs and results](CHANNEL-PRESSURE.md) · [Meter definitions](CHANNEL-USE.md) · [Collision controls](SITE-AUDIT.md#local-interference)

## How long does a send take?

Here are the four primary scenarios on the updated map with routine traffic. Each row shows one seeded EF27 Medium Turbo run. The wait starts at request time. Last delivery is the last intended recipient to decode successfully. Final transmission includes replies and late relays. A radio wave traverses 1 km of open air in about 3 microseconds.

| Action | First wait | One frame | Delivered | Last delivery | Final transmission ends |
| --- | ---: | ---: | ---: | ---: | ---: |
| DM a friend | 81 ms | 101 ms | 1/1 | 2.06 s | 251.84 s |
| Text my group | 123 ms | 111 ms | 4/4 | 76.32 s | 5,056.16 s |
| Gate broadcast | 304 ms | 95 ms | 378/499 | 23.28 s | 23.28 s |
| Lone camper | 367 ms | 90 ms | 1/1 | 1.91 s | 4.22 s |

The long group result deserves scrutiny. Of 717 outgoing transmissions, 639 began after the last friend received a copy. The first sender transmitted once. Most of the remaining senders could not read the private payload. A repeated packet can prevent a new insertion while leaving a queued relay intact. Higher-priority traffic can then overtake the relay for a long time. The pinned firmware reproduced the tested queue decisions, given the simulator’s service opportunities. It does **not** establish that 84-minute tails occur at the festival. We kept the full tail visible.

[All sixteen scenario runs](out/2026-timing.csv) include Medium Fast and the quiet controls. The gate broadcast reached 433/499 on Fast and 378/499 on Turbo here. One message cannot rank presets. Compare delivery by a useful deadline, return acknowledgments, original request failures and queue drainage across more send times. [Live and replay timing](TIMING-AUDIT.md) · [Relay tests](QUEUE-AUDIT.md)

## What changed in the simulator

* **Roof crossings.** A 1.5 m grid sometimes missed trucks or added a truck alongside the path. The new solver clips the radio line against rotated footprints. An independent check agreed on all 50,000 handheld-to-camp paths, including 7,043 crossing at least one truck. Tests cover both directions and 2 cm offsets on either side of a vehicle edge. The actual widths and screening properties are estimates.
* **North field.** The model narrows the Court boundary, follows both sides of all three Good Life approaches and adds estimated service aprons, covers and vehicles. The aerial supports the lane. The staff entrance and exact closure remain unverified. [Photo evidence and RF inventory](STRUCTURES.md) cover the Observatory, Giving Tree, arch and remaining structures.
* **Timing.** A single loaded DM with optional traceroute now starts discovery at the request in both the map and Network Load. Previously the map gave it a head start. Live controls show when a pending request will enter the simulated timeline. The two crowd layouts no longer imply specific set times. We moved a stray visitor off a queue divider at the GA entrance. Gate queues still have no throughput model.
* **What stayed uncertain.** The elevation grid reproduced all 705,600 source cells. The USGS 1 m cross-check uses the same survey. The larger uncertainty lies in combining the ideal flat-ground reference with hills, vegetation and dense crowds. For example, at two specific stage-front points the model puts Ranch 33.8 dB below the direct threshold from Sherwood, before collisions. Another radio may bridge that gap. [Elevation and all stage paths](TERRAIN-AUDIT.md)

## What to use for planning

Follow the [organizers’ shared settings](https://efmesh.com/docs/recommended-settings.html) for interoperability. The published EF27 draft uses **Medium Fast**, three hops and CLIENT. The simulator opens on Medium Turbo to compare alternatives. Changing the preset on an individual radio can isolate it from the rest of the group. The [camp hardware check](BEACONS.md) uses 24.5 dBm and +2 dBi on a 3 m support. Handhelds use 20 dBm and −2 dBi. These are modeled connector powers and antenna gains. Measure actual radiated performance and test the return path.

Use the model to shortlist beacon sites. Check several points along an aisle and across parked rows. Repeat at a realistic mounting height. For firmware work, compare completion within a deadline and the rate of unsent original requests alongside queue drops. A shorter packet can coexist with more dropped relay copies. The [battery estimate](SIMULATION.md#hardware-and-battery) projects observed transmit duty and assumes 85% usable capacity. Charging gaps, weather and GPS acquisition time can change who remains online over a weekend.

## What to measure first

1. **Separate packet generation from reception.** For the same 30 minutes at Sherwood, Ranch and a camp, log anonymous offered message counts by type, queue admissions and drops, transmissions, completed and failed reads, duplicate cancellations, carrier frequency, meter samples and receiver uptime. Record the configured groups, GPS sharing, channel order and two-hour online count. Keep payloads, keys and identifying positions private.
2. **Repeat a controlled send in both directions.** Match height and orientation across the front, back and outside of the Court. Compare an open path, a screened fence, the nearest open gate, clear trunks and brush. Include an aisle and a cross-row camp link. Repeat before and during a set. Record every attempt, including silence.
3. **Check the very long tail.** Use a small set of instrumented cards on the exact build. Record when each copy entered, reached the front, deferred, cancelled and transmitted. Separate a full queue from a successful but late delivery. Repeat with and without shared keys. Do not change cancellation policy based on one utilization target.
4. **Validate on different data.** Fit each uncertain physical term on a subset of the measurements. Reserve a different time, path and radio group for checking delivery within 10 and 30 seconds, median and 95th-percentile delay, retries, misses, local meter and queue depth together. Compare modem choices only after these checks.

## Audit coverage

These 36 checks include the original six site concerns. Each row links to the evidence and identifies the remaining uncertainty. Some checks establish code behavior. Others identify what still needs a field measurement.

| Area | Checks | Remaining risk |
| --- | --- | --- |
| [Terrain](TERRAIN-AUDIT.md) | 1 Ground units and datum · 2 Horizontal registration · 3 Ridge diffraction · 4 Flat-ground reflection · 5 Mast height · 6 Terrain model comparison | Survey age, slope changes and correlated losses |
| [Venue](STRUCTURES.md) | 7 Boundary and gates · 8 Maze mesh · 9 Vendors and vans · 10 Stage wings and PA · 11 Camp lanes and RVs · 12 Canopies and tent rows | Unknown heights, openings, side diffraction and temporary layout |
| [Wearers and crowds](CROWD-AUDIT.md) | 13 Carry and orientation · 14 Height and posture · 15 Squads · 16 Staggered departures · 17 Gate capacity · 18 Density sampling | Static queues, walker overlap and limited movement after a set change |
| [Radio environment](EVIDENCE.md) | 19 Understory and moisture · 20 Receiver sensitivity · 21 Preamble acquisition · 22 Capture and overlap · 23 Local emitters · 24 Carrier and bandwidth | A shared noise floor and simplified receiver cannot reproduce hardware-specific errors |
| [Firmware](CHANNEL-PRESSURE.md) | 25 Frame size and coding · 26 TX power and modem · 27 Backoff and detection · 28 Duplicate history · 29 Queue priority · 30 ACKs, retries and route learning | Service timing on real devices, key provisioning and unmodeled faults |
| [Traffic and time](TIMING-AUDIT.md) | 31 Offered text rate · 32 GPS trigger and precision · 33 Online scaling · 34 Meter windows · 35 Background history · 36 Replay and buffering | The short warm-up and current GPS assumptions can differ from an established network |

The [six field checks](SITE-AUDIT.md) quantify the local effects of parking, stage wings, queues, wet vegetation, interference and antenna placement. The [external evidence review](EVIDENCE.md) compares other simulators, issues and papers. [Three open datasets](FIELD-DATA.md) show what outside measurements can and cannot establish.

## Reproduce the study

Use the repository root. The scripts keep the default radio seeds 42–46 and crowd seed 2025 where applicable. The raw results contain synthetic simulation data only.

```sh
node scripts/court_delivery.mjs > out/court-delivery.jsonl
node scripts/scenario_timing.mjs --current > out/2026-timing.csv
for seed in 42 43 44 45 46
do
  node scripts/fence_audit.mjs "$seed"
done > out/2026-fence.jsonl
node scripts/timing.mjs
node scripts/dynamics.mjs
node scripts/channel_pressure.mjs day
node scripts/channel_pressure.mjs night
npm test
```

The [Sherwood script](scripts/court_delivery.mjs) uses full radio matrices and the same packet engine as a manual send. The [fence trials](out/2026-fence.jsonl) use a separate paired control in which only boundary and maze RF is removed. The app always includes those fences in its 2026 layout. Earlier reports retain their original fixtures and can give different numbers.
