# Where friends stand

**Putting some friends together had a small effect on the simulated Sherwood Court meter.** Across six paired four-minute windows it moved from 38.02% to 38.24% on average. That change cannot account for a field reading near 20%. The six comparisons also gave different answers about delivery. Use a range of placements when evaluating a change.

## What needed fixing?

The earlier simulator already assigned private groups before sending traffic. It started with groups of five and later introduced [a mix of squad sizes](SQUADS.md). The assignments were independent of location. Resizing the fleet also shuffled friends, even for people who kept their radios.

For example, with seed 42, increasing from 500 to 501 handhelds left **456 of the original 500 without any of their previous friends**. With the new crew assignments, all 500 kept every original friend. On a reduction to 250, all pairs whose members both stayed on the network kept their original link. Some people lose their last friend when shrinking the fleet. The simulation temporarily groups those people so they can still send private texts. The original memberships return with the missing radios.

Those continuity rules apply to the default varied crews when resizing the existing crowd. A new layout or a page reload casts a new crowd from settings. A saved preset stores the settings. A fixed-size test deliberately partitions the current population into groups of the selected size.

## Which group gets a text?

| Action | Modeled behavior |
| --- | --- |
| Select a handheld, then choose Group | Its existing peers appear on the map. Choosing another sender follows that person's crew unless the audience was customized. |
| Find your group after dark | The Ranch sender texts their assigned squad. |
| Text my group at the gate, shuffle friends or edit recipients | This creates a controlled audience. With mixed traffic, it replaces the participants' ordinary channel for the run, including private positions. Other members of affected crews can be reassigned. |
| Send a direct message | The chosen radio is the sole target. An automatic DM from an active squad user chooses a squadmate. This assumes that the contact's public key is available. |
| Open Network Load | Routine messages, live sends and ordinary tests use the same group logic. Changing who carries a radio can still change interference, DM choices and packet timing. |

A group text creates **one encrypted broadcast**. The recipient count tells us how many other handhelds have the key. Radios outside the group can hear and forward the packet. Group delivery here counts the recipients that decoded it. A real sender lacks a read receipt for each person. Camp radios stay outside routine squads.

## What supports nearby crews?

