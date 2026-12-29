# What happens when a set ends?

**In the peak-night test, ending a set at Sherwood Court nearly quadrupled requests for position updates triggered by movement. Only one extra original GPS packet per ten minutes made it onto the air on average.** Radios were already waiting to forward other people's messages. Check the queue alongside the channel meter when deciding whether a setting helped.

These measurements used [the previous crowd layout](https://github.com/cuuush/sim/tree/62ad084). The current [stage audiences](STRUCTURES.md) extend to the barriers at Tripolee and Sherwood Court. New runs can produce different link and queue results.

## Try it on the map

1. Open **Network load → Traffic settings → Movement**. Choose **During sets** to spread departures over ten minutes. At 5%, one in twenty people at each stage starts a trip during that window.
2. Choose **One set ends**, pick the stage and set how many leave in five minutes. This replaces that stage's ordinary rate. At 40%, the other 60% stay. Other stages keep their own slower rate. **All sets end** applies the chosen rate to each stage. Use 100% to test a complete departure.
3. Tap **Watch traffic**. Start with **Walk** if movement is off. **Hold walk** freezes people while the radios keep running. Walkers still on the trail after minute ten finish their trips.
4. Tap the stage percentage, then **Channel use → GPS activity**. This shows movement since the walk started and GPS activity from the rolling window. Compare requests, original transmissions, rejections and evictions. Use **Mix** for relays. Press **Send** to inject your own test into those same queues.

Reloading starts with a stationary crowd. The movement plan stays saved. Tap **Walk** to begin again. The running queues stay with the live session. Changing the starting conditions runs a new simulation. To isolate movement, keep the texts per hour, surge settings, placement, firmware and modem unchanged.

## What did the test show?

Each row averages three ten-minute windows. The configured demand is 400 routine text requests per hour across all 500 handhelds. **Moved** counts handhelds away from their starting point at minute ten. **Smart requests** counts attempts caused by movement, including repeated attempts after rejection. **GPS sent** counts all original GPS transmissions, including scheduled fixes, coarse copies and earlier requests. Relays are separate. **Sherwood** is the mean radio meter of a listener at that stage.

| Crowd | Movement | Moved | Smart requests | GPS sent | Sherwood |
| --- | --- | ---: | ---: | ---: | ---: |
| Afternoon | Still | 0 | 0 | 19.7 | 39.3% |
| Afternoon | During sets | 7 | 2.0 | 20.3 | 39.5% |
| Afternoon | Sherwood ends | 25 | 21.0 | 21.0 | 39.3% |
| Peak night | Still | 0 | 0 | 19.0 | 37.0% |
| Peak night | During sets | 28 | 20.7 | 21.0 | 37.1% |
| Peak night | Sherwood ends | 67 | 80.3 | 22.0 | 37.6% |

At night, the Ranch Arena meter went from 32.9% during sets to 33.5% when Sherwood ended. Tripolee went from 32.1% to 32.7%. One broadcast from near the front of Sherwood reached **291, 499 and 351 of 499** other handhelds in the three departure runs. Similar meter readings can hide very different outcomes. None of these readings establishes a percentage above which messages always fail.

## Follow the packets

In the first peak-night departure run, 500 radios took 2,500 fixes. The EF27 model normally checks for 200 m of displacement and 300 seconds since the last accepted send. A GPS sample can qualify on its own callback even while a high local meter defers the ordinary five-second check. See [GPS timing and firmware sources](GPS-DYNAMICS.md) for the differences between EF27, the manual setup guide and stock Meshtastic.

| Original GPS packets entering the window | Count | Outcome | Count |
| --- | ---: | --- | ---: |
| Already queued | 9 | Started transmitting | 18 |
| Triggered by fresh fixes | 71 | Refused at a full queue | 44 |
| Scheduled | 12 | Evicted by another packet | 62 |
| Secondary coarse copies | 33 | Still waiting | 1 |
| Total | 125 | Total | 125 |

Separately, radios transmitted 1,885 GPS relay copies. The 18 original transmissions and these relays can concern different packets because a window starts with traffic already in progress. Dropping a relay does not establish that a recipient missed the message.

In a [separate stationary test](SQUAD-DYNAMICS.md#where-does-the-backlog-come-from), 13,863 of 14,788 transmissions were forwards by radios unable to read the payload. Private group texts accounted for 8,893 of those forwards. Disabling precise private GPS reduced queue drops but did little to clear the backlog. **The first field check should be how often a radio forwards an encrypted packet after hearing another copy.** Record original transmissions, relay transmissions, duplicate cancellations, queue drops and channel use at the same time and location. The earlier observer reading near 20% alone cannot validate this mix of firmware, private channels and load.

## What comes from evidence?

The [2026 timetable](https://electricforest.com/set-times/) shows overlapping sets. On Friday, Sherwood Court's set ended at 10:15 pm while Tripolee and Ranch continued playing. [Mysteryland tracking](https://research.tudelft.nl/en/publications/monitoring-visitor-flow-and-behavior-during-a-festival-mysterylan/), [Amsterdam event data](https://doi.org/10.1140/epjds/s13688-021-00292-9) and [Roskilde proximity data](https://doi.org/10.1145/2509352.2509399) support investigating uneven movement and nearby groups. They do not give Electric Forest departure rates.

- **Crowds.** The 5% and 40% settings are adjustable hypotheses. Across [20 radio layouts](MOVEMENT.md#is-5-walking-at-once), the average share of handhelds walking at the same instant at night rose from 2.4% to 8.9% when Sherwood ended. This models a single departure window. It omits later waves, incoming fans, detours to food and restrooms, queues at intersections and individual steering.
- **Friends.** [Squads](SQUAD-DYNAMICS.md) can have nearby members and can split up. The user population assumes everyone has a group. This run also assumes everyone enabled private GPS. A group text is one encrypted broadcast. Other radios may forward it without reading it.
- **Demand.** Walking changes links and GPS eligibility. It does not automatically add replies, lost-friend texts or a synchronized texting rush. To test that separately, raise the live text rate or set a surge.
- **Radio model.** Positions on the path, five-second radio link samples, minute crowd density and estimates of phone and card behavior have different precision. Actual GPS loss, nearby bodies, antenna orientation, firmware version and recent neighbor history could all change the result.

## Reproduce the comparison

The [experiment](scripts/set_dynamics.mjs) uses the web packet engine with 50,000 attendees, 500 handhelds, 10 camp clients, draft EF27 logic, Medium Turbo, three relay hops and 20 dBm handheld settings. It keeps the same layout and radios, using crowd seed 2025 and radio seed 42. The simulator warms up for 60 seconds, then starts the experiment at 0, 120 or 240 seconds on the live clock. These are overlapping, correlated tests of timing sensitivity. They do not give independent odds of delivery.

The three windows contain 83, 85 and 80 text requests respectively, including a public broadcast at minute five from the nearest stationary Sherwood handheld to the stage front. Within a window the program checks identical text requests by type and second, accounts for every original position request, and checks the precomputed radio geometry. All 18 probes finished within the observation window.

Run `node scripts/set_dynamics.mjs` for the [18 raw rows](out/set-dynamics.csv), or `node scripts/set_dynamics.mjs night 0` for the three matched peak-night runs at the first offset. Use `node scripts/set_queue.mjs 42` for the separate queue experiment.
