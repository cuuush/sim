# What gets out of Sherwood Court?

**Everyone assigned to Sherwood Court received the public broadcast in all 24 checks on the revised map.** Outside that audience, 63% of handhelds received it in the afternoon and 51% at peak night. Wide differences across runs make the local meter a poor predictor of how far one message will get.

[Open Sherwood Court](https://cuuush.github.io/sim/?map=sherwood) · [Download the runs](out/sherwood-rf.csv) · [Reproduce the study](#method)

## The map with the Giving Tree clearing

We reran the same 12 layouts in each scene after updating the [fence and crowd near Water Road](WATER-ROAD.md). The new clearing draws 27 people from the path in the afternoon and six at night. The ground data did not change.

| [Revised map](out/sherwood-map.csv) | Afternoon | Peak night |
| --- | ---: | ---: |
| Sherwood map listener’s radio meter | 37.4% | 35.9% |
| Detectable time | 48.3% | 46.5% |
| Received at Sherwood | 492/492 | 1,392/1,392 |
| Received across the festival | 3,934/5,988 | 3,732/5,988 |
| Festival-wide delivery | 65.7% | 62.3% |
| Recipients per send | 226–489 | 214–449 |

The average direct reach was unchanged and both meter means moved by less than 0.3 percentage points. Yet the final recipient counts changed in every run. Small changes to a busy mesh can change which relay wins a slot and which copies collide. These trials cannot establish a benefit or penalty from that particular fence.

**Why did some radios miss the message?** In the afternoon, 86.5% of missed recipients never heard a copy strong enough to decode. At peak night that share was 82.4%. We classified each miss by the strongest copy at that radio. An earlier collision can still stop a nearby relay from sending.

| Reason at the receiving radio | Afternoon | Peak night |
| --- | ---: | ---: |
| All copies below sensitivity | 1,776 | 1,859 |
| Collision | 153 | 189 |
| Already receiving another packet | 124 | 208 |
| Transmitting | 1 | 0 |
| Total missed deliveries | 2,054 | 2,256 |

[Relays by message type](RELAY-MIX.md) · Relays accounted for 99.2% of the summed transmission time the listener could detect in the minute before the afternoon sends and 99.0% at night. This counts simultaneous transmissions separately. The radio meter above measures how busy one receiver was.

Choose **Revised map** to compare those sends. All other changes and the tables below use the earlier map throughout, keeping geometry fixed for the radio experiments.

<!-- rf -->

## What the sender and a nearby radio heard

For each layout we kept the same front-of-stage sender. We reran the whole network when we changed a setting, so a new decode could trigger a relay, cancel an existing one or change the next radio’s wait. Figures are means across 12 matched layouts per scene on the original study map.

| Default mix | Afternoon | Peak night |
| --- | ---: | ---: |
| Sherwood map listener’s radio meter | 37.6% | 36.1% |
| Time a signal was detectable there | 48.3% | 46.6% |
| Sender’s own radio meter | 31.9% | 32.5% |
| Other handhelds above sensitivity directly | 92.25 | 138.58 |
| Other handhelds decoding the first send | 70.25 | 126.92 |
| Delivered after forwarding, out of 499 | 288.4 | 339.1 |
| Received at Sherwood, across all layouts | 492/492 | 1,392/1,392 |
| Festival-wide delivery | 57.8% | 68.0% |

The night audience packs more radios near the source. Both the sender and listener sit at Sherwood, in different places. The listener never transmits and the sender is worn. Their readings differ even before the send.

**Where did the copies stop?** Among missed recipients, 2,174 of 2,527 in the afternoon and 1,345 of 1,919 at night had no transmitted copy above sensitivity. The remaining afternoon misses were 240 collisions, 111 radios already locked to another packet and two transmitting. At night those counts were 422, 148 and four. These describe the strongest attempted copy at the destination. A collision farther upstream can prevent the only nearby relay from transmitting at all.

## Did we count trees and people twice?

**We found and fixed a moving-wearer error.** When a radio moved ahead of the crowd snapshot, the model could count its wearer at the old location while subtracting a bystander at the new one. The largest correction across 1,000 walking links was 0.174 dB. That bug did not affect these stationary runs.

There is no second application of the same crowd or tree formula. The elevation grid is bare ground. [ITU-R P.833](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.833-10-202109-I%21%21PDF-E.pdf#page=4) treats vegetation as additional to terrain diffraction. Both people and trees can also attenuate one path. The open question is how much of their **combined** loss survives when the strongest signals take other paths.

We compared two deliberately strong changes. One removes crowd exposure under tree crowns before calculating the saturating crowd loss. The other allocates both losses to shared sections in proportion to their exposure, then subtracts the smaller share. The second can remove more loss than dropping all those crowd samples. Neither is a measurement.

| Assumption | Afternoon meter | Delivery | Night meter | Delivery |
| --- | ---: | ---: | ---: | ---: |
| Default | 37.6% | 57.8% | 36.1% | 68.0% |
| Skip crowd under trees | 38.9% | 64.9% | 36.7% | 55.1% |
| Discount shared loss | 38.7% | 70.1% | 37.7% | 75.9% |
| Ground permittivity 4 | 38.1% | 65.3% | 36.7% | 63.1% |
| Ground permittivity 30 | 37.2% | 62.2% | 36.9% | 60.0% |
| Ground coherence 0.99 | 38.3% | 72.2% | 36.8% | 77.1% |

**Why did skipping people sometimes hurt?** At night, removing crowd samples under canopy left the sender’s direct reach unchanged in all 12 layouts. In seed 45 the same 136 radios were in range, but first-send decodes fell from 110 to zero. A later attempt got through. Final delivery fell from 481 to 258. A change to propagation affects competing traffic across the network too.

**Ground cancellation deserves a field test.** The default combines the direct and reflected fields above a smooth plane, then adds incremental obstruction loss. Even on uneven or wooded ground, those two fields retain perfect phase coherence in the reference calculation. At 500 m between 1.22 m antennas, changing the interference term from 1 to 0.99 cuts predicted ground loss from 18.54 to 14.80 dB. Changing permittivity alone from 4 to 30 moves that loss by just 0.59 dB. The 0.99 case tests sensitivity to nearly perfect cancellation. We have no site measurement for it.

With weaker cancellation, afternoon delivery rose in nine layouts. At night it rose in seven. The paired change at night was +9.2 percentage points with a wide resampling range of −6.1 to +25.5. See [the ground calculations and field checks](LOSS-OVERLAP.md) and [mean losses on each sender’s 499 paths](out/sherwood-paths.csv).

## Which card works better?

The simulator gives the older **T1000-E** an estimated −126.2 dBm receive threshold and the **MeshTracker X1** −127.5 dBm at Medium Turbo. At equal output the X1 can detect slightly weaker signals. That also changes when a radio waits and which packets it tries to repeat.

| Fleet | Afternoon meter | Delivery | Night meter | Delivery |
| --- | ---: | ---: | ---: | ---: |
| Half each at 20 dBm | 37.6% | 57.8% | 36.1% | 68.0% |
| All T1000-E at 20 dBm | 38.0% | 61.1% | 36.9% | 59.0% |
| All X1 at 20 dBm | 37.6% | 60.0% | 36.2% | 67.5% |
| Half each, X1 at 10 dBm | 38.5% | 51.4% | 36.8% | 60.6% |
| All X1 at 10 dBm | 36.8% | 53.2% | 36.9% | 45.7% |

We would **measure output on flashed cards before buying one model for range**. The [US test reports and firmware settings](CARD-EVIDENCE.md) support a 20 dBm T1000-E test and a 10 dBm X1 sensitivity case. The X1 certification used a different test configuration. The EF27 command alone cannot establish radiated power. The comparison keeps −2 dBi per handheld. The separate antenna test replaces that assumption with −3.5 and −3 dBi respectively from the measured efficiencies. It leaves the passive reference fixed.

## What a collision does to the meter

We replayed exactly the same baseline transmissions at a passive receiver, freezing all relays and arrival times. These counts pool 24 one-minute windows. A copy is one physical transmission, including repeats. A payload that fails its CRC still contributes to the meter. A header that never locks does not.

| Receiver | Copies above sensitivity | Decoded | Failed CRC | Mean meter |
| --- | ---: | ---: | ---: | ---: |
| T1000-E | 9,282 | 5,594 | 489 | 36.83% |
| X1 | 9,565 | 5,629 | 537 | 37.33% |

The X1 detected 283 additional copies and decoded 35 more on balance. The remaining above-threshold copies include collisions before the header completed and packets arriving while the radio was locked. Both cards currently use the same collision model. Their real detector settings differ.

The default requires five usable preamble symbols and a 6 dB margin over simultaneous interference. Even a brief dip after a valid header can spoil a payload. We kept the header rule and tested a 3 dB payload margin. **The T1000-E decoded 27 more copies with no change to its meter** because those copies had already counted as CRC failures. See [receiver evidence](RECEIVER-EVIDENCE.md) and [all fixed replays](out/sherwood-replay.csv).

With forwarding active again, that same change raised afternoon delivery from 57.8% to 73.3%. It improved ten of 12 layouts, a mean increase of 15.5 percentage points with a resampling range of +6.4 to +24.5. At night delivery changed from 68.0% to 67.4%, with six improvements and a range of −17.1 to +17.1 points. A network can respond very differently from the receiver tested in isolation. This is a test of the model, not a setting to change on a card.

## Why the airtime discrepancy remains

In the minute before the send, forwards accounted for **99.2% of summed detectable transmission time in the afternoon and 98.9% at night**. This adds overlapping copies separately. The day listener heard about 36 seconds of relay copies and 0.28 seconds of originals per minute. Its detectable time after merging overlaps was about 29 seconds. Its meter counted 37.6% using firmware-style time buckets. Those are three different measurements.

The hop limit controls how far a chain extends. Many radios can still forward at the same hop. In the modeled [EF27 build](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L1966-L1999), an unreadable packet takes a [separate forwarding path](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L30-L100). A duplicate can prevent a second queue entry while leaving the first queued copy in place. The public test message went into that background. The relay share includes all traffic types and cannot by itself identify the encrypted fraction.

We checked this mechanism in a [separate 101-radio test](simtests/forwarding.test.mjs) with identical 105 dB links, no background traffic and no camp clients. All 100 peers heard the first send. One public message produced eight relays. A private message to four friends produced **96 relays from 96 different nonmembers**. The result held with one hop or three. On the actual simulated map, the public test message averaged 14.3 total transmissions in the afternoon and 15 at night, including the original.

None of the tested changes reduced the mean Sherwood meter to the roughly 20% previously observed on one festival radio. Before using last year’s reading to adjust loss, match receiver location, firmware, modem, transmit power, crowd, channel membership, GPS adoption and observation window. Compare originated and forwarded frames separately. [Traffic and queue checks](CHANNEL-PRESSURE.md) explain why a lower meter can accompany more drops.

## Method

We tested 18 configurations × 12 seeds × two scenes, **432 distinct simulated sends**. The 24 baseline rechecks matched exactly. The ten matching 500-card runs from the [previous study](REALISM.md) also reproduced delivery, copy counts and sender readings.

* Each scene fixes 50,000 people on the 2026 map, crowd seed 2025. Seeds 42–53 vary wearer selection, radio assignment, link shadow and traffic. The sender is the nearest Sherwood audience member with a radio to the front-rail reference. Each run has 500 handhelds, ten camp clients and 499 intended recipients.
* We used stationary EF27, Medium Turbo, three requested hops, 80% exterior clips and 20% inside backpacks. All handhelds have squads, with private position sharing enabled and a target of 400 new texts per hour across the fleet. These assumptions can drive relay traffic even without a set change.
* The engine starts at −60 seconds. Each request occurs at second 130. We follow its copies to completion with competing traffic. The meter uses six phased ten-second buckets including the partial current bucket. Detectable time merges intervals in seconds 70–130. Site-wide starts count starts in that window. Passive replay counts copies finishing in the window.
* In the explorer, direct reach counts cards above sensitivity before interference. First send counts successful direct decodes. The 3 and 9 dB capture tests change the whole frame. Payload tests change only interference starting after header validation. The combined case changes coherence, shared loss and the payload threshold together.
* Resampling ranges are the middle 95% of 10,000 paired bootstrap means across 12 seeds within each scene. They describe these simulated layouts only. We tested many changes without a multiple-comparison correction. The small sample, shared crowd and uncertain physics rule out precise festival forecasts.

To reproduce the 24 revised-map checks, run `node scripts/sherwood_rf.mjs --baseline {42..53} > map.jsonl` and `python3 scripts/sherwood_summary.py --map map.jsonl` in Bash at the project root.

For the 432 comparisons before the Giving Tree update, use [revision 0f2bf6c](https://github.com/cuuush/sim/tree/0f2bf6c822fc55b689bc6b3aac9b60fbd54bf6ae). Run the commands below in Bash at that revision. [Simulation](scripts/sherwood_rf.mjs) · [Receiver replay](scripts/receiver_replay.mjs) · [Checks and intervals](scripts/sherwood_summary.py)

```bash
node scripts/sherwood_rf.mjs {42..53} > runs.jsonl
node scripts/sherwood_rf.mjs --extra {42..53} > extra.jsonl
node scripts/sherwood_rf.mjs --understory {42..53} > understory.jsonl
python3 scripts/sherwood_summary.py runs.jsonl extra.jsonl understory.jsonl
```
