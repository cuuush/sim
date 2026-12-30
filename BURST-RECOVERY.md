# Why traffic continues after Stop

**A two-minute text burst can leave most radios full for several more minutes.** In the simulation, Stop ended routine text requests. The DM traffic that followed came mostly from radios forwarding old messages. Later, position reports took over. The long tail is reproducible in this model. Its duration at Electric Forest is unknown.

[Minute-by-minute data](out/receivers/burst-mixed.csv) · [Broadcast tests](out/receivers/burst-probes.csv) · [Run the experiment](scripts/burst_recovery.mjs)

## Watch a burst

1. In **Network load**, start with the afternoon defaults. Raise **texts/h** to 24,000 for two simulated minutes. That is about 6.7 new texts a second across 500 handhelds, roughly 60 times the default. This is a stress test.
2. Tap **Stop**. At 24× the worker can already have about 11 seconds of traffic computed. The clock shows when the edit applies. Blue bars measure new requests. Any separately scheduled surge still runs.
3. Open **Mix → Mesh sends**. Compare new requests, all relays and DM relays over the same five seconds. Tap a map percentage and open the full report for first sends, sender retries and the age of the oldest DM relayed in the window. **Local airtime** counts what one listener logged, so its split can differ.
4. Compare **Queues** at Sherwood and camp. A value of 15 means 15 waiting packet copies per nearby radio on average, including idle radios. Each has 16 slots. Check the split between DM relays and positions. A queue drop can affect one copy while another copy makes it through.

![Queue depth falls slowly after a two-minute burst while position transmissions replace DM relays](charts/burst-recovery.svg)

The upper panel compares identical slider timing with standard duplicate memory, an experimental larger memory, and no new routine texts. The lower panel separates DM relays, position packets including relays, and all remaining transmissions for standard EF27. Every sample uses the same 510 radios.

## Where the traffic came from

The reference run requested **812 texts** in two minutes. Of these, 245 were public, 406 were squad messages and 161 were DMs. After Stop, there were **zero** new text requests. A text waiting for its first chance to transmit can start well after this point.

| Since Stop | Waiting per radio | DM relay starts in preceding minute | DMs delivered / 161 | Sender got ACK / 161 |
| --- | ---: | ---: | ---: | ---: |
| 0 min | 15.05 | 324 | 31 | 29 |
| 8 min | 15.31 | 1,898 | 107 | 97 |
| 15 min | 13.70 | 1,815 | 128 | 114 |
| 30 min | 7.94 | 609 | 136 | 118 |
| 45 min | 6.89 | 404 | 141 | 119 |
| 60 min | 3.71 | 58 | 141 | 119 |

At +8 minutes, 1,898 of 2,079 transmissions across the mesh were DM relays carrying just 127 distinct DM IDs. No DM sender started or retried a message that minute. At Sherwood, DMs accounted for 92.2% of credited packet time and the meter read 34.6% channel use. Those percentages have different denominators.

The last sender retry occurred in minute 9 of the simulation, the last first send in minute 15. During the final 15 minutes of observation, **1,558 of 1,559** DM relay starts carried a DM already delivered to its destination. Only 382 carried a DM whose sender had received an ACK. A relay cannot see the simulator’s global delivery record. The model keeps these copies visible.

Across the full hour after Stop, the engine recorded **103,364** transmissions. These included 50,058 DM copies, 45,783 position copies, 2,794 public texts, 2,620 acknowledgment-related transmissions, 960 squad texts and 1,149 other packets. Of the DM copies, 49,799 were relays. The mix changes substantially with time.

## Why a DM can be forwarded again

