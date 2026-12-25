# Electric Forest radio planning

[Use the simulator](https://cuuush.github.io/sim/) · [Read the phone-sized results](https://cuuush.github.io/sim/study.html) · [Download the 30 scenario summaries](out/festival-summary.csv)

**The channel-text studies below assume one origin attempt.** Relays remain active. Android and Apple clients can request a retry if the sender hears no relay echo. See the [receiver audit](RECEIVER.md) for a separate phone-client comparison, timing and capture tests. The **Traffic → Results** timing check reruns your current layout on demand.

**Test MediumTurbo at two and three hops against the shared MediumFast configuration before choosing a festival-wide preset.** In the moving-crowd trial, two hops on MediumTurbo delivered the most private copies. Three hops reached every other member on slightly more messages. Even the best setting left many people out. Everyone on the same mesh needs compatible settings. Changing one person's preset can disconnect them.

**Test the east side of camp for uplink coverage.** An extra 3 m site near Sherwood Tent Only raised direct camp access in all 20 new night layouts. It did little for Ranch Arena. In the separate high-load test, the same site recovered 121 intended copies and lost 126. Adding a transmitter is a poor substitute for dealing with airtime.

These are experimental predictions from a hand-aligned 2025 layout and draft EF27 behavior. The success percentages below apply to these inputs. No on-site packets were measured.

## What a sender can know

| What the sender observes | What it means |
| --- | --- |
| A copy of their own packet comes back over LoRa | Another radio forwarded the frame. A relay may have no key to read it. This can stop retries. |
| A recipient acknowledgment returns for a DM | The recipient's radio reported delivery. The person may still be dancing. |
| No acknowledgment comes back | Either direction may have failed. A recipient could already have the message. |
| A group member replies “OK” | That person has explicitly responded. Ordinary private channels have no individual delivery or read receipts. |

A private channel is one encrypted broadcast to all key holders. A group of five has four intended recipients. The simulation counts them separately from other radios that demodulate a frame and may forward it. The sender's app cannot see this fleet-wide score. The optional **Retry if no relay is heard** models a client setting the reliable-broadcast flag. After an echo, a missed group member does not cause another attempt. A manual resend is a new message and costs another flood. For important plans, invite brief responses and follow up by DM with anyone still missing.

### Discovery and retries

For a DM to a known, keyed peer, EF27 automatically checks for a usable next hop. The **One radio** selector compares automatic behavior with two experiments. **Forget between sends** starts each DM without a hint. **Traceroute first** sends a separate readable discovery request during warm-up. A returned route can seed the next hop only if the path is corroborated by the returning radio's relay byte. The eight sends in a run occur at 10, 40, …, 220 seconds. Route evidence carries forward in simulation time even when surrounding traffic is silenced. Changing the experiment starts a new sequence. Replay scrubs the existing sequence.

The engine models the sender's packet ID, queue timer, direct retry, first decode, actual forwarding ancestry, relay echo, return ACK and zero-hop ACK of that ACK. It allows up to five origin attempts for reliable unicast and three for a requested reliable broadcast. A request still in the radio queue defers the retry timer. A final unicast retry clears the hint and floods. Ordinary public and private broadcasts always use flooding.

An encrypted DM overheard by its origin cannot populate readable relay history. A relayed ACK can confirm delivery without teaching the sender a new intermediate relay. A direct ACK with a usable byte can teach the recipient itself. An opaque forwarder honors the selected next-hop byte, then clears the preference downstream. Receivers with ambiguous nearby relay bytes fall back to flooding. The earlier study used current direct audibility as a proxy for neighbor history. The [updated model](SIMULATION.md#reading-a-route) records readable packets heard by each radio and checks for a unique known neighbor. See the [repeated DM runs](out/receivers/routes.csv).

The [updated route experiment](out/receivers/routes.csv) tests 21 pairs across the seven stages and camp in layout 42. Each pair sends eight DMs. Surrounding traffic is off in these night tests. The same calls can still cause collisions among their own relays.

| Mode | Delivered | ACK returned | Started with next hop | Frame transmissions |
|---|---:|---:|---:|---:|
| Automatic | 168/168 | 100 | 56 | 45,423 |
| Forget between sends | 168/168 | 100 | 0 | 53,582 |
| Traceroute first | 168/168 | 97 | 64 | 44,718 |

Automatic saved about 15% of transmissions in this sample. Traceroute traffic itself is excluded. The separate loaded Back 40 pair saw no deliveries in eight requests per mode. A radio that hears a relay can stop retrying while the intended receiver is still missing the packet. These repeated pairs cannot estimate the arrival rate for all attendees. Run `node scripts/festival_routes.mjs --live` to reproduce.

[The earlier route experiment](out/festival-routes.csv) chose three destinations for the first handheld at each of seven stages in seed 42. It used the next person there, the first person at the next stage, and the first camper. All 168 isolated DMs in each mode arrived and only 92 ACKs returned. Automatic routing used 35 directed starts and 48,757 radio transmissions across these tests. Cold starts used 53,062 transmissions. With a preliminary traceroute, 48 starts were directed and the subsequent DMs used 47,946 transmissions. These totals include replies and relays, excluding the discovery traffic. The sample deliberately repeats the same paths. It cannot establish an optimal traceroute policy. The loaded Back 40 fixture separately reached zero of eight in all three modes.

## Private chat under contention

Each of five independent layouts has 500 handhelds, 50,000 people, five camp clients, and identical senders, private rosters and request times across paired settings. 125 people request a text in one minute starting two minutes into each run. Across layouts this gives 625 messages and 2,500 intended copies per row. P95 is the median of the five run-level 95th percentile waits for the first transmission, excluding requests that never started. The busy percentage averages each run's median handheld occupancy.

| All stages moving | Member delivery | Range across layouts | All 4 of 4 | P95 wait | Busy |
| --- | ---: | ---: | ---: | ---: | ---: |
| MediumFast, 3 | 29.0% | 23.8–32.8% | 31/625 | 34.4 s | 91.8% |
| MediumFast, 2 | 33.8% | 31.8–35.6% | 50/625 | 42.0 s | 88.3% |
| MediumTurbo, 3 | 44.3% | 41.4–46.6% | 101/625 | 16.2 s | 84.9% |
| MediumTurbo, 2 | 47.7% | 42.6–51.4% | 94/625 | 13.4 s | 76.4% |

For a 60-byte frame, MediumFast uses 201.216 ms and MediumTurbo uses 100.608 ms. Both use SF9, coding rate 4/5 and 16 preamble symbols. Doubling bandwidth from 250 to 500 kHz costs about 3 dB of modeled sensitivity. MediumFast had better single-link range. In the private chat experiment, MediumTurbo's shorter airtime mattered more.

- In stationary afternoon and night crowds, MediumFast at three hops delivered 29.2% and 25.0% of private copies. MediumTurbo delivered 40.5% and 33.0%.
- With 125 requests at one instant during movement, MediumTurbo at two hops delivered 53.7%. A burst sometimes scores better in this model because collisions and queue drops change later relay traffic. That does not make synchronized sends advisable.
- Raising the fleet to 800 in the seed 42 moving layout gave 17.25% and 22.88% private delivery at three hops on MediumFast and MediumTurbo. This is a single layout. It has 200 surge senders.
- With the same walking schedule but public broadcasts, 500 users and three hops, MediumFast reached 56.7% and MediumTurbo 62.0% of other handhelds. Public messages and the modeled private groups share the same RF channel. Readable and opaque forwarding use different suppression rules, and their recipient populations differ. This is not a measurement of encryption overhead.

Unsent requests count against delivery. A group message needs all four recipients to count as complete. The occupancy graph sums the union of above-threshold intervals at each receiver over the previous 60 seconds. Overlapping transmissions occupy time once, even when both are lost. This is detectable RF airtime. Firmware utilization depends on receiver events and can differ, especially in heavy overlap. Collision counters exclude some already processed duplicates. Queue drops include relay copies.

[All 118 traffic runs](out/festival-traffic.csv) · [2,784 recipient cohorts](out/festival-areas.csv) · [Spike, walk and matched settings](out/festival-summary.csv). Areas follow the recipient's starting location, including during movement. Local airtime instead follows nine fixed passive listeners. A layout, rather than an individual message or pair, is the replication unit.

## Camp placement across the festival

In the first five layouts, 358 of 585 Sherwood Court cards missed a direct link to every camp client at night. A test site was chosen geometrically at map point (1376, 394), 265.5 m east of that stage, 6 m inside the modeled Sherwood Tent Only boundary. It was fixed before evaluating 20 additional layouts. The extra mast and random control share a shadow draw. All original five locations and radios stay fixed within each comparison. This is a proposed test location subject to access and permission.

| 20 additional layouts, 10,000 cards per time of day | Afternoon up | Afternoon down | Night up | Night down |
| --- | ---: | ---: | ---: | ---: |
| Five at 2.4 m | 83.1% | 89.8% | 70.0% | 80.5% |
| Five at 3 m | 86.8% | 92.5% | 75.3% | 85.3% |
| Five at 5 m | 93.1% | 96.8% | 85.8% | 93.1% |
| Six random at 3 m | 89.2% | 94.4% | 79.1% | 88.4% |
| Five plus Sherwood, 3 m | 97.2% | 99.2% | 89.9% | 95.9% |

Up means the card can reach at least one camp radio. Down means the card can hear one. A stronger mast transmitter cannot raise the card's transmit power. Five stock masts produced 996 hear-only card observations at night. The extra east site won 16, tied one and lost three nighttime uplink comparisons against a random sixth. It split the comparison against raising all five to 5 m, ten wins each. In layout 63 a random Good Life site reached 495 cards, versus 386 for Sherwood.

With the fixed east site, Ranch accounted for 936 of the remaining 1,009 missed night uplinks. Honeycomb contributed 63, Tripolee nine and paths one. Both Sherwood and the Observatory improved. Check the [area table](https://cuuush.github.io/sim/study.html) for the other locations.

Under contention in the original five night layouts, the stock setup delivered 624/2,500 private copies, the fixed sixth 619 and the random sixth 614. Replacing five sites with six did not reliably solve saturation. This test held the crowd stationary and used MediumFast at three hops.

[Discovery layouts](out/festival-uplinks.csv) · [Paired height and location tests](out/festival-deployment.csv) · [20 additional layouts](out/festival-holdout.csv) · [15 paired traffic runs](out/festival-delivery.csv)

## Fidelity, remaining uncertainty and validation

- **RF.** The model uses 915 MHz, 1.22 m backpack antennas at 20 dBm, 3 m camp antennas at 24.5 dBm, reciprocal physical loss and directional link budgets. It includes free-space spreading, an effective smooth-ground two-ray term, terrain and vehicle diffraction, canopy sampling, crowd depth, orientation and 5 dB shadow standard deviation. The reflection display checks local ground contact and vehicle roofs. The budget still uses a smooth-ground reference. No ray-by-ray reflected field is measured. A fixed spatial draw per radio pair avoids redrawing old links when the fleet grows. It cannot reproduce time-varying multipath or correlated building shadows. [Direct link audit](out/festival-paths.csv) · [RF assumptions](FIELD.md)
- **Movement.** Passive listeners retrace the moving crowd every 15 seconds. Full inter-radio matrices still use nearest-minute snapshots. GPS fixes sample interpolated positions on their own clocks. For seed 42, seven stages, 500 senders and 49 timestamps spaced five seconds apart, listener threshold disagreements with a five-second calculation fell from 5,076 to 1,405 of 171,500. This compares two numerical resolutions of the same model. It says nothing about accuracy against a physical receiver.
- **Devices.** The modeled fleet uses T1000-E and MeshTracker X1 profiles, synthetic battery currents and nominal GPS behavior. Device telemetry is opt-in. Smart fixes and periodic traffic use separate scheduling paths. GPS off assumes no phone fix. Historical neighbor counts, earlier TX duty, firmware polling, ACK proof availability, directed relay retries and overflow caches are approximations. The model assumes keyed peers on a compatible shared channel. It does not provision real keys, run embedded firmware or simulate an app reading a message.
- **Packet loss.** A 6 dB overlap test and receiver half-duplex rule approximate capture. Real preamble lock, partial symbol overlaps, receiver saturation, adjacent channels and external interferers require measurement. Opaque packets bypass readable duplicate cancellation and use a 32-entry FIFO. Timing and role assumptions consequently matter greatly under overload. All nodes use the modeled client policy unless the relay fraction changes.
- **Statistics.** The 500-radio experiments use seeds 42–46 with crowd seeds 2025–2029. Placement confirmation uses 47–66 with 2030–2049. Each matched run has one minute of warm-up, four minutes of scoring and up to one minute of queue drain. The protocol does not infer several hours of previous load. Population shares, walking paths, the 25% burst and independent group assignments are scenarios. These sample ranges are not confidence intervals.
- **Field validation.** Record both directions separately in the [field log](out/radio-field-log.csv). Start with a direct-only test at all seven stages, gates, GA lanes, opposite sides of parked rows and both the east and west edges of camp. Repeat with the same devices at 1.22, 2.4 and 3 m where permitted. Record every requested and unsent packet, actual airtime, radio decode, ACK, orientation, RSSI and SNR. Then test the same pairs under traffic. Fit body and vegetation losses only on training locations. Hold out entire stages and time blocks. Report received-power bias, absolute error and packet calibration by range and site, including missed receptions. Reconsider the settings if the observed ordering changes.

## Reproduction and references

See [the commands in the README](README.md#reproduce-the-comparisons). Use Node 24 and the checked-in grids. The scripts check matching senders, demand, membership, geometry and totals. Run the summer festival model independently of the historical Python experiments.

The reference is [EF27 firmware 5741a58](https://github.com/efmesh/firmware/tree/5741a58a2dc2ce1524216333269a92b35c20f146). Key source checks include [broadcast ACK flags](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L621-L624), [reliable send and echo behavior](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/ReliableRouter.cpp#L27-L112), [opaque forwarding](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L30-L98), [route evidence](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L189-L239), [byte ambiguity](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NodeDB.cpp#L4523-L4569), [traceroute corroboration](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/TraceRouteModule.cpp#L280-L339), [retry timing](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L856-L869) and [GPS fix handling](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L837-L876).
