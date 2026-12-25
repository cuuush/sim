# Which radio settings survive changes in receiver timing?

**Take MediumTurbo at both two and three hops into a side-by-side test with MediumFast.** In the five moving layouts, changing how a queued radio reacts to a clean reception changed service substantially. A quieter channel did not guarantee more people got their message. For example, with three hops on MediumTurbo, mean busy time fell from 84.9% to 53.7% while delivery to all four friends fell from 101 to 69 of 625 group texts.

MediumTurbo delivered more private copies than MediumFast in all 80 matched comparisons at the same hop limit. These comparisons reuse the five layouts across two arrival patterns, two hop limits and four receiver assumptions.

These are [paired simulation results](out/festival-receiver.csv). We have no on-site measurements of the cards’ receive interrupts, interference or capture performance. The percentages describe the experiment and give no confidence bounds on real reception.

## How much does timing matter?

Each of five night layouts includes 50,000 people, 500 backpack radios at 1.22 m and 20 dBm, and five 3 m camp clients at 24.5 dBm. The crowd moves between stages. At 2:00, 125 people each send one 60-byte encrypted channel message to a group of five including the sender. One test spreads requests over the following minute. The other puts all requests at exactly 2:00. Every run warms up for a minute, observes four minutes of traffic and allows up to a minute for outstanding requests to finish. Ordinary messages and position updates continue during the test.

