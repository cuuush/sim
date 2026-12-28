# Can a broadcast get out of Sherwood Court?

**Yes, in all of the front-of-stage examples we tried.** We could not reproduce a total blackout. A broadcast can still miss hundreds of radios. EF27 has no 40% cutoff for chat. If the only radio linking two groups misses a packet, everyone beyond it can miss the message too.

[Open the afternoon sender](https://cuuush.github.io/sim/?scene=day&source=71) · [Peak night](https://cuuush.github.io/sim/?source=234) · [Firmware and utilization checks](SHERWOOD-FIRMWARE.md) · [All 206 paired sends](out/sherwood.csv)

**Updated defaults.** The [current squad study](SQUADS.md) uses 100% participation and varied group sizes. At the standard request time Node 71 now reaches 235 of 499 other handhelds. The 250-handheld run reaches 145 of 249. The historical comparisons below used 65% active participation and groups of five. To reproduce them on this map, set **Handhelds active in squads** to 65 and turn off **Vary squad sizes** under **Advanced settings**.

## Try the same sender

1. Open the afternoon example. **Node 71** is the closest Sherwood handheld to the modeled stage-front marker, about 21 m away. At peak night, the closest is **Node 234**, about 15 m away. The exact radio in the original report is unknown.
2. Use **Everyone** and **Transmit**. Compare who heard the first copy with who ultimately received the message. Tap a missed radio to inspect the best copy it could hear.
3. In **Crowd & radios**, tap **250** under **Handhelds**. The map updates even if you previously dismissed the signal. The same afternoon sender becomes **Node 45**. Tap **500** to return. A change starts a new run. Keeping a wearer in place does not freeze the radio model, squad memberships or other traffic assignments as the fleet is resized.

In the earlier study at the standard afternoon send time, **380 of 499** other handhelds received the message. Only 47 first heard the sender directly. 339 recipients were outside the Sherwood Court audience. The other 119 missed it. In this trace, 75 had a collision, five were locked onto another signal, and 39 never got a sufficiently strong copy from any radio that actually transmitted. In the quiet comparison **all 499** received it. A weak best copy can therefore be an indirect consequence of congestion. A closer relay might never have sent.

## How much does timing matter?

Each row uses the same sender at twelve different instants in one stationary layout. The limit was three hops on Medium Turbo, with 50,000 people and ten 3 m camp clients. The denominator excludes those clients and the sender. The stage meter is sampled just before each send. Means summarize these particular instants, which share traffic history and overlapping measurement windows.

| Map and crowd | Handhelds | Delivered at 130 s | Delivery range | Mean reach | Mean stage meter |
| --- | ---: | ---: | ---: | ---: | ---: |
| Updated map · afternoon | 500 | 380/499 | 238–487 | 69.8% | 37.56% |
| Updated map · afternoon | 250 | 165/249 | 106–245 | 74.0% | 31.09% |
| Updated map · peak night | 500 | 333/499 | 216–499 | 70.0% | 35.31% |
| Updated map · peak night | 250 | 176/249 | 102–249 | 70.9% | 32.10% |
| Original afternoon | 500 | 455/499 | 161–455 | 58.3% | 38.26% |
| Original afternoon | 250 | 241/249 | 138–246 | 77.5% | 33.08% |
| Original peak night | 500 | 444/499 | 207–496 | 66.3% | 36.62% |
| Original peak night | 250 | 160/249 | 105–249 | 66.3% | 31.81% |

On the [original build](https://github.com/cuuush/sim/tree/57c7725) the afternoon sender reached 161 radios at a 37.8% stage reading and 291 at 41.4%. Those are readings at the **stage listener**. The sender saw 30.4% and 34.1% respectively. Even the sender's own meter is a recent history. It cannot tell us which specific relays will be listening a fraction of a second later.

EF27 widens the random wait for **originating** a packet when the sender's meter reaches 40%. Relays use the received signal-to-noise ratio and randomized delays. Routine updates have their own thresholds. A readable duplicate can cancel pending work. Hearing a duplicate of an unreadable private packet can prevent another enqueue while leaving the existing relay in the queue. The [source audit](SHERWOOD-FIRMWARE.md) traces those paths and compares other simulators.

## Which change is worth testing?

We repeated the twelve **updated map afternoon** sends with one setting changed at a time. Each cell gives mean delivery to the other handhelds and the mean Sherwood meter just before sending. Compare within a column.

| Setting | 500 handhelds · reach / meter | 250 handhelds · reach / meter |
| --- | ---: | ---: |
| Reference EF27 · Medium Turbo | 69.8% / 37.56% | 74.0% / 31.09% |
| Medium Fast | 56.3% / 45.29% | 75.4% / 38.06% |
| No precise private GPS | 59.4% / 36.31% | 92.8% / 15.12% |
| Experimental relay and GPS patches | 77.0% / 27.27% | 89.6% / 17.27% |

The experimental changes reached more handhelds at **8 of 12 times** in the larger fleet. The other four times were worse. At 250, removing precise private GPS helped at 11 times. At 500 it helped at only three. A lower meter by itself is a poor success criterion. These are paired timing checks for one layout and public broadcast, with no estimate of festival-wide benefit or DM reliability.

For a field trial, first compare actual GPS settings and queue data across participating radios. Then try the [experimental changes](EF27-TRIAL.md) on a small test network with one hard-to-reach receiver. They can remove that receiver's only useful relay. Keep all radios on a common preset. [EF Mesh guidance](https://efmesh.com/docs/recommended-settings.html) specifies Medium Fast and three hops. The simulator starts on Medium Turbo for comparison.

## What is filling the channel?

The five-layout study on the original build averaged **5.88 new texts per minute** at 500 handhelds. It also counted 1,767 relayed transmissions per minute across the entire site, including GPS and other traffic. At Sherwood, 34.74 percentage points of the 37.60% meter came from relays that lacked the key. How often that happens in the real crowd is the most important open question.

**Check queue depth as well as channel use.** Keeping offered texts fixed and disabling private GPS cut the mean count of pending copies within 150 m of Sherwood from 312 to 133. The meter fell to 32.90%. At 250 handhelds it fell from 32.68% to 12.45%. Those 250-radio experiments generate a fresh roster. The table above instead follows a specific wearer as radios are removed.

The [EF Mesh community site](https://efmesh.com/) reports 400+ nodes for the prior festival. It does not establish how many were active simultaneously at Sherwood. A historical reading around 20% from one observer cannot resolve this. The [observer analysis](OCCUPANCY.md) explains location and sampling biases. No utilization target was fitted.

### Three different checks

- **Counter arithmetic.** We fed 95,049 simulated readout and transmit credits through the pinned EF27 C++ airtime counter. Across 19,280 readings from 14 passive listeners, 16 cards and ten camps in two runs, the difference was under 0.000005 percentage points. The on-device estimate sums six ten-second buckets, including the current partial bucket. Incorrect payloads with a valid header can consume meter time.
- **Physical activity.** Over four minutes in the earlier afternoon test, the Sherwood meter averaged 37.79%. The union of detectable transmissions averaged 49.41%. At peak night these were 35.66% and 47.06%. Simultaneous signals can occupy the air even when the receiver cannot decode a header. The percentages answer different questions.
- **Consistency.** All 206 map broadcasts matched the delivered handheld count from an independent run of the live engine at the same instant. Both use the same RF and firmware model. The map replays a fresh, repeatable traffic history. It does not continue the queues from a previously viewed live session. Neither this agreement nor the counter test validates the radio input against field conditions.

## Assumptions to decide together

| Choice | Study assumption | What would change the decision |
| --- | --- | --- |
| Radios active at once | 500 handhelds and ten elevated CLIENT camp radios | Simultaneous unique transmitters and silent listeners by hour. Repeat the 250 and 500 tests at both stage and camp. |
| How radios are carried | 80% exterior clip or sleeve, 20% inside a backpack, no clothing pockets. Earlier studies used 40/40/20. | A sample of actual wearers. Use **Crowd & radios → Outside pack**. Clip height is 1.22 m with 5.5 dB reference body loss. Bag and pocket offsets, facing, crowd loss and their interaction are [estimates](SIMULATION.md#hardware-and-battery). |
| Precise position sharing | 65% in active private groups, all those users provisioned with precise GPS. Forest-chat enabled. | Verify provisioning and fix rate separately. The EF27 sample key alone cannot do this. Try **Advanced settings → Share precise GPS** at 0%, 50%, 100%. Keep the text rate fixed. |
| Radio hardware | Even card mix, handheld 20 dBm and −2 dBi net gain. Camp clients 24.5 dBm, 3 m high. | Measure two-way packet success on the actual hardware at worn height. [Power, gain and sensitivity](SHERWOOD-FIRMWARE.md) have different evidence. At 130 s raising every handheld to 22 dBm improved direct reach from 47 to 80 but reduced total delivery from 380 to 283. This is one illustrative send. |
| Firmware | EF27 event scaling on. Experimental patches off. | Verify exact build and channel order. Above 40 estimated peers event scaling stretches routine intervals more aggressively. The peer count is independent of the utilization percentage. |
| Traffic | 330 expected routine texts per hour at 500, with group, public and direct messages | Collect aggregate original sends, packet lengths, actual forwards, overheard duplicates, queue age and receiver failures together. Include an exit surge and a quiet period. |
| Venue and RF | Estimated [crowds, vendor rows, stages and vehicles](STRUCTURES.md), site terrain, canopy and seeded shadow fading | Compare simultaneous packet success at the rail, in the audience, backstage and at camp. Crowd absorption, temporary metal equipment, directional body loss, external interference and radio capture still require on-site data. The expanding outline visualizes link estimates. It does not simulate reflections. |

## Reproduce the checks

[Probe script](scripts/sherwood.mjs) · [Comparison runner](scripts/check_sherwood.py) · [Airtime experiments](out/sherwood-airtime.csv)

Use Node 24, Python 3 and a local checkout including the earlier revision. The full comparison extracts the original simulator into a temporary directory. The meter test also requires a C++17 compiler and the [pinned EF27 source](https://github.com/efmesh/firmware/tree/5741a58a2dc2ce1524216333269a92b35c20f146).

```sh
python3 scripts/check_sherwood.py --verify
python3 scripts/check_sherwood.py > /tmp/sherwood.csv
diff -u out/sherwood.csv /tmp/sherwood.csv
node scripts/check_ef_meter.mjs ../firmware --current --reference
```

The 128 original and updated map tests use seed 42. Each map has two scenes and two fleet sizes. Each scene has twelve independent replays from the closest wearer at 10, 30, …, 230 seconds after warm-up per fleet size. At 130 seconds we additionally test the next seven nearest wearers in the 500 roster and the one of those seven retained in the smaller roster. There are 72 additional afternoon sends in the modem, experimental and private GPS series and six single-time sensitivity checks for 22 dBm, the earlier carrying mix and all outside.

In the CSV, `at` is the request time and `first_tx_s` is the extra wait before the first transmission. `stage_meter`, `stage_detectable` and `sender_meter` are percentages. `stage_opaque_pct` is a subset of the meter attributed to relays that could not read the packet. `queued` is the sender's pending queue before the request. `direct` counts first receptions from the sender and `outside` counts recipients assigned to other areas. The two counts can overlap. The independent live check would report `pending` after ten minutes. No tested public send hit that guard. The map trials must finish for this audit to pass.
