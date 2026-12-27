# Forest Mesh live simulation audit

**Current reference.** The [400-radio comparison](OCCUPANCY.md) checks the EF27 timing model, duplicate suppression, sensor sampling and [2026 structures](STRUCTURES.md). The [updated timing examples](BROADCAST.md) and [web regression cases](out/interactive-reference.csv) use current interactive defaults. The measurements below predate these changes and describe a timed experiment. Continuous Live now runs until paused or closed. The browser now restarts an eligible queued wait on completed receive interrupts. See the [current receiver assumptions](SIMULATION.md#reading-a-route).

[Try the simulator](https://cuuush.github.io/sim/) · [One DM](https://cuuush.github.io/sim/?scenario=stages&preset=MediumFast) · [Group message](https://cuuush.github.io/sim/?scenario=gate&preset=MediumFast) · [Broadcast timing](BROADCAST.md) · [Load data](out/mixed-study.csv) · [RF checks](out/live-rf-check.csv)

**Keep MediumFast at three hops as the configuration to beat. Field-test MediumTurbo at two and three hops under the same traffic, especially at camp edges.** MediumTurbo cut waits in the crowded test below. Even its best run reached every intended friend for only 20 of 125 messages. A faster modem also loses about 3 dB of modeled sensitivity. More relays can improve a weak path and make a busy channel worse at the same time.

These are model checks and planning experiments. No festival radio logs were used to fit the traffic rates or the propagation coefficients. One layout cannot predict this year's reliability.

## What the live test counts

In **Network load → Normal**, a four-minute seed-42 run starts with 500 handhelds and five 3 m camp clients. There is a minute of background activity before the visible clock. The radios use MediumFast and three relay hops. Delivery gets up to another minute after the chart stops. There are no extra diagnostic sends in this view.

| Message | Requests | Intended deliveries | Observed outcome |
|---|---:|---:|---|
| Public | 12 | 5,988 | 2,394 received |
| Private group | 17 | 68 | 56 received |
| Direct | 5 | 5 | 5 received, 3 confirmations returned |

A private group message is one encrypted channel broadcast. A group of five includes the sender. A DM has one destination and a return path. **A missed DM confirmation does not prove a missed delivery.** In the example two people had the message even though their senders lacked confirmation. Only a reply from the person can establish that they saw it.

To reproduce the next test, choose **Chat** and then **Mixed**. A quarter of the handhelds each request one 60-byte group text over a minute starting at 2:00, while people walk between stages. Routine messages continue. The 125 surge senders have four intended recipients each. Changing modem or hop limit keeps the requested texts, times, destinations and byte counts fixed. The GPS schedule responds to sensed airtime.

| Preset and relay hops | Started within 60 s | P95 wait for first TX | Friends reached | All four friends reached | Packets waiting at 4:00 |
|---|---:|---:|---:|---:|---:|
| MediumFast 3 | 119/125 | 42.6 s | 163/500 | 8/125 | 7,590 |
| MediumFast 2 | 122/125 | 37.7 s | 182/500 | 13/125 | 7,603 |
| MediumTurbo 3 | 124/125 | 12.1 s | 202/500 | 13/125 | 7,666 |
| MediumTurbo 2 | 125/125 | 11.5 s | 209/500 | 20/125 | 7,439 |

P95 includes requests that started. The 60-second column counts all requests. The queue total includes relays, GPS, acknowledgments and other packets. At 4:00 the MediumFast three-hop run had four original texts still waiting for a first transmission. During the four minutes, 22,322 forwarded copies were rejected or evicted. Losing copies is different from losing 22,322 user messages.

Sherwood Court reached a mean of 16 waiting packets per radio within 150 m at 3:07 in that run. The busiest one-minute airtime reading was 98.9% at the Observatory. **Check both places.** Airtime is the union of detectable transmissions at each of nine passive listeners. A collision can occupy the channel without delivering anything. The queue chart uses the actual radios in the selected area each second. The map colors queue depth and marks recent drops in pink. The listeners cannot relay or contribute traffic.

## What changes the result

The reference is the [EF Mesh fork at 5741a58](https://github.com/efmesh/firmware/tree/5741a58a2dc2ce1524216333269a92b35c20f146), [version 2.8.4](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/version.properties), with a [draft EF27 profile](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L1-L41). It is a source-based approximation. Stock builds, radios upgraded without resetting and other app versions can differ.

- **Private forwarding.** A radio can forward a message without a key to read it. [NextHopRouter](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L29-L80) uses a separate recent-packet list for these frames. A repeated origin transmission is an exception. Readable messages have different duplicate suppression. This is why even a small group can occupy so much of a fleet configured to relay. The experiment assumes every radio is an eligible client. Other roles, rebroadcast restrictions or fewer provisioned groups could change the ranking.
- **Reliability.** [Phone-requested retries](RECEIVER.md#phone-client-retries) are on by default in the browser. Channel texts get up to three origin attempts. Hearing a relay stops retries even if nobody in the group received the text. A readable echo also extends other pending timers on that radio, following [ReliableRouter](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/ReliableRouter.cpp#L96-L109). A DM can use up to five attempts. DMs assume both parties already have the required public keys. Unknown keys, contact discovery and app-side failures are outside this test.
- **Routing.** [Confirmed next-hop evidence](FESTIVAL.md#discovery-and-retries) can help subsequent DMs. Broadcasts still flood. The model uses synthetic device IDs and estimates neighbor history from direct audibility. A single-send scenario cannot demonstrate the effect of eight prior exchanges. Choose **Test eight send times** to retain history. Zero hops is a direct-only experiment. Four through seven require a fleet outside the event cap. [Automatic hop scaling](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/HopScalingModule.cpp#L411-L467) needs longer history than this fresh four-minute simulation. An established event mesh may already have that history.
- **Queues and GPS.** The [16-slot priority queue](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/MeshPacketQueue.cpp#L13-L89) favors acknowledgments and user texts over local routine fixes. Forwarders infer priority from what they can read. A [new primary fix](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L439-L503) replaces a queued older primary. The draft blocks positions on the default public channel. A provisioned squad can send precise fixes and a separate coarse forest-chat copy.
- **Selective position updates.** The event defaults are 900 s periodic, 200 m smart distance and a 300 s smart minimum. Scheduled polls hold fixes at 25% local busy time. Turning off **Smart position checks** disables that periodic movement check. The [fresh-fix callback](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L837-L876) can still trigger a send when time and distance qualify, outside the [periodic gate](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L678-L745). Turning off **Hold GPS on busy channels** tests a firmware change. Leave it on for this reference. In the MediumFast three-hop meetup, bypassing the gate increased original packet queue drops from 158 to 981. Those drops include automatic packets.
- **Human behavior.** [Mixed traffic](web/traffic-mix.mjs) draws UTF-8 lengths from 24 synthetic festival messages. Each radio offers an assumed 0.25 public texts and 0.15 DMs per hour. About 65% are active squad users and offer 0.4 more group texts per hour. Everyone has a group for reception and the surge. Active users DM a groupmate. Others DM a random known peer. Routine arrivals are independent, so reply chains, organized announcements, correlated friend locations, human resends and unknown attendees can give different results. The 25% surge is a stress test.

In the MediumTurbo two-hop meetup, changing just the receive timer moved delivery from 209 to 223 copies. Disabling phone retries yielded 234. Adding 6 dB of external noise yielded 228. A higher noise floor can suppress competing relays, and one change can reorder hundreds of transmissions. This is a reason to repeat the comparison across crowds and measured conditions. It provides no basis for intentionally worsening sensitivity.

## How much can the RF assumptions matter?

We sampled 4,000 distinct pairs from all 505 radios, following the same pairs through five movement snapshots. We recomputed each path in both directions, added the same pair shadowing, and compared with the radio matrix. The stored losses matched at Float32 precision. The density integral stayed within 0.006 person of 50,000 and no radio occupied a vehicle cell at these snapshots.

At the start of the walk, **2,378 of 8,000 directions** exceeded the MediumFast sensitivity threshold before any scheduling, interference or forwarding. Each row below changes just one term in that comparison.

| Sensitivity test | Directions above threshold | Change |
|---|---:|---:|
| Add 6 dB to noise floor | 2,077 | −301 |
| Scale foliage loss to 75% / 125% | 2,676 / 2,170 | +298 / −208 |
| Set crowd loss limit to 18 / 30 dB instead of 24 dB | 2,764 / 2,189 | +386 / −189 |
| Halve the positive smooth-ground loss on blocked paths | 2,655 | +277 |
| Halve the additional vehicle roof loss | 2,398 | +20 |
| Halve the loss through the wearers themselves | 2,772 | +394 |

These are deliberate perturbations with different magnitudes. They are neither confidence intervals nor fitted corrections. In the night sample, 2,344 of 4,000 paths came within 1 dB of the assumed crowd cap. Only 71 crossed enough vehicle obstruction for over 10 dB of modeled roof loss. Camp rows can be much more sensitive than this stage-heavy average. The [terrain, canopy and vehicle model](SIMULATION.md) uses a hand-aligned event layout, estimated vegetation and parked rows. It cannot establish a specific tree, car or person’s attenuation at show time.

The smooth-ground term is a reference for diffraction. Real wet ground, vegetation, body orientation, metal stages and multipath are uncertain. There is no ray-by-ray bounce animation. The earlier packet model used half-duplex radios and a 6 dB capture test against each overlapping interferer. It lacked measured preamble lock, cumulative weak interference, off-channel devices, frequency-dependent fading, board latency, in-event hardware failures and an MQTT delivery path. Motion between minute-spaced radio snapshots is approximate. The colored fills interpolate receiver samples for display only.

## Playback and mobile checks

An instrumented 393 × 852 Chromium viewport at 2× pixel density played 12.02 simulated seconds in 12.09 wall seconds at 1× during [DM a friend](https://cuuush.github.io/sim/?scenario=stages&preset=MediumFast). In the sampled segment, all 28 transmissions that began appeared in a frame with signal data. We compared the visible transmissions at each painted frame with the send and end times in the event log. Running other heavy tests concurrently, one short transmission fell between painted frames. The event remained available by stepping through the timeline. This checks a desktop browser in a mobile layout. A physical phone can render more slowly.

## What to measure before committing to settings

1. Use two backpack radios at roughly 1.22 m and a camp client at its actual canopy or mast height. Log both directions at open camp lanes, across roof rows, through Sherwood Forest and at the edges of crowded stages. Repeat with wearers facing toward and away from one another. Record misses as well as RSSI and SNR using the [field sheet](out/radio-field-log.csv).
2. Measure public texts, known-peer DMs with return ACKs and one encrypted group broadcast separately. Count distinct relay radios, source retries and actual receipt at all four members. Check the installed firmware, app, role and channel settings first. This directly tests the largest source of load in these runs.
3. Compare coordinated modem and hop settings with the same placements and traffic. Test a proposed camp beacon on and off. Record delivery by a useful deadline, queue waits and weak return paths. Check the findings on other locations and times before recommending a change.

## Reproduce

From the repository root with Node 24, run

```sh
node scripts/mixed_study.mjs > out/mixed-study.csv
node scripts/live_rf_check.mjs > out/live-rf-check.csv
node --test --test-isolation=none simtests/*.test.mjs
```

[Mixed study](scripts/mixed_study.mjs) checks that each of eight workloads keeps requests identical across four configurations. It reconciles DM, acknowledgment, queue and area totals. [RF check](scripts/live_rf_check.mjs) uses pair seed 12345 and layout seed 42. The [timing study](BROADCAST.md) adds 1,150 single sends. For browser verification see [the UI checks](scripts/check_ui.py). See [the earlier five-layout trial](FESTIVAL.md#private-chat-under-contention) for a broader controlled comparison with a different traffic model.
