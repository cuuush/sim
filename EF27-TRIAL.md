# Can EF27 ease congestion without cutting off a friend?

**Test two changes together on a small, instrumented mesh. Keep the festival build unchanged for now.** When 450 of 500 simulated handhelds changed stages, the share of intended group recipients reached in 30 seconds rose from **52.8% to 92.4%**. The benefit held in all ten layouts. In a one-minute rush, only **6.4% of group messages** reached all four friends that quickly, even with both changes. A relay that sounds redundant can also be the only way across a coverage gap.

To try both together, choose **Crowd & radios → Firmware → EF Mesh · EF27** and enable **Experimental patches**. The same switch appears under Network load settings. A firmware change starts fresh queues. Keep the same map and traffic settings when comparing. The experiment changes simulated handhelds only. Camp clients retain EF27 behavior.

[Review the two source patches](experiments/README.md) · [Compare settings alone](CONFIGURATION.md) · [Timed results](out/ef27-summary.csv) · [Continuous results](out/ef27-long-summary.csv)

**Does this depend on everyone walking at once?** A [follow-up with staggered departures](REVIEW.md#what-if-ef27-changes-while-the-same-people-walk) used five of the ten layouts. Timely group delivery rose from 349/684 to 628/684 recipients. Delivery to all four friends rose from 21/171 to 137/171 messages. DM acknowledgments changed little.

## The two decisions

1. **Back off automatic GPS during congestion.** [EF27's regular position poll](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L678-L741) waits for local channel use below 25% on clients. A [fresh fix](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/gps/GPS.cpp#L1717-L1731) can [send through another path](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L837-L876) that checks distance and time but skips that gate. The proposed callback honors the same busy limit and Smart setting. A skipped fix leaves the next regular check free to evaluate the latest position. An older packet already queued may still leave. Manual responses stay unchanged. All study runs have Smart on. [Upstream discussed making it always on](https://github.com/meshtastic/firmware/pull/7932#issuecomment-3270741812), so the switch behavior is a separate policy decision for maintainers.
2. **Let a waiting relay stand down after two other forwards.** [EF27's opaque relay path](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L30-L99) applies to a frame the radio can receive but cannot read. Its 32-entry history usually blocks a new enqueue of the same packet. The original queued job survives. [Readable flooding has its own cancellation logic](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/FloodingRouter.cpp#L132-L170). The trial lets a CLIENT / ALL handheld withdraw one pending opaque broadcast after it successfully receives two matching forwards with different qualifying relay bytes and enough remaining hops. It leaves direct messages, ACKs, readable packets and transmissions already in progress alone. Source retries protect a pending copy. **Use the unmodified build at camp.**

A radio without the key cannot reliably distinguish group texts from private position frames. This explains why both policies matter. In the walks, changing relays alone freed enough opportunities for average position starts to rise from 30 to 166. The local meter barely changed. Gating fresh positions alone also left large queues. Together the changes brought position starts to 96 and improved timely delivery of both texts and private fixes.

## What changed during a stage change?

Each row replays the same short messages, sender, recipients and send times within each layout. A five-person group gives four recipient opportunities. The clock starts at the user's request, so waiting and failed sends count. Group delivery is a simulator observation. A live sender cannot infer this from a rebroadcast.

| EF27 handhelds | Local meter | Detectable busy | Group recipients by 30 s | All four by 30 s | By observation end | Waiting at minute 10 |
|---|---:|---:|---:|---:|---:|---:|
| Unmodified | 44.8% | 60.1% | 678/1,284 (52.8%) | 16.5% | 79.5% | 7,366 |
| GPS check alone | 44.7% | 60.0% | 700/1,284 (54.5%) | 17.8% | 81.8% | 7,214 |
| Two forwards alone | 45.1% | 59.6% | 804/1,284 (62.6%) | 32.4% | 82.5% | 6,732 |
| Both | 38.2% | 49.7% | 1,186/1,284 (92.4%) | 80.7% | 98.1% | 661 |

- With both policies, 259/321 group messages reached **all four** friends in time, up from 53. Direct messages within 30 seconds rose from 159/166 to 164/166. By observation end 165 DMs arrived in both conditions, with 123 versus 125 confirmations. An arrival and an ACK are different events.
- The GPS check alone reduced the average number of distinct sender–friend pairs that exchanged a timely private location from 11.8 to 8.6. With both policies it reached 96. These counts omit the age of a stored fix. Check actual location staleness before accepting a delay.
- Average relay queue drops fell from 15,535 to 39 with both changes. These count rejected or evicted copies. Likewise, withdrawing 21,606 queued jobs per walk saved far fewer actual transmissions. Total relay transmissions fell from 10,219 to 7,374 as other traffic used the space.
- In the surge, 125 different users each sent one additional short group check-in over 60 seconds. Timely surge deliveries went from 1,511 to 1,780 of 5,000. Only 80 of 1,250 messages reached all four promptly. Average backlog remained 7,538 of 8,080 queue slots at minute four. Keep check-ins spread out. An automatic group resend or a response from every recipient adds traffic during the hardest minute.

### Partial rollout matters

With **both** changes enabled on a random subset of handhelds, timely walk delivery was 78.5% at about half adoption and 88.6% at about 80% adoption. This was a mixed deployment of trial and original EF27 clients. The four-job guard at full adoption reached 78.3% and left 3,838 jobs queued. It helped protect quiet bridges at a substantial cost under load. Combining both unguarded changes with the earlier squad GPS settings reached 94.3%, but removes coarse public positions that may inform the organizer’s crowd counts.

## Why run for two hours?

During ten-minute stationary afternoons, withdrawing queued relays after two qualifying forwards lowered the typical handheld meter from 40.9% to 29.1%. Timely group deliveries rose from 471/584 to 551/584. The original model still accumulated a backlog after minute ten.

Below are **second-hour** results from three independent starts with different layouts and message schedules. Each comparison includes the same 420 text requests across those runs, including 248 group messages. The normal traffic continues another 30 seconds to score the last requests. Automatic hop adaptation for routine frames is active. No one is moving, so there is no fresh movement trigger to gate.

| Handheld change | Group by 30 s | All four by 30 s | DM by 30 s | Mean queued copies | Ranch / GA busy |
|---|---:|---:|---:|---:|---:|
| Unmodified | 408/992 | 13/248 | 116/136 | 5,400 | 55.3% / 64.1% |
| Squad GPS settings only | 523/992 | 34/248 | 123/136 | 4,745 | 54.2% / 57.5% |
| Two forwards on about half | 839/992 | 151/248 | 126/136 | 1,629 | 49.3% / 52.7% |
| Two forwards, four-job guard | 887/992 | 176/248 | 128/136 | 584 | 51.0% / 59.4% |
| Two forwards on every handheld | 974/992 | 236/248 | 136/136 | 77 | 19.2% / 24.6% |
| Two forwards plus squad GPS | 968/992 | 233/248 | 135/136 | 79 | 19.3% / 22.5% |

The two-forward change took mean relay drops from 65,192 per hour to 65. The headline depends on the hour. In hour one, group delivery within 30 seconds went from 625/1,156 to 1,040/1,156 and Ranch busy went from 56.5% to 41.0%. The second-hour shift includes the model's [routine hop adaptation](web/adaptive-hops.mjs) and feedback from changing GPS load. Treat the size of this gain as a hypothesis to test.

## Where it fails

[One reproducible counterexample](simtests/ef-airtime.test.mjs) uses five radios and a single permitted relay hop. The sender reaches three radios. Two relay at 4.01 and 5.31 seconds, but neither reaches the friend. The third is the sole bridge and would transmit at 8.26 seconds. It hears both earlier copies and cancels. The friend gets nothing. Requiring **four total queued jobs** before canceling protects this particular quiet bridge. A busy bridge can still lose its transmission.

In ten smaller daytime layouts with 100 users and no camp radios, 233/292 intended group recipients were reached within 30 seconds under EF27. With one qualifying repeat, that fell to 217. Two repeats reached 232 and the four-job guard reached 236. With two repeats, timely whole-group delivery dropped from 54.8% to 47.9%. The guard restored 54.8%. With five camp radios, the unguarded rule reached 288/292 versus 282/292 for the reference. These small counts cannot establish a universally safe threshold.

## What to ask the EF Mesh maintainers

### Discussion draft

> Would you be open to a small bench test of two EF27 changes on T1000-E and X1 handhelds? In the EF27 code we checked, a fresh GPS fix can skip the usual busy-channel check. A queued broadcast the radio cannot decrypt can also survive later copies. We tried deferring the fix on busy channels and canceling a waiting copy after two qualifying forwards. With gradual crowd movement and 500 simulated handhelds, 80% of group messages reached all four friends in 30 seconds, up from 12%. These are simulations. In a sparse test, the relay rule also silenced the only bridge to one friend.
>
> Could we compare each change on its own and together, with camp clients unchanged? I’d start with a dense group and a shielded receiver behind one relay. I’d track queue losses, actual deliveries, DM acknowledgments and GPS freshness. The [source patches and checks](https://github.com/cuuush/sim/tree/main/experiments) are opt-in. The [paired results](https://github.com/cuuush/sim/blob/main/REVIEW.md#what-if-ef27-changes-while-the-same-people-walk) include the failures.

### Bench plan

Start with the normal [community modem, three hops and CLIENT / ALL](https://efmesh.com/docs/recommended-settings.html). Use test-only private channels and identical requests across builds. Keep position sharing opt-in. Agree on whether the fresh callback should honor the legacy Smart switch separately from the busy check.

1. Compare unmodified EF27 against the patched code with flags omitted. Then test the GPS gate alone, relay change alone, both together and both with the four-job guard. Read back settings after reboot. Test simultaneous startup separately from a warmed network.
2. On the bench, establish a dense set of mutually audible clients. Add one shielded destination reached only by a late relay. Verify that topology using direct sends with other relays off. Repeat at queue depths 1, 3, 4 and 16, under Bluetooth sends, during active reception and with a mix of updated and original radios. Swap devices between roles. Include weak links, returning source retries and changing locations.
3. Log aggregate local meter readings, queue depth, queue rejection and eviction counts, actual relay starts, experimental withdrawals, timely recipient arrivals, DM ACKs and the age of the newest received fix. Use test IDs and synchronized clocks at both ends. Separate original requests from repeats and GPS from user texts **at the sender**. Keep logs local. Use several receivers, including forest and camp edges. A remote listener can [miss reports from busy radios](OCCUPANCY.md#why-a-remote-report-can-look-quieter).
4. Stop if the change reproducibly silences the only bridge, disrupts Bluetooth or transmission scheduling, interferes with DM retries or makes location data unacceptably stale. First require comparable delivery in the sparse topology. Then evaluate timely group delivery under load. Keep the original image available for rollback.

### Related work

- The [Meshtastic broadcast guide](https://meshtastic.org/docs/overview/mesh-algo/) explains why a sender can hear a rebroadcast without getting a receipt for each friend. EF27 handles [opaque traffic before the normal receive filter](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L1967-L2001). [Upstream #11522](https://github.com/meshtastic/firmware/pull/11522) added duplicate admission control. Increasing that history alone still leaves the first queued job.
- [#12431](https://github.com/meshtastic/firmware/issues/12431) and [#12547](https://github.com/meshtastic/firmware/pull/12547) concern rate limits on unknown traffic. Many low-rate senders can still produce a busy channel. [#12544](https://github.com/meshtastic/firmware/pull/12544) changes timing. [#12631](https://github.com/meshtastic/firmware/pull/12631) and [#12635](https://github.com/meshtastic/firmware/issues/12635) concern routing opaque unicasts. None establishes a safe cancellation threshold for these broadcasts.
- Counting corroborating transmissions has precedent in [RFC 6206, sections 4 and 6](https://www.rfc-editor.org/rfc/rfc6206.html#section-4). This experiment retains EF27's existing radio timing. It does not implement Trickle. Neither that RFC nor the field observer supplies the thresholds two and four.

## How to read the evidence

[Raw timed runs](out/ef27-pressure.csv) · [Raw two-hour sessions](out/ef27-long.csv) · [Decision rule](web/ef-experiment.mjs) · [C++ host checks](experiments/README.md)

- Timed tests use ten widely spaced seeds, a fixed 50,000-person festival model, separate radio placements, synthetic short texts and the [EF27 source profile](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc). The model assumes roughly equal T1000-E and X1 use, five 3 m camp clients unless stated, mixed private squads with 65% active senders, and permission for those senders to share precise fixes on real squad keys. The placeholder squad cannot share positions. No personal field records are used.
- The offered mix is 10% public, 60% private group and 30% DM. Expected routine totals are 150 texts/h across 500 users in the afternoon, 330/h on the walk or in the rush, and 66/h across 100 users in small layouts. The 125 extra rush requests start two minutes into the four-minute window. Only those extras count toward the rush group score. The longer walk and stationary tests each last ten minutes. After one minute of warm-up, each fixed test scores requests in its window and allows another minute after new demand stops. Late-window outcomes can therefore be optimistic. Work can remain after observation ends.
- The local meter is the median over time per handheld and then across handhelds, averaged over layouts. Detectable busy is the median fraction of time with at least one above-sensitivity signal, averaged over layouts. Ranch and GA are individual passive listeners. All queue totals count waiting jobs across all radios, excluding transmissions in progress and retry timers. The timed tables use a final snapshot. The continuous tables average 3,600 one-second samples per hour per layout. Delivery pools first readable arrivals. The four recipients of one send are correlated.
- The results describe this simulated network. The model approximates fading, body shielding, vendor and vehicle clutter, GPS motion, contact histories and radio interrupts. It estimates online population from the initial usable links instead of a two-hour device database. No simultaneous boot, BLE scheduling or overlapping queue edits, receipt of malformed packets, missing keys for DM destinations, independent position jitter or cross-modem fleet is modeled. Handheld enrollment is randomized independently of position. A concentration of original devices in one area could behave differently. No adjustment targets a particular measured percentage.
- The [original settings study](CONFIGURATION.md) used adjacent seeds. After four minutes some offered times, message types and size draws repeat on different radios across those runs. The new comparison spaces the seeds beyond the per-radio stream offsets. Exact comparisons within a seed remain paired. The group outcomes and meter percentages are exploratory, with neither a guaranteed coverage boundary nor a universal healthy utilization level.

### Data labels

`ef` is the reference. `gate` defers eligible fresh smart fixes on busy clients. `twoCopies` uses the proposed relay policy. `oneCopy` and `threeCopies` are simulator-only sensitivity checks. `both` enables both policies. `guard` adds the four-job condition to the relay policy. `half` and `halfGuard` update approximately half the handhelds for relay behavior. Suffixes `50` and `80` apply both changes to the same random subset. `installed` counts handhelds with the **relay** experiment, so the GPS-only row has zero. `suppressed` counts withdrawals during the measurement window. `lastHop` counts those triggered by a zero-remaining-hop copy.

`squad` uses the [three GPS configuration changes](CONFIGURATION.md#what-i-would-configure) with the reference firmware. It leaves private sharing enabled, turns off forest-chat GPS, removes optional fields and uses a one-hour base. `squadTwo`, `squadGuard` and `squadBoth` add the corresponding experiments.

## Reproduce

From the simulator root with Node 24 and Python 3. Use the [separate checks](experiments/README.md) to compare the source patch to the offline rule. The data include 660 distinct fixed windows and 18 continuous two-hour sessions. We also repeated 70 fixed controls and three continuous controls in the separate sweeps and checked that every output field matched. The consolidated commands reuse a single control for each layout and workload.

```sh
seeds="42 104771 209573 314381 419173 523927 628687 733451 838207 942967"
node scripts/config_pressure.mjs --firmware $seeds > out/ef27-pressure.csv
node scripts/config_pressure.mjs --small-firmware $seeds | tail -n +2 >> out/ef27-pressure.csv
python3 scripts/config_summary.py out/ef27-pressure.csv > out/ef27-summary.csv
node scripts/config_long.mjs --firmware 42 104771 209573 > out/ef27-long.csv
python3 scripts/config_summary.py --firmware-long > out/ef27-long-summary.csv
```
