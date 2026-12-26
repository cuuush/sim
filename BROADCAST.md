# How long does a message take at Electric Forest?

[Try a DM](https://cuuush.github.io/sim/?scenario=stages) · [Try a broadcast](https://cuuush.github.io/sim/?scenario=day) · [575 mixed-workload tests](out/broadcast-times.csv) · [575 control tests](out/broadcast-controlled.csv) · [Reproduction script](scripts/broadcast_times.mjs)

## Current model

[Reproduce the four starting scenarios](scripts/scenario_timing.mjs) · [Download all 16 runs](out/receivers/scenarios.csv)

A packet crosses a kilometer in 3.34 microseconds. Sending the complete frame and waiting for other radios dominate the delay. The table shows **seconds since the request**, including the sender's queue. Each row represents one simulated message with seed 42, 500 handhelds split evenly between the T1000-E and X1, five camp clients and three relay hops. Public and group messages have different payload sizes and forwarding behavior.

| Scenario | Traffic | Preset | Received | Wait | One frame | Last delivery | Last recorded TX end | Distinct forwarders |
|---|---|---|---:|---:|---:|---:|---:|---:|
| Public, afternoon | Quiet | MediumFast | 497/499 | 0.03 s | 191 ms | 2.27 s | 5.17 s | 54 |
| Public, afternoon | Routine | MediumFast | 217/499 | 4.45 s | 191 ms | 14.88 s | 14.88 s | 22 |
| Public, afternoon | Routine | MediumTurbo | 387/499 | 0.19 s | 95 ms | 4.20 s | 4.39 s | 21 |
| Group, main gate | Quiet | MediumFast | 4/4 | 0.03 s | 222 ms | 1.48 s | 54.26 s | 500 |
| Group, main gate | Routine | MediumFast | 4/4 | 0.12 s | 222 ms | 388.65 s | 6,348.39 s | 350 |
| Group, main gate | Routine | MediumTurbo | 4/4 | 0.44 s | 111 ms | 4.95 s | 1,772.08 s | 386 |
| DM, stages | Quiet | MediumFast | 1/1 | 0.03 s | 201 ms | 1.16 s | 67.71 s | 293 |
| DM, stages | Routine | MediumFast | 1/1 | 0.39 s | 201 ms | 6.12 s | 498.29 s | 360 |
| DM, stages | Routine | MediumTurbo | 1/1 | 0.13 s | 101 ms | 7.44 s | 21.66 s | 137 |

In this run the MediumFast DM reached the friend in 6.12 s without an ACK reaching the sender. On MediumTurbo it arrived in 7.44 s and confirmation reached the sender at 19.93 s. A shorter packet does not guarantee faster delivery.

### Why did the group clock show thousands of seconds?

In the [gate scenario](https://cuuush.github.io/sim/?scenario=gate), four friends decoded the routine MediumFast send at 0.34, 3.23, 388.65 and 388.65 seconds after the request. The longest individual wait on the path to the last friends was **226.31 s**. That relay joined behind 11 packets. It took 210.89 s to reach the front for the first time. During the full wait, 13 packets moved ahead, reception restarted the transmit timer 50 times and two channel checks found it busy. These counters can overlap. They are not separate durations to add together.

The original timeline ended at the final transmission, **6,348.39 s**. Of 923 transmissions, 640 started after the last friend received the message and 628 of those reached no new radios. The group timeline now ends at the last first reception among friends. If nobody received it, the timeline shows the opening exchange. Review still scores the entire run. In **Delivery → Transmission order**, select a later copy to inspect the remaining transmissions. Auto shortens playback, keeping every timestamp on the simulation clock. Choose 1× for actual simulated seconds.

**These extreme tails are unvalidated model outputs under sustained contention.** Do not use them as typical delivery times. The [EF27 draft](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L30-L99) remembers 32 distinct unreadable packets at each relay. A duplicate leaves an existing queued copy intact. After eviction, a late copy with hops left can create another forwarding opportunity. In this run 350 distinct forwarders generated 920 outbound relay transmissions in addition to three origin attempts. The [priority queue](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/MeshPacketQueue.cpp#L17-L136) has no general age limit. An encrypted copy can wait behind higher-priority packets. The biggest uncertainties here are sustained private location traffic, carrier sensing and how often an actual receive interrupt resets the timer. Under the same seed with private position sharing disabled, the final friend received the text at 4.74 s. Use this comparison to gauge sensitivity to traffic assumptions. See the [matched cancellation experiments](OCCUPANCY.md) before making a deployment decision.

The same group packet can reach every friend before most relays start transmitting. “Last delivery” counts the first successful reception at each intended radio. “Last recorded TX end” includes additional relays, retries and replies. Group broadcasts never give the sender a receipt from each member. See [receiver assumptions](SIMULATION.md#reading-a-route) for the remaining uncertainty.

## Earlier timing study

These aggregate measurements used the earlier receiver model. They provide historical comparisons.

**In a quiet mesh, a public MediumFast text reached 95% of this festival in about 1.7 seconds when it succeeded. With mixed traffic, only 2 of 92 tests got that far.** Under load the useful question is how many friends got the message by the time it mattered. The first nearby radio can receive it while someone across the grounds waits or misses it entirely.

## A public message under mixed load

The test starts when the message enters the sender’s radio. Each send targets 499 other handhelds. Reaching 95% requires at least 475 decodes. One camp relay forwarding a copy can help many receivers but adds nothing to this count.

| Preset | One 60-byte frame | Median first decode | Median last new decode | Intended copies received | Reached 95% | Reached all 499 |
|---|---:|---:|---:|---:|---:|---:|
| MediumFast | 201.216 ms | 1.05 s | 11.58 s | 41.3% | 2/92 | 1/92 |
| MediumTurbo | 100.608 ms | 0.28 s | 5.95 s | 46.4% | 6/92 | 3/92 |
| LongFast | 681.984 ms | 8.74 s | 70.12 s | 29.3% | 0/92 | 0/92 |
| LongTurbo | 476.160 ms | 2.94 s | 38.37 s | 33.2% | 0/92 | 0/92 |

The first handheld at least 1 km away heard the message in 61/92 MediumFast runs and 60/92 MediumTurbo runs. The median time among those successes was 4.19 s and 1.46 s respectively. The only complete MediumFast broadcast took 14.00 s to reach everyone. There are too few complete deliveries to estimate a typical time to everyone.

Each decode median excludes runs without that event. The last new decode can leave hundreds of handhelds unreached. Delivery percentages include every run, even when the sender never gets on air. Each column is summarized independently.

## How many people retransmit?

Three relay hops limit how far a single chain can extend. Several radios can forward the same packet simultaneously. The counts below include camp relays and exclude the original sender. Each forwarder counts once, even if it transmits multiple copies.

| MediumFast test | Sends | Median distinct forwarders | Median first decode | Median last new decode | Median end of last recorded transmission |
|---|---:|---:|---:|---:|---:|
| Public, isolated | 23 | 21 | 0.23 s | 2.44 s | 3.69 s |
| Public, mixed traffic | 92 | 9 | 1.05 s | 11.58 s | 15.44 s |
| Private group of five, isolated | 23 | 500 | 0.69 s | 1.18 s | 34.13 s |
| Private group of five, mixed traffic | 92 | 235 | 13.65 s | 43.25 s | 169.50 s |

For private chat only the four other members count toward delivery. All four received the message in 43/92 mixed tests. In 82/92 tests some packet activity was still pending at the observation limit, even in some cases where everyone in the group had received it. The tail duration is censored. A radio can keep forwarding after the group has the text.

The striking private counts depend on [EF27’s handling of packets a radio cannot read](LIVE-AUDIT.md#what-changes-the-result). Radios outside the group may forward encrypted copies. A different firmware, relay eligibility policy or channel membership could change the result substantially. Group senders never get the simulator’s per-member delivery score.

## How sensitive is this to background traffic?

Both experiments send the same 60-byte public test text. The mixed background uses public, group and direct messages of varying lengths and allows phone-requested broadcast retries. The control uses fixed sizes, public broadcasts and DMs, with one origin attempt per broadcast.

| Preset | Isolated, reached 95% | Isolated median time to 95% | Control, reached 95% | Control median time to 95% | Mixed, reached 95% |
|---|---:|---:|---:|---:|---:|
| MediumFast | 20/23 | 1.68 s | 28/92 | 1.87 s | 2/92 |
| MediumTurbo | 17/23 | 1.02 s | 37/92 | 1.18 s | 6/92 |
| LongFast | 21/23 | 4.36 s | 2/92 | 99.00 s | 0/92 |
| LongTurbo | 22/23 | 3.32 s | 17/92 | 25.35 s | 0/92 |

Timing medians use successful runs only. This comparison changes several workload assumptions together. It cannot isolate the effect of changing just one of them. Even with the same control settings, MediumFast reached 95% in 21/23 tests at 130 seconds and only 2/23 at 190 seconds.

Use MediumFast with three hops as a baseline. Compare MediumTurbo at two and three hops with identical demand. Its shorter airtime costs link margin, which matters when sending from distant camp areas. [Check group delivery, queues and field tests](LIVE-AUDIT.md) before making a fleet-wide change. All participants need compatible radio settings.

## What moves on screen

A radio wave travels 1 km in about 3.34 microseconds. The visual sweep stretches that travel across packet airtime. At 1× the start, packet duration, delays and completed decodes use the simulation clock. Scrubbing uses those same timestamps. Manual sends offer Auto to shorten long waits. The timeline cues the first transmission at half speed and retains the time since the original request. Other scenarios pause for Review after the opening action. Use the slider to inspect late events or open ••• to step through individual transmissions. Steps groups actual senders by hop for illustration. The model excludes phone processing, Bluetooth and display latency.

Each transmission uses its own radio position, output, receiver margins and movement snapshot. The outline follows directions with usable samples. The background brightens with signal margin. A radio can see a strong signal and lose the packet to interference or its own transmission. The color shows the transmitting hop. Each ACK restarts at Direct. In Network load the color identifies message type across all hops.

The selected source can use the detailed 210 × 210 median field. A worker looks ahead 2.25 seconds and prioritizes an 11 × 11 patch around each additional transmitter before completing a 30 × 30 field. These virtual backpack receivers use the same terrain, trees, crowd, vehicle and [structure model](STRUCTURES.md). After a jump or during a burst, actual receiver samples can appear before the wider field. Unsampled areas may stay blank. Display interpolation never decides delivery. Each receiving radio is evaluated separately. See [radio assumptions](SIMULATION.md) and [tree coverage](TREES.md).

## Reproduce and interpret

From the repository root with Node 24, run

```sh
node scripts/broadcast_times.mjs > out/broadcast-times.csv
node scripts/broadcast_times.mjs --controlled > out/broadcast-controlled.csv
```

The script selects the first handheld in each of 23 named areas on one seed-42 night map. There are 50,000 people, 500 handhelds at 1.22 m and five camp clients at 3 m. All radios share one preset and a limit of three relay hops.

Each loaded combination has 23 locations × four request times (10, 70, 130 and 190 seconds). Each starts afresh with the same underlying demand, a minute of warm-up, four minutes of traffic and one further minute for queues to drain. Each isolated case runs once per sender at 130 seconds. The optional `--series` flag runs a separate eight-message experiment with shared channel history.

The CSV leaves unobserved arrival times blank. Use `95pct_targets_ms` for coverage. The similarly named `95pct_delivered_ms` only measures the people who heard the packet. The cutoff flag indicates pending activity at five minutes. Under mixed load that affected one MediumFast public send, 31 LongFast public sends, 22 LongTurbo public sends and 82 MediumFast private sends. The same placements and traffic phases recur across runs. Areas are weighted equally regardless of attendance. This is a sensitivity test on a single layout, with unmeasured RF losses and behavior assumptions.