- **Queue priority.** A radio lacking the payload key sees a DM requesting acknowledgment. It can give that copy priority 70, ahead of a private broadcast at 64. A readable text can get 100 and an ACK 120. A full queue can reject or replace a copy. See [Router](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L621-L666) and [MeshPacketQueue](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/MeshPacketQueue.cpp#L43-L88).
- **Duplicate memory.** [EF27](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L30-L104) remembers [32 eligible opaque entries](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.h#L119-L132) at each radio. A non-origin duplicate still in that history is suppressed. This can leave a waiting copy intact. An origin retry has a separate exception. After enough other insertions the entry rolls out, even if a matching copy is still queued. The hop budget still limits every path.
- **Local decisions.** A sender can stop retrying without every remote radio learning the outcome. A three-hop limit allows multiple branches at every hop. Queue waits accumulate along those branches. The pinned firmware has no general age cutoff for ordinary waiting copies.
- **Measurements.** Of 49,799 post-Stop DM relays, 38,986 were admitted after history turnover and 26,395 repeated a DM previously transmitted by that radio. The counts overlap. A larger memory would also change which traffic competes for the channel, so these counts cannot simply be subtracted from airtime.

## What changes recovery?

These runs use the same afternoon layout, seed 42 and a two-minute demand window. Queue numbers are means across all radios. The final column counts DM **relay starts** over the following hour. Warm-up packets can appear even in controls.

| Change | Waiting at +8 min | At +45 min | DM relay starts |
| --- | ---: | ---: | ---: |
| [EF27 reference](out/receivers/burst-mixed.csv) | 15.31 | 6.89 | 49,799 |
| [No texts after warm-up](out/receivers/burst-none.csv) | 3.06 | 6.40 | 1 |
| [400 texts/h, then Stop](out/receivers/burst-baseline.csv) | 4.15 | 6.03 | 27 |
| [2,400 texts/h, then Stop](out/receivers/burst-moderate.csv) | 10.96 | 7.56 | 9,813 |
| [All group, 812 requests](out/receivers/burst-groups.csv) | 15.84 | 8.17 | 66 |
| [Two hops](out/receivers/burst-twoHops.csv) | 12.81 | 1.65 | 27,427 |
| [Position sharing off](out/receivers/burst-noGPS.csv) | 15.42 | 0 | 38,791 |
| [Stock 2.8.4 alpha defaults](out/receivers/burst-stock.csv) | 15.42 | 0 | 38,791 |
| [128 entries, trial](out/receivers/burst-history128.csv) | 12.07 | 3.32 | 26,373 |
| [512 entries, trial](out/receivers/burst-history512.csv) | 12.04 | 4.58 | 20,928 |

**Position traffic deserves its own check.** With routine texts disabled after warm-up, 89,565 of 92,464 starts during the following hour were position packets, including forwarded copies. With [both position sharing and routine texts off](out/receivers/burst-idleNoGPS.csv), the total fell to 5,314. In the mixed burst, positions accounted for 2,899 of 3,513 waiting copies at +45 minutes. With position sharing disabled, queues first emptied at +29 minutes. The stock defaults produced the same minute rows as EF27 with sharing disabled in this case. This comparison cannot attribute that improvement to a change in routing. Verify actual GPS participation, channel order and update timing before using this as a forecast. [GPS assumptions](DEMAND-VALIDATION.md)

**Group chat can also fill the network.** With all 812 requests sent to groups, 68,279 group transmissions followed Stop. That control rules out the DM label as a universal chart error.

**Test more duplicate memory before cutting hops.** With 128 entries, DM relay starts after Stop fell 47% and delivery rose from 141 to 156 of 161 DMs. Public delivery fell from 66.5% to 64.0% of intended recipient pairs. With two hops, DM delivery fell to 131 and public delivery to 52.7%. The 128 and 512 settings are offline experiments. A real implementation would need memory, index-width and retry checks. Neither changes the default firmware model.

## Can I still broadcast from Sherwood?

We selected Node 79 near the front of Sherwood Court. Each 60-byte public broadcast ran on its own copy of the live session. Each result includes the future competition from automatic traffic, queued packets, retries and new relays.

| Since Stop | Sherwood meter | Sender queue | Wait to first TX | Reached / 499 |
| --- | ---: | ---: | ---: | ---: |
| 0 min | 39.37% | 15 | 28.135 s | 258 |
| 8 min | 34.58% | 15 | 0.047 s | 282 |
| 45 min | 37.67% | 5 | 0.041 s | 443 |

Even two queues of depth 15 gave very different first-send delays. Priority, radio backoff, signal strength and competing receptions matter. With no burst, the same three times gave 298, 297 and 278 recipients. These individual sends establish neither a universal failure threshold nor a benefit from congestion. [Compare delivery across five layouts](LIVE-REACH.md).

## Confidence and reproduction

The test used 50,000 stationary afternoon attendees, 500 handhelds, ten camp clients, Medium Turbo, three hops, EF27 defaults, no experimental patches and no scheduled surge. The first minute warms up at 400 texts/h. The edit to 24,000 occurs at 0:00, Stop at 2:00, and observation ends at 62:00. No queues were purged. Starting with an already saved high rate also runs the warm-up at that rate. The five-second pulls correspond to 24× playback. [A separate regression](simtests/burst-recovery.test.mjs) compares one-second and five-second pulls, including the events, queues, radio meters and a forecast after Stop.

In [seed 43](out/receivers/burst-mixed43.csv) and [seed 44](out/receivers/burst-mixed44.csv), the DM share of starts at +8 minutes was 93.1% and 93.8%. In the three layouts the first sampled mean below eight waiting copies per radio occurred 27–39 minutes after Stop. This is a descriptive milestone. Automatic traffic can fill the queues again.

Run `node scripts/burst_recovery.mjs mixed 62 42` for the reference rows. Replace `mixed` with the case in the CSV filename, or change the last argument for another seed. Add `--probe` to the mixed, none and twoHops runs to reproduce the independent broadcasts. Run `python3 scripts/burst_chart.py` to redraw the chart from the saved CSVs. Starts, requests and queue drops are per minute. Queue depths and meters are instantaneous at minute end. Started, delivered, confirmed and target counts accumulate for the two-minute cohort only. Group and public delivery count recipient pairs. The maximum DM wait in the CSV measures one queue stay. The live report shows age since the original request.

[Compiled firmware checks](scripts/check_ef27_queue.py) cover airtime, retry timing and selected duplicate paths. The [receiver model](RECEIVER-EVIDENCE.md) approximates carrier sensing and overlapping frames. The simulator retains readable packet history for the packet lifetime, while real cards have finite history. Learned forwarding for readable replies, key availability and the number of radios sharing GPS remain assumptions. A passive monitor at one location cannot establish the contents of all queues. To validate recovery, log synchronized packet IDs, hop counts, queue admissions, drops, on-air times and acknowledgments from several cards during a controlled burst. No real festival trace establishes a 45-minute recovery time.
