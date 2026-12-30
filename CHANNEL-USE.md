# Why does channel utilization look high?

**Check which counter you are comparing first.** In a simulated afternoon at Ranch Arena, detectable signal time averaged **48.85%**. A passive radio at the same spot logged **39.02%**. The typical handheld logged **37.69%**. All three came from the same simulated traffic. A report received from a different device adds another source of bias.

These are [synthetic EF27 trials](DEMAND-VALIDATION.md), with 400 handhelds, five elevated camp clients and 150 short text requests per hour across the fleet. For planning with ten camps, see the [night and daytime experiments](CAMP-AUDIT.md).

## Read the chart

Open [Forest Mesh](https://cuuush.github.io/sim/) and choose **Network load → Airtime**. Tap a percentage on the map or choose an area from the menu. The line shows local packet time and the blue bars show new festival-wide text requests each second. Dotted vertical marks record when a live edit took effect. Requests can remain in a queue before they occupy the channel.

The festival map in Network load has 14 passive listeners. In addition to the nine sites used in earlier studies, it samples Higher Love, Good Life, Camp AC, Back 40 and Lucky Lake. These are modeled locations inside the camp boundaries. Each percentage belongs to the point at the end of its line. The listeners send no traffic. Zoom in for more labels or use the menu to select one that is hidden.

Open **Mix → Mesh sends** to see one stacked bar per second for the past minute. Each transmission counts once when it goes on air, including every retry and relay. The key totals each type over the most recent five seconds available.

**Local airtime** shows the same minute from the selected listener’s perspective. Each bar splits the channel meter reading at that moment by type. The key shows shares of the current reading. For example, 40% channel use with a 50% group share means group frames contributed 20 percentage points, or 12 seconds.

Tap **Channel use** to see the seconds for each type, including private and coarse GPS, telemetry and camp announcements. **Relayed** is a subset of **All**. **No key** counts relay time from radios unable to read the payload. Failed payload checks and relays can overlap. The simulator knows the original type of every frame.

| Reading | What goes into it | What to compare it with |
|---|---|---|
| Channel use | One passive decoder. Completed receptions including estimated payload failures after a valid header, in whole milliseconds. | The receive side of a local radio counter. A passive listener never transmits. |
| Sender radio | One participating radio in Live. Includes its own transmissions, successful reads, repeat reads and bad payloads. | A local serial log or locally sampled device metrics at a comparable location and height. |
| Detectable | Total time with one or more modeled signals above sensitivity over the last 60 seconds. Overlaps count once. | A suitably thresholded local occupancy trace in the same channel bandwidth. |
| All signals added up | Each audible transmission counts independently, including simultaneous copies. | Offered radio time at that listener. It can exceed 100%. |
| Remote telemetry | A report sampled on a different radio, if it sent one and the observer received it. | A second simulated receiver collecting reports under the same reporting rules. |

The estimate divides credited milliseconds by 60,000. Six ten-second buckets include a partially filled current bucket and five previous ones, so the history spans roughly 50–60 seconds. Each radio has its own clock. At a boundary the oldest bucket expires. A direct local reading can drop abruptly without a drop in new traffic. Compare the solid meter with the dashed line. It counts the same completed packets over the previous 60 seconds, expiring one second at a time. Tap the area to inspect weak signals, failed receptions and decoded frames.

**25% and 40% are guides to load controls.** In the pinned EF27 client, scheduled position and device telemetry checks can be held at 25%, and node information at 40%. A fresh smart position can follow a different code path. A green meter can coexist with a missed receiver or a full queue. Compare delivery, confirmation time, queue growth and drops before choosing a setting.

## What the audit ruled out

- **The counter arithmetic passed a direct test.** We replayed 61,414 simulated credits through the [pinned EF27 counter](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/airtime.cpp) with a controlled clock. All 16,870 readings matched to a whole millisecond. This validates the accounting for the supplied events. [Reproduce the check](RF-VALIDATION.md#does-the-meter-explain-high-channel-utilization).
- **LoRa symbol duration agrees with the reference.** The [RadioLib checks](scripts/check_ef27_queue.py) cover 2,400 size and preset combinations per pinned build. Encoded sizes, device-specific delays and whether a frame was received still need measurements. A 60-byte on-air packet occupies 201.216 ms on MediumFast and 100.608 ms on MediumTurbo.
- **Retries and hardware mix did little in this particular test.** Disabling app broadcast retries moved the typical meter from 37.69% to 37.85%. Using only T1000-E cards gave 38.12%. Each test retained the same requested texts. These changes can matter in other conditions.

## Why an earlier network can look much quieter

An older Meshtastic build [checked for duplicates](https://github.com/meshtastic/firmware/blob/104df5f9e590119e99b289b8331e0ea59940514c/src/mesh/Router.cpp#L874-L882) before [decoding the payload](https://github.com/meshtastic/firmware/blob/104df5f9e590119e99b289b8331e0ea59940514c/src/mesh/Router.cpp#L726-L745). An eligible forwarded repeat could [reach the cancellation logic](https://github.com/meshtastic/firmware/blob/104df5f9e590119e99b289b8331e0ea59940514c/src/mesh/NextHopRouter.cpp#L37-L83) even if the receiving radio lacked the group key. [EF27 handles unreadable packets separately](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L1966-L1999).

We tested a single change offline. Let a successfully received forwarded duplicate withdraw an unreadable queued relay, with EF27’s other radio and scheduler assumptions held fixed. This approximation is deliberately broader than the two-repeat firmware experiment. It does not emulate the full older firmware, its packet history, upgrade rules or next-hop exceptions.

| 400 handhelds, five camps | Typical meter | Good RX/min | Failed RX/min | Relayed/min | Canceled/min |
|---|---:|---:|---:|---:|---:|
| Check-ins · EF27 | 37.69% | 116.83 | 15.93 | 2.36 | 1.68 |
| Check-ins · earlier cancellation rule | 18.76% | 51.86 | 5.81 | 1.03 | 10.94 |
| Baseline mix · EF27 | 40.69% | 112.26 | 18.70 | 2.50 | 1.69 |
| Baseline mix · earlier cancellation rule | 21.11% | 57.44 | 6.80 | 1.14 | 11.83 |

Each pair replays the same text requests across three simulated layouts. Rates average per handheld. See [the raw rows](out/demand-validation.csv) labeled `checks`, `dupeCheck`, `baseline` and `dupeBaseline`. The effect is large enough to matter when comparing different firmware years. A meter near 20% can come with very few forwards. Do not tune the model to that number alone. The [hidden-receiver test](simtests/ef-airtime.test.mjs) shows how this rule can suppress the only radio capable of reaching a friend.

## What remains uncertain

**Most credited time came from copies.** Among 16 sampled handhelds in two 500-card examples, good repeat receptions accounted for 81–85% of credited time. The EF27 radio accounts for a successful receive before routing can discard the duplicate. Hearing a repeat can cancel a pending readable relay. The unreadable forwarding path can prevent a new enqueue while an earlier copy remains pending. Removing duplicates from the meter would erase real receive time. The [queue investigation](QUEUE-PRESSURE.md) and [firmware experiments](CAMP-AUDIT.md) test different parts of this sequence.

**Who turns on precise GPS matters.** The [EF27 profile](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L12-L41) starts with position precision zero on the primary and placeholder squad, and 19 bits on forest-chat. The planning scenario assumes 65% of users are in active groups and every active member has set up precise sharing. At 500 handhelds that is about 325 radios. Actual participation, whether radios get fixes, channel order, current movement and the two-hour online-node history can all move the result.

| Controlled change | 400 afternoon, typical handheld | 500 moving at night, Ranch listener |
|---|---:|---:|
| All active group users share precise GPS | 37.69% | 38.40% |
| One quarter of active group users share it | 33.42% | 37.33% |
| Disable private GPS, keep forest-chat | 23.88% | 36.64% |
| Disable both forms of GPS sharing | 24.00% | 36.23% |

Read down each column. The afternoon trials used five camps and 150 check-ins per hour. The night trials used ten camps and 330 per hour. Each column uses three paired layouts. They measure different receivers and different workloads. The [night trial data](out/camp-summary.csv) show that disabling private fixes also changed full queues from 72.26 to 39.71 radios on average, even though the Ranch meter only fell 1.76 percentage points. In the afternoon test removing all texts while retaining private position sharing still produced 37.87%. Newly available time can fill with scheduled position updates and their relays.

**RF reception is still a major uncertainty.** Moving a radio into a bag, the direction a person faces, local noise, a vehicle row, tree clutter and whether a decoder recovers a damaged header change both successful reads and relay decisions. A quieter receiver can simply be more isolated. In the [ten-camp night test](CAMP-AUDIT.md) adding 6 dB to the noise assumption reduced both the Ranch meter and delivery to friends.

## What to measure next

1. Log local utilization on a carried card and a camp radio at the same times, with firmware revision, role, modem, height, movement and uptime. Keep local and received telemetry in separate tables. A radio that defers its own report during congestion can make a remote sample look quiet.
2. Take regular snapshots of TX, good and bad RX, readable duplicate, forwarding, cancellation, drop and queue counters. Split at restarts and gaps. Compare rates over identical windows, accounting for counter definitions. A physical repeat can be unreadable to the router.
3. Record aggregate channel participation, position permissions and order, time with a fix, position starts, message classes and frame-size distributions. A single listener misses encrypted traffic and hidden senders. Its readable texts per hour cannot establish the site-wide request rate.
4. Use synchronized test sends to known recipients. Compare direct, relayed and confirmed outcomes at fixed deadlines. Repeat during a set change and at quiet camp sites. Hold out locations and times when adjusting the model. Require simultaneous agreement on airtime, RX rates, repeats, forwards and delivery.

Raw observer records, identities, positions and message contents are excluded from these public studies. No private measurement was used as a target for a multiplier.

## Reproduce

Use Node 24 and a C++ compiler for the meter comparison. The firmware checkout must contain the [EF27 revision](https://github.com/efmesh/firmware/commit/5741a58a2dc2ce1524216333269a92b35c20f146).

```sh
node scripts/check_ef_meter.mjs ../firmware
node scripts/demand_validation.mjs > out/demand-validation.csv
node --test --test-isolation=none simtests/demand-audit.test.mjs simtests/ef-queue-audit.test.mjs simtests/rf-crosscheck.test.mjs
```

The [original EF Mesh study](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/REPORT.md#2-airtime) provides a separate offered-load calculation and frame-duration reference. The [web model](SIMULATION.md) adds receiver lock, local scheduling, packet histories and spatially varying links. A matching packet duration alone cannot validate those extra mechanisms.