**The reference uses one original broadcast attempt per text.** Relays still forward and DMs still request acknowledgments. See the [phone-client comparison](#phone-client-retries) for the more common retry policy.

The ordinary timer waits for its scheduled channel check. If a radio is receiving then, it defers until the detected frame ends and draws a fresh delay. In the timing test a clean receive that finishes **during the wait** also replaces the timer. This can move the next transmission earlier or later. On the simulator, open **Traffic results → How much does radio timing matter?** to compare both using the same placement and demand.

Each arrow runs from the ordinary timer to the redraw experiment.

| Requests over 60 s | Ordinary | Redraw | Full groups | P95 wait | Busy |
| --- | ---: | ---: | ---: | ---: | ---: |
| MediumFast · 3 hops | 28.96% | 32.08% | 31 → 33 | 34.4 → 13.8 s | 91.8 → 70.3% |
| MediumFast · 2 hops | 33.80% | 35.40% | 50 → 45 | 42.0 → 14.7 s | 88.3 → 68.9% |
| MediumTurbo · 3 hops | 44.28% | 39.56% | 101 → 69 | 16.2 → 3.3 s | 84.9 → 53.7% |
| MediumTurbo · 2 hops | 47.72% | 44.20% | 94 → 93 | 13.4 → 2.5 s | 76.4 → 51.7% |

Each delivery percentage has 2,500 intended copies in the denominator. Full groups count messages received by all four other members. Wait is the median of the five within-layout 95th percentiles from request to first transmission. Busy is the mean of the five layout medians of individual handhelds’ detectable airtime over four minutes. Only requests that start contribute to wait. Unsent requests still count as misses.

| Simultaneous requests | Ordinary | Redraw | Full groups | P95 wait |
| --- | ---: | ---: | ---: | ---: |
| MediumFast · 3 hops | 32.60% | 31.56% | 32 → 30 | 38.5 → 22.4 s |
| MediumFast · 2 hops | 36.80% | 35.72% | 42 → 39 | 27.9 → 11.3 s |
| MediumTurbo · 3 hops | 50.84% | 40.80% | 96 → 71 | 11.9 → 4.1 s |
| MediumTurbo · 2 hops | 53.72% | 48.16% | 105 → 90 | 11.0 → 6.1 s |

For messages spread over a minute, two hops on MediumTurbo delivered the most copies with either timer. The choice for reaching every friend changed. Three hops on MediumTurbo led with the ordinary timer. Two hops led after redraw.

The three-hop result shows why a fall in congestion can be misleading. In the spread test, MediumTurbo relay starts across five runs fell from 51,217 to 28,433. More time waiting to relay leaves space for new senders but also removes chances to reach a group member. MediumFast showed a different tradeoff, with fewer relays and a small gain in delivery. Rank both settings on actual copies received and the fraction of groups that all heard the message.

### Why the firmware can change a timer

At [EF27 revision 5741a58](https://github.com/efmesh/firmware/tree/5741a58a2dc2ce1524216333269a92b35c20f146) the driver uses [one notification slot](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/concurrency/NotifiedWorkerThread.cpp#L27-L93) for a transmit deadline and a receive interrupt. The [RX handler](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.cpp#L612-L645) calls `setTransmitDelay()` because an incoming notification can overwrite the timer. The [readout task](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.cpp#L1427-L1476) can also receive damaged frames or multiple frames before a handler runs.

The experiment assumes one interrupt per successful physical decode. That includes duplicates and encrypted frames a radio cannot read. It redraws only an existing queued wait, before higher-level packet filtering. It excludes a radio already transmitting, scanning or waiting for a detected transmission to finish. A card can coalesce notifications, react to failed frames or redraw repeatedly on busy scans. We need traces to quantify those cases. The simulated busy metric counts the union of locally detectable intervals. EF27 [accounts for reported TX and RX events](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/airtime.cpp#L35-L55), which can give a different result.

## Who transmits through an occupied channel?

With three hops and one minute of private requests, a common cause of overlapping transmissions is that one sender cannot detect the other. Radios at a stage can still hear both. The table counts pairs of overlapping transmissions, including all traffic in each four-minute run. One transmission may overlap several others.

| Five layouts, ordinary timers | All overlapping pairs | Started during the scan interval | Earlier sender below threshold after a full scan interval | Of those, a shared receiver at risk |
| --- | ---: | ---: | ---: | ---: |
| MediumFast | 126,241 | 15,252 | 110,989 | 68,780 |
| MediumTurbo | 198,013 | 22,076 | 175,937 | 98,949 |

The audit checks every pair against the earlier transmission’s path matrix, even across a movement snapshot or warm-up boundary. A start less than 4.5 symbols after another falls within the scan interval. Every later overlap had the earlier sender below the later transmitter’s modeled detection threshold. Only 4.8% of these hidden pairs on MediumFast and 4.4% on MediumTurbo were within 3 dB of detection. A shared receiver at risk is a third radio above threshold for both signals, with less than 6 dB between them. This counts potential collisions. The radio could be transmitting, have already heard another copy, or have no key to read either message.

### What if the stronger packet needs a different margin?

A transmitting radio cannot receive. An idle receiver checks sensitivity and the power gap to every simultaneous rival. The strongest rival matters even if below sensitivity. We varied only the required gap in the following table. Each run recomputes forwarding, queueing, acknowledgments and later interference.

| Requests over 60 s | 3 dB | 6 dB reference | 9 dB |
| --- | ---: | ---: | ---: |
| MediumFast · 3 hops | 32.12% | 28.96% | 29.08% |
| MediumFast · 2 hops | 35.60% | 33.80% | 30.72% |
| MediumTurbo · 3 hops | 47.48% | 44.28% | 42.76% |
| MediumTurbo · 2 hops | 49.28% | 47.72% | 44.00% |

These are sensitivity checks around the assumed 6 dB capture rule. Neither card has a single measured capture step for every timing offset. An earlier packet may already have locked the receiver. Multiple rivals can also interact. See the [separate interference experiment](RADIO-AUDIT.md#how-sensitive-are-the-packet-results) for alternate rules on the earlier simulator.

## Phone-client retries

The official apps examined here request reliability on **both DMs and channel texts**. Apple’s [sendMessage](https://github.com/meshtastic/Meshtastic-Apple/blob/b3e03336e6ce57722a1a83550089a161c2a5801b/Meshtastic/Accessory/Accessory%20Manager/AccessoryManager%2BToRadio.swift#L497-L518) sets `wantAck` after choosing a node or the broadcast address. Android’s [message sender](https://github.com/meshtastic/Meshtastic-Android/blob/1e49278a59b32f9e5eac29c619df0f5bd31fb11a/core/repository/src/org/meshtastic/core/repository/usecase/SendMessageUseCase.kt#L125-L133) uses the [DataPacket default](https://github.com/meshtastic/Meshtastic-Android/blob/1e49278a59b32f9e5eac29c619df0f5bd31fb11a/core/model/src/org/meshtastic/core/model/DataPacket.kt#L48-L90), which the [packet builder](https://github.com/meshtastic/Meshtastic-Android/blob/1e49278a59b32f9e5eac29c619df0f5bd31fb11a/core/data/src/org/meshtastic/core/data/manager/PacketHandlerImpl.kt#L153-L174) copies into the transmitted request. Other builds or clients can supply a different flag.

EF27 [records that request](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/ReliableRouter.cpp#L23-L63) and [clears the broadcast flag before RF transmission](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L621-L624). A [relay echo](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/ReliableRouter.cpp#L65-L93) can stop retries even on an encrypted DM. It proves only that someone forwarded the frame. A DM can return a [recipient acknowledgment](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/ReliableRouter.cpp#L313-L344), and a group supplies no per-person receipts. The [budget including the original](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.h#L110-L116) is five attempts for a reliable unicast and three for a reliable broadcast. A [pending copy still in the queue](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L502-L530) postpones retry accounting.

Here each arrow is **single attempt → phone app retries**, keeping the timer choice fixed. Enable **Phone app retries** in Traffic to test the phone behavior. Each private row has 500 intended copies. The public rows have 62,375, since each request has 499 possible recipients. Background rates differ by audience. Compare within a row.

| Seed 42 over 60 s | Ordinary timer | Timer redraw | Origin TX, ordinary timer |
| --- | ---: | ---: | ---: |
| Private · MediumFast · 3 hops | 23.8% → 32.8% | 27.8% → 32.6% | 151 → 333 |
| Private · MediumFast · 2 hops | 31.8% → 32.4% | 31.2% → 35.8% | 152 → 341 |
| Private · MediumTurbo · 3 hops | 41.4% → 42.0% | 31.8% → 38.2% | 153 → 318 |
| Private · MediumTurbo · 2 hops | 42.6% → 42.2% | 39.0% → 42.8% | 153 → 314 |
| Public · MediumFast · 3 hops | 54.8% → 54.2% | 67.7% → 69.3% | 146 → 148 |
| Public · MediumTurbo · 3 hops | 61.4% → 61.1% | 79.4% → 78.0% | 152 → 154 |

For MediumTurbo at two hops, private delivery with the ordinary timer barely changed even as text starts more than doubled. Origin TX includes ordinary texts, surge texts and retries that started in the visible four minutes. It excludes forwarded copies, DMs and starts during the drain. These counts describe one layout. Under the simultaneous private surge with phone retries, MediumTurbo at two hops delivered 262 of 500 copies with the ordinary timer and 225 with the redraw. Three hops delivered 247 and 186 respectively. [All 48 paired phone runs](out/festival-phone.csv) include the simultaneous surge, queue drops, waits and full-group outcomes.

## How to verify

Both presets use spreading factor 9, coding rate 4/5 and 16 preamble symbols. The [T1000-E driver](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR11x0Interface.h#L95) and [X1 driver](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR20x0Interface.h#L88) specify four sub-GHz scan symbols. The model uses 4.5 symbol periods including scan overhead. The [airtime and retry equations](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L837-L880) and [slot calculation](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L1592-L1617) distinguish on-air duration from the queue timer.

| Preset | Bandwidth | 60-byte text | 72-byte DM | 39-byte ACK | Scan | Slot | Idle retry timer |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| MediumFast | 250 kHz | 201.216 ms | 231.936 ms | 150.016 ms | 9.216 ms | 16 ms | 5.798 s |
| MediumTurbo | 500 kHz | 100.608 ms | 115.968 ms | 75.008 ms | 4.608 ms | 12 ms | 5.372 s |

The idle retry timer uses an unencoded 58-byte pending copy and integer milliseconds. Actual sends have a new random backoff and scan. Other traffic can extend the timer. The assumed receiver threshold changes from −126.52 dBm to −123.51 dBm with the bandwidth change. Device variation, antenna placement and local interference remain uncalibrated.

For a bench check, queue a relay on each card, then complete a second valid frame before its deadline. Record the original deadline, RX interrupt time, replacement delay, scan result and actual send time. Repeat with an invalid checksum and with overlapping frames at controlled power differences. Check acknowledgments and duplicates by packet ID. Use isolated or attenuated radios for load tests.

Run from the repository root with Node 24.

```sh
node --test simtests/festival-receiver.test.mjs simtests/reliability.test.mjs simtests/load.test.mjs
node --single-threaded scripts/festival_receiver.mjs > out/festival-receiver.csv
node --single-threaded scripts/festival_receiver.mjs --phone > out/festival-phone.csv
```

The [study script](scripts/festival_receiver.mjs) checks the recorded baseline metrics against [festival traffic](out/festival-traffic.csv), including layout seeds 42–46. It requires identical text and DM requests, senders, recipients and private rosters within each paired comparison. Changes to timers or capture consume different random draws and alter later traffic. These five layouts share modeling assumptions. Preserve full layouts as paired samples when evaluating variation.
