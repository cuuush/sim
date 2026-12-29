# How much does a camp beacon help?

[Open the simulator](https://cuuush.github.io/sim/) and choose **Crowd & radios → Camp coverage → Beacon 3 · Higher Love** on the starting layout. The first table tests each direction on the direct radio path. **Replay a quiet broadcast** follows the whole mesh. The outage table measures what happens to other people’s traffic when the selected radio goes offline.

## Settings to take into the field

Use the [EF Mesh community settings](https://efmesh.com/docs/recommended-settings.html) for interoperability. They specify US, MediumFast, three hops, slot 0, Client and rebroadcast ALL. Keep the primary channel name blank. Get the current channel configuration from the community. The [camp guide](https://efmesh.com/docs/camp-nodes.html) asks people to coordinate special roles with the organizers. A high Client can already forward traffic.

The guide points to PeakMesh with the RAK High Power option. For a self-build, check the actual module and antenna. The US915 [WisMesh kit](https://store.rakwireless.com/products/meshtastic-1w-lora-booster-kit-rak3401) includes RAK3401 and RAK13302. RAK lists a hardware maximum of 30 dBm and a current US-certified maximum near **24.5 dBm** for FCC ID 2AF6B-13302. [PeakMesh Ultimate](https://www.etsy.com/listing/1776412240/peakmesh-ultimate-solar-meshtastic-radio) similarly lists about 290 mW for the US high-power variant. Other versions can differ.

The simulator uses 24.5 dBm, about 282 mW, as a planning ceiling at the antenna connector. The amplified output can differ from the firmware power request. The [generic US firmware region](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L123) alone cannot establish compliance. Confirm support for the actual preset, bandwidth, frequency, output, antenna and installation with the manufacturer. The 1 W row is a hypothetical sensitivity test. No simulation setting configures a real radio.

We assume 3 m (about 10 ft) above local ground and +2 dBi net antenna gain including cable loss. The [kit overview](https://docs.rakwireless.com/product-categories/meshtastic/wismesh-starter-kit-rak3401/overview/) lists a 2 dBi antenna. PeakMesh offers a different 5 dBi option. Neither rating measures the installed gain in a given direction. Use only an authorized, safely mounted camp location and check the actual feed line. Keep the antenna connected before powering up.

Use **Crowd & radios → Camp beacons** to change the number of camp clients. Select a beacon in **Camp coverage** to adjust its height above local ground. The 2.4 m canopy, 3 m support and 5 m pole presets represent possible mounting points. Actual mounting heights at Electric Forest are unknown. The [growth study](GROWTH.md) compares all three under load.

## Why one pole looks so strong

This historical sensitivity table predates the 2026 structures and receiver revisions. The following direct link counts use 500 radios in the seven-stage night layout, seed 42, five camp clients and the modeled MediumFast threshold of −126.5 dBm. The Higher Love ground cell is about 214.4 m elevation. The pole puts its antenna above the modeled people and most vehicles. Where terrain, trees or crowds intervene, the benefit varies.

| Single change at Higher Love | Cards hearing pole | Cards heard by pole | Both ways |
|---|---:|---:|---:|
| 3 m pole, 24.5 dBm, +2 dBi | 263 | 180 | 180 |
| Lower to 1.22 m | 117 | 70 | 70 |
| Lower to 2.4 m | 218 | 143 | 143 |
| Raise to 5 m | 355 | 264 | 264 |
| Halve positive ground-reflection loss on blocked paths | 362 | 272 | 272 |
| Reduce pole power to 20 dBm | 180 | 180 | 180 |
| Reduce pole net gain to −2 dBi | 191 | 120 | 120 |
| Hypothetical 30 dBm | 368 | 180 | 180 |

Higher transmit power helps the outbound direction. Height and antenna gain affect both. These direct counts use the same seeded shadowing with no overlapping packets. **The first quiet broadcast reached 499 of 500 through the mesh.** Relays deliver beyond the pole’s own footprint. Of the 465 cards above threshold to at least one camp, 17 could reach only Higher Love. This makes the reach of one pole a poor estimate of the loss if it goes offline.

The ground row is a sensitivity check. A smooth-ground reflection may be much weaker among tents, vehicles and people. Adjusting that term alone changes predicted direct uplinks by 92 cards here. The number of cards that can actually reach a particular site needs field measurements.

## Why a beacon can stay silent

The simulated camp radios use **Client** with rebroadcast **ALL**. An eligible radio waits before transmitting. A weaker decoded signal generally gives it a shorter random wait. If another copy arrives while the radio waits, [the EF27 flooding code](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/FloodingRouter.cpp#L129-L167) can cancel that queued transmission. [Repeat scaling](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/RepeatScalingModule.cpp#L18-L83) tolerates an extra duplicate for readable chat on a quiet, sparse mesh. In the interactive model each radio builds a sample of readable senders. The estimated direct count starts at zero until the first hourly update. Real devices may already have history.

On the current ten-client Peak night map, the first [quiet public send from Terawatt](https://cuuush.github.io/sim/?source=451&inspect=149&quiet=1&preset=MediumFast) reached Node 149 through Beacon 1 at Good Life. That beacon forwarded at 0.75 s on Hop 1. [In reverse](https://cuuush.github.io/sim/?source=149&inspect=451&quiet=1&preset=MediumFast), Node 149 reached Node 451 through Node 492 and Beacon 7 at Higher Love. Beacon 7 transmitted at 1.34 s on Hop 2. A second camp radio, Beacon 3, forwarded later at 2.35 s.

With unrelated traffic off, each direction succeeded on all eight sends. These counts describe one layout and one set of relay timers. They cannot establish a permanent coverage hole. In **Reach by area** or **Delivery**, open **Camp beacons** to check the actual decision for each radio on a particular send.

## Router Late at camp

**Keep camp nodes on Client unless the organizers coordinate a change.** The [EF Mesh camp guide](https://efmesh.com/docs/camp-nodes.html) says to leave even a high, continuously powered radio on Client. In a [May 2026 planning discussion](https://www.reddit.com/r/ElectricForest/comments/1tebul7/), the proposed exception was to check coverage on site and potentially ask a few operators to switch. The [EF27 event build](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/AdminModule.cpp#L977-L983) maps both router roles back to Client on device configuration writes. This does not establish what roles previously configured radios actually used.

On stock 2.8.4 alpha, [Router gets an early randomized opportunity](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/mesh/RadioInterface.cpp#L903-L948). Router Late starts with the same signal-based timer as Client. If another relay's [readable duplicate](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/mesh/FloodingRouter.cpp#L128-L170) arrives first, Router Late can [move its pending packet behind ordinary traffic](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/mesh/RadioLibInterface.cpp#L801-L822). The delay from that duplicate is (16 + 2^CW) slots, where the contention window exponent CW depends on the signal of the queued copy. Further duplicates do not restart that delay. The packet still needs a hop, queue space and a free channel. Unreadable packets take the separate encrypted relay path.

### Paired public broadcasts on stock firmware

The [offline study](scripts/camp_roles.mjs) varies only the five camp radios' forwarding policy. The same 500 handhelds and five camps use MediumFast, three hops and the [stock community settings from the load study](OCCUPANCY.md#what-generates-the-load-at-500-handhelds). Each of ten Afternoon layouts runs four independent public messages, one each from Ranch, Sherwood Court, Tripolee and Camp AC. Each test starts fresh with the same traffic requests in both runs. It injects one message at 2:10 and follows it through completion. Airtime and relay rates cover the first four minutes after a one-minute warm-up.

| Mean across 40 sends per policy | Client | Router Late |
|---|---:|---:|
| Other handhelds reached out of 499 | 323.3 | 343.3 |
| Detectable airtime, median handheld | 53.13% | 53.75% |
| Radio meter, median handheld | 40.10% | 40.52% |
| Relay transmissions per minute, five beacons combined | 5.44 | 7.71 |
| Sends with any camp relay | 7 of 40 | 15 of 40 |

Mean reach rose from 64.8% to 68.8%, but Router Late helped in 19 pairs, hurt in 20 and tied in one. The median difference was one fewer handheld reached. Half the layouts improved on average. A few large gains mattered more to the mean than the typical result. The extra 42% in camp relay transmissions also changed contention before each test message. These trials cannot predict which specific camp pole should change roles.

The [queue experiment](scripts/late_relay.mjs) assumes no favorites or zero-cost hops and leaves all other firmware settings unchanged. It applies only to offline stock tests. The web simulator keeps all camp radios on Client. [Per-send results](out/camp-roles.csv) can be reproduced with `node scripts/camp_roles.mjs 42 43 44 45 46 47 48 49 50 51 > out/camp-roles.csv`.

### What if beacons ignored duplicates?

In an earlier fixed-window sensitivity test using the previous receiver model, the five camp clients kept their queued relays when a duplicate would normally cancel them. Only the `cancelReadable` decision for camp clients changed. This was a hypothetical simulation change. The live site uses the firmware-style rule above.

| Eight public sends from Camp AC | Default | Keep queued camp relays |
|---|---:|---:|
| Node 145 received, quiet | 5/8 | 8/8 |
| Camp transmissions for those eight messages, quiet | 3 | 40 |
| Node 145 received by cutoff, mixed traffic | 1/8 | 2/8 |
| Fleet queue drops in the mixed-traffic run | 4 | 50 |

The mixed-traffic run used the same Peak night crowd, Medium Fast and three relay hops. Six of the eight tests still had activity pending at cutoff with cancellation disabled. Queue drops include other packets across the fleet. The extra camp transmissions improved this quiet link, but the busy run shows why a placement decision also needs a load test.

## Removing the radio under load

The [paired study](out/beacons.csv) fixes the five poles at seed 42. Ten seeds, 42 through 51, vary handheld placement, shadowing and traffic. Each seed has four camp configurations and two demand levels. We keep 50,000 attendees stationary, with a minute of warm-up, four scored minutes and a minute to drain queues. The surge adds 125 simultaneous broadcast requests at two minutes. The separate [stage-change experiment](TRAFFIC.md) includes movement.

| Camp clients | Normal reach | Surge reach | Normal busy | Surge busy |
|---|---:|---:|---:|---:|
| All five | 91.6% | 60.7% | 27.1% | 40.3% |
| Four without Higher Love | 89.5% | 58.8% | 26.6% | 39.6% |
| Higher Love alone | 89.0% | 57.6% | 26.4% | 39.1% |
| None | 89.1% | 55.6% | 25.5% | 38.1% |

Reach averages the share of other handhelds decoding each background or surge broadcast, then weights the ten runs equally. Busy averages the median handheld’s occupied fraction. The outage leaves radio IDs and the offered text schedule intact. Suppression, interference, delays and automatic position requests can change. No test probes are injected. The outage columns in the CSV share the original direct coverage counts for reference.

During the surge, adding Higher Love to the other four helped in eight of ten layouts. The paired difference ranged from −1.0 to +5.0 percentage points. At normal rates it helped in seven layouts, with differences from −6.3 to +9.8 points. Extra relays can collide with useful traffic. This small synthetic study does not establish an optimal number of poles. Test isolated campers, terrain shadows and acknowledgments in addition to aggregate reach.

## Can the battery last four days?

The [RAK13302 VD datasheet](https://docs.rakwireless.com/product-categories/wisblock/rak13302/datasheet-vd/) distinguishes battery-powered 001 from external 5 V 002. The 001 needs its battery to support the amplifier, including when charging from solar. Follow the instructions for the exact board revision. Power supply capability during transmit and total stored energy are separate constraints.

| Radio output | Measured peak at 5 V |
|---|---:|
| 21 dBm | 410 mA |
| 24 dBm | 560 mA |
| 27 dBm | 740 mA |
| 30 dBm | 1,000 mA |

The manufacturer gives 12 mA average receive current at 5 V and 125 kHz. Whole-unit draw on MediumFast at 250 kHz is unverified. We assume 18 mA for listening including the controller. The model conservatively charges the next higher table point’s peak throughout each transmission. At 24.5 dBm that is the 27 dBm point, 740 mA, plus 6 mA overhead. This is a stress estimate. It does not measure mean current at 24.5 dBm.

The [energy calculation](web/beacons.mjs) uses D, the fraction of time this individual radio transmits, including relays. Channel occupancy includes other transmitters and would greatly overstate consumption. With default settings the estimated average power in watts is `5 × (0.018 + 0.728 × D)`. A nominal 10 Ah pack at 3.7 V, modeled on the Ultimate, supplies 29.6 Wh after an assumed 20% allowance for conversion loss and reserve. The estimate gives no solar credit.

- In the opening run Higher Love transmitted for 5.25 seconds in four minutes. Extending that rate for 96 hours would require **16.3 Wh**.
- With all five active, repeating the surge runs for 96 hours would require **13.6–18.2 Wh** at Higher Love. Other layouts or loads can exceed that range.
- At a sustained 10% own radio duty, the same model requires **43.6 Wh**. This exceeds the assumed usable pack.

A weekend appears feasible for this example. Measure whole-device energy and minimum voltage on the actual antenna-equipped unit under representative relay traffic, including low battery and overnight operation. Verify that it stays up during bursts. A four-minute run cannot predict weather, battery health, charging, voltage sag or unusually long busy periods.

## The most useful measurements

1. Record module revision, firmware, channel configuration, antenna, cable, measured height and supply. Measure conducted power with suitable calibrated RF equipment if available. Use the verified value in Advanced.
2. Test both directions at fixed points. Compare a backpack at 1.22 m with a raised card, then test the same endpoint with two safe mast heights. Include peak crowds, the forest, and paths along and across parked rows. Keep power constant and record both orientations.
3. Log offered messages, packet IDs, times, actual airtime, receiver RSSI and SNR, hop counts, missing packets and returned ACKs. Sample quiet and busy minutes separately. Coordinate load testing away from the public channel.
4. Use some routes for calibration and others for validation. The 5.5 dB body penalty, orientation factor, 24 dB crowd cap, synthetic roof heights, smooth-ground reflection and 6 dB overlap rule all need field checks. A [915 MHz worn tracker study](https://doi.org/10.1109/ACCESS.2023.3239896) measured about 3 dB average shadowing for a chest mount. A [Tomorrowland study](https://pmc.ncbi.nlm.nih.gov/articles/PMC7249162/) found about 19 dB peak mean change across fixed 868 MHz links. Neither measured the Electric Forest crowd or these backpacks.

## Choosing camp sites with Optimize placement

**Two-way reach** counts handhelds that can hear at least one beacon and be heard by that same beacon at the displayed moment. Both signals must meet receiver sensitivity. The calculation includes each pair’s simulated shadow loss. A second qualifying beacon gives that handheld backup coverage. **Largest beacon group** counts the largest group connected by direct beacon-to-beacon links, including chains through other beacons. These measures precede interference, relay decisions and hop limits.

The [placement search](web/optimization.mjs) keeps the radio identities and heights. It samples two points in each mapped camp rectangle, avoiding parked vehicles. It traces paths through the current terrain, trees, cars and crowd. To limit work on phones, large fleets or many distinct mast heights can use a sample of handhelds for screening. The search estimates reach across possible shadow losses and swaps one site at a time. A second pass gives backup links some weight. Finalists are checked against **all handhelds**. This limited search can miss better layouts. Confirm access, safe mounting and actual signals on site.

The simulator replays the same sender, audience, motion and traffic settings for each promising layout. A selected beacon moves with its radio. The search rejects a smaller linked group, fewer total deliveries or fewer DM confirmations. It can try a single move if a broader rearrangement fails. Individual recipients may still lose service.

**Airtime per send** sums the transmission durations of the test message, relays, retries and replies, then averages over sends. Overlapping transmissions each count. More reach can cost airtime and increase collisions. Test the proposal under load and check local channel use, queues and drops before choosing sites.

## Who can reach this radio?

Select a radio, then use the two arrows in broadcast or group mode. The [incoming DM test](web/inbound.mjs) freezes the crowd at the current snapshot. Each other handheld, or each friend in the group, sends one simulated DM to that radio in a separate experiment. The model assumes both devices have the required keys. Each experiment starts with fresh routing state and uses the selected routing policy, modem, hop limit, antenna heights and transmit powers.

**Direct** means the receiver decoded the sender’s own transmission first. **Relayed** means a forwarded copy arrived first. **Confirmed** means an acknowledgment also made it back. A high beacon can reach a handheld that cannot reach it in return. The test simulates both paths, including backoff, competing relays, collisions and retries.

Unrelated traffic stays quiet. One result per sender gives a snapshot of possible delivery. To check reliability, repeat important routes with background traffic and different crowds. Use Network load to test many simultaneous senders.