At Roskilde Festival, researchers found repeated proximity links involving 574 of 5,339 retained Bluetooth devices, versus an average of 5 with randomized observations. Their test required repeated co-occurrence across at least three locations, roughly 10 m spatial proximity and 10-minute time bins. This supports persistent social ties. Bluetooth sampling and a repeated-contact classifier cannot tell us the fraction of Electric Forest radio users standing together. [Larsen and colleagues, 2013](https://doi.org/10.1145/2509352.2509399)

Mysteryland data also describe both roaming visitors and visitors who spent long periods at a preferred stage. Groups often moved together. These observations support a mixture of behaviors. The percentages leaving a specific Electric Forest set remain uncertain. [Mysteryland GPS and survey study](https://repository.tudelft.nl/record/uuid:17ba7101-30fa-4dee-be68-53f54f134e6c) · [2017 festival case study, section 4.1](https://pmc.ncbi.nlm.nih.gov/articles/PMC6358800/)

The simulator gives each newly generated squad a **50% chance to seek one nearby partner**. This is a hypothesis. It tries to pair two existing wearers from the same audience or area within 10 m, preferring a shared movement cell. If no candidate is available the group keeps its shuffled membership. The remaining friends can be spread across the festival. This preserves every attendee's coordinates, the exact squad-size distribution and the RF geometry.

Nearby attendees can share movement choices regardless of radio ownership. The simulator allows friends to split up. It does not force a private radio channel to walk together. Dance steps and GPS displacement are distinct. A Glastonbury study saw substantial physical activity at stages, including dancing. Using step counts as distance from the last transmitted position would overstate movement. [Glastonbury field study](https://pmc.ncbi.nlm.nih.gov/articles/PMC6616469/)

## Paired results

Each row combines three 500-handheld layouts with ten camp radios and 50,000 attendees. The radio settings were EF27, Medium Turbo, 20 dBm handheld power and three relay hops. We held the crowd stationary to isolate crew assignment. Each matched pair shared the same RF matrix, text times, senders, types and frame sizes. Changing crews can change each sender's recipient count and DM target.

| Scene and assignment | Same-crew pairs within 10 m | Sherwood mean meter | Group recipients reached |
| --- | ---: | ---: | ---: |
| Afternoon, shuffled | 6 / 2,644 | 39.32% | 142 / 174 |
| Afternoon, nearby | 61 / 2,644 | 39.93% | 137 / 175 |
| Peak night, shuffled | 13 / 2,644 | 36.72% | 160 / 174 |
| Peak night, nearby | 147 / 2,644 | 36.55% | 159 / 170 |

The meter is a passive local listener's simulated radio estimate, averaged over 240 one-second readings per run following 60 seconds of warm-up. The paired change ranged from −1.15 to +1.64 percentage points. Each row contained 89 requests, including 53 private group texts. The delivery denominator counts intended recipient and message combinations. It allows an additional minute for queued packets after the request window. A packet still waiting then contributes no delivery. These are sensitivity checks with three seeds, separate from field measurements.

## Where does the backlog come from?

**A single private message can leave copies waiting on hundreds of other radios.** In one ten-minute peak-night test, 13,863 of 14,788 transmissions were relays by radios unable to read the payload. These included 8,893 group-text forwards, 2,937 DM forwards and 2,033 private GPS forwards. Those are physical transmissions across the fleet. Overlapping transmissions and distant radios mean the local meter can show much less than their combined airtime.

We used the same stationary crowd and radio settings as above with seed 42, a one-minute warm-up and no injected broadcast. All 500 handhelds had a squad and enabled private GPS, a particularly demanding assumption. The configured rate was 400 new texts per hour across the fleet, averaging one per person every 75 minutes. This draw produced 82 requests in ten minutes, including 31 public messages, 39 group messages and 12 DMs. Timers, retransmissions and location updates ran separately.

EF27 gives each radio [16 transmit slots](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.h#L19). Across 510 radios, 4,266 of 8,160 slots were occupied at minute one, 6,627 at minute five and 7,478 at minute ten. Of 17,477 queue drops, **17,437 were rejected or displaced relay copies** and 40 were origin attempts. A drop need not mean a lost user message. A retry can succeed and other relays can deliver the same message. The baseline agreed with the continuous simulator on transmission counts, relay counts, queued copies, relay and origin drops and the Sherwood meter at all 600 one-second observations.

| Diagnostic change | Waiting at 10 min | Queue drops | TX starts | Sherwood mean meter |
| --- | ---: | ---: | ---: | ---: |
| Mixed traffic | 7,478 | 17,477 | 14,788 | 37.21% |
| Private GPS off, forest-chat GPS on | 7,023 | 10,065 | 13,693 | 38.42% |
| No broadcast retries, DM reliability unchanged | 7,136 | 11,200 | 14,692 | 38.90% |
| Hypothetical 4,096-entry duplicate history | 6,422 | 9,824 | 13,921 | 38.18% |
| Hypothetical shared access to group texts and private GPS | 91 | 0 | 8,180 | 28.76% |
| Public texts only, all GPS off | 2 | 0 | 2,868 | 8.73% |

Each row reused the same text senders and request times. In the final row the same people requested 82 public texts instead, changing frame sizes and removing DM acknowledgments. The other five rows preserved the original application message types and lengths. GPS timing responds to local conditions in every row. Turning off precise positions reduced drops but the local meter rose slightly as more queued group relays got through. A single meter cannot tell us whether queues have cleared.

EF27 [routes unreadable packets separately](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L1979-L1995). Its [32-entry history](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L30-L100) can suppress another enqueue while leaving an earlier copy waiting. Originator retries qualify again, and old entries eventually roll out. Giving everyone access in the diagnostic sends those broadcasts down the readable path where duplicate cancellation can remove a waiting relay. DMs retain their separate behavior. This deliberately changes privacy, the audience and the way duplicates are handled. It is a diagnostic only. The 4,096-entry table is likewise a hypothetical firmware change.

The earlier observer's roughly 20% was a local measurement under different conditions. These data cannot establish its firmware mix, private GPS participation, or how many requests stayed hidden from its radio. [Earlier firmware could also handle duplicates differently](CHANNEL-USE.md). Compare actual queue depth, origin and relay drops, receive rates and forwards at the same location and time before recommending a configuration. This short run starts without an hour of neighbor history and cannot test the eventual hop adjustment.

## Do people keep the same hardware?

Yes, when resizing an existing scene. Previously, changing 500 handhelds to 501 switched the hardware model for 166 existing wearers at seed 42. The simulator picked each receiver by its current list position. That also changed its weak-signal reception and battery life.

Now each wearer keeps a position in the initial random hardware draw. A new scene still starts with the requested proportion of X1 and T1000-E cards, rounded to a whole number. Increasing the X1 slider deliberately switches more radios to X1. Changing the handheld count keeps each returning wearer's model. At peak night with seed 42, reducing 500 handhelds to 250 with no pinned users retained 128 X1s and 122 T1000-Es. The link tests, map and battery estimates use that actual mix. A named preset stores the requested share, so reloading it at 250 creates a fresh 125 / 125 split.

The identities help isolate a change in network size. They cannot hold every variable constant. Removing users also changes the interference field, the people available to relay, and the set of friends who can respond. Some random draws, including request timing and position update phases, can change as users move to different positions in the radio list.

## Remaining uncertainties

- Full squad participation and universal private GPS consent are separate assumptions. Real users may join a channel and disable location sharing. Lowering squad participation currently changes who originates routine squad traffic. It does not remove every inactive sender from the key lists.
- Ordinary text requests use independent random clocks. Set changes affect movement and GPS. Outside explicit surge scenarios, the model has no automatic conversation threads, replies to friends, or extra check-ins when a crew splits up.
- Crews have a single private channel each. Overlapping channels, late joiners, device sharing, stale keys, partial provisioning and intermittent power could change both the readable audience and forwarding load.
- Radio owners are sampled from attendees. If entire groups buy radios together, the actual network could have more tightly clustered devices than this experiment permits. Real group members can also intentionally separate before messaging.
- A useful field check would record anonymous counts per stage of radios with a friend nearby, active private GPS users and people leaving in each minute around a set ending. Matching those intervals to local channel counters and original versus forwarded packet counts would help distinguish changes in demand from changes in reception.

## Reproduce

Run the [paired experiment](scripts/squad_dynamics.mjs), [queue diagnostics](scripts/set_queue.mjs), [crew consistency tests](simtests/squad-dynamics.test.mjs) and [hardware checks](simtests/device-identity.test.mjs) from the repository root.

```sh
node scripts/squad_dynamics.mjs 42 43 44
node scripts/set_queue.mjs 42
node --test --test-isolation=none simtests/squad-dynamics.test.mjs simtests/squad-rosters.test.mjs simtests/device-identity.test.mjs
```
