# How can a group text still have work queued after an hour?

[Open the main gate replay](https://cuuush.github.io/sim/?scenario=gate&preset=MediumFast) · [Earlier results](out/receivers/group-queues-before.csv) · [Archived routing results](out/receivers/group-queues.csv) · [Reproduce the runs](scripts/group_queues.mjs)

**The long interval is present in the packet simulation.** The previous player ended a group replay at the last successful delivery and could compress the clock automatically. That hid late copies. The revised player keeps the entire record. The firmware checks below support several ways for repeated copies to accumulate. Real-world wait times still need a hardware test.

**[Follow-up with the real EF27 queue and 90 runs](QUEUE-PRESSURE.md)** separates the initial backlog from continued background traffic and tests what happens when radios can read the channel, the duplicate history gets larger or handheld power changes.

The [current web comparison](FIRMWARE.md#current-ten-camp-example) uses ten camp radios and varied squads. The [five-client replay](QUEUE-PRESSURE.md#what-changed-in-the-replay) isolates how later changes to receive timing and acknowledgments affect this older test.

## Follow one message

This [archived gate test](https://github.com/cuuush/sim/tree/c8656714e4cfe7ea71da0a2973c7022f487a477e) uses a fixed afternoon layout, seed 42, 500 handhelds, five elevated camp clients, MediumFast and three relay hops. The sender and four friends share a private channel. Other clients can forward the frame using its outer header. The request starts 130 s into the scored run after a 60 s warm-up. All times below are relative to that request.

| Time | What happened in the archived test |
|---:|---|
| 2.33 s | The sender went on air. One transmission takes 221.696 ms. |
| 6.21 s and 6.97 s | The friends at Tripolee and Kilowatt decoded their first copies. |
| 16.71 s | The sender heard a relayed copy. This echo gives no receipt from either remaining friend. |
| 42.55 s and 63.39 s | The Observatory and Honeycomb friends received the message. |
| 2,830.28 s | The final transmission ended. The original message then used zero airtime even though copies were still queued. |
| 4,032.27 s | A higher-priority packet evicted Node 122’s Hop 3 copy after 2,855.23 s in its queue. That was the last outstanding copy of this request. |

The 811 transmissions consisted of three origin attempts and 808 relays from 461 distinct radios. **716 started after the final friend received the text.** Of those, 695 added no new first reception anywhere, including at radios unable to read the text. Overlapping transmissions compete for the same air. Counting every copy’s duration as extra channel occupancy would overstate the load.

The last transmitting chain was **447 → 431 → 463 → 010**. Those four radios waited 0.22, 599.88, 168.93 and 2,054.13 s respectively. Node 010 saw 110 packets move ahead, 220 receive-triggered timer restarts and six busy checks. Those observations overlap, so their contributions to delay cannot be added. Across relays that transmitted this message, 141,052 of 166,228 summed radio-seconds of waiting (85%) elapsed before the packet first reached the front. Much of the delay accumulated behind other traffic. The slowest wait on the path that delivered the final friend's copy was just 26.11 s.

### Account for every copy

The accounting in [the packet engine](web/network.mjs) follows descendants of one request, including retries and replies. Queue instrumentation consumes no random numbers. For a completed run, queue offers must equal transmissions plus rejected, evicted and cancelled copies. At a cutoff include still-queued entries too. A pending retry timer between attempts occupies no queue slot.

| Gate run | Offered | Began TX | Rejected | Evicted | Cancelled or replaced | Still queued |
|---|---:|---:|---:|---:|---:|---:|
| [Earlier routing](https://github.com/cuuush/sim/tree/aefdcce95182ae81e2a71240b6a3da9fbc27b1f0) | 1,425 | 923 | 301 | 200 | 1 | 0 |
| Current routing | 1,004 | 811 | 112 | 77 | 4 | 0 |

The earlier run reached all friends at 388.65 s and ended its final transmission at 6,348.39 s. Of its 501 rejected or evicted copies, 474 occurred beyond the five-minute traffic accounting window. The corresponding current number is 158 of 189. That window starts before the selected request. It includes four scored minutes and one extra minute for processing. It cannot describe this entire exchange. The selected-message counters now run independently of that window.

For the current send, 807 relay transmissions came from radios **without the group key**. The following reasons partition those transmissions by the decision at queue entry.

| Why was this copy eligible? | TX |
|---|---:|
| First eligible copy at this relay | 456 |
| Original sender repeated while the ID was still remembered | 68 |
| ID had fallen out of the 32-entry history before this arrival | 283 |

None of those 283 late re-admissions added a new receiver in this run. In a separate count, 727 of the 807 heard a repeat while waiting and still went on air. For 71, the radio already had another copy queued when this one joined. These counters can overlap. The earlier run had 918 such transmissions, including 446 after ID eviction and 815 that stayed queued through a repeat.

## What changed in routing?

The firmware handles a [readable copy with more hops remaining](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/FloodingRouter.cpp#L29-L98) before checking for a repeated origin transmission. [NextHopRouter](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L137-L148) does this too. The simulator previously ignored a direct retry when that radio already had a readable copy queued via a longer route. It now replaces the queued copy when the retry has more hops left, records the removal and links the outgoing packet to that retry. First reception remains separate. [The regression fixture](simtests/forwarding.test.mjs) tests this with three radios.

The first changed decision in the seed 42 run occurred in background traffic at about 122.89 s, before the selected request. Subsequent timing, collisions, queue entries and random draws diverged. The shorter delivery in this run cannot be attributed to an improvement in the private forwarding policy. We kept the firmware's unreadable-channel rules, RF model and workload unchanged.

## How repeatable is the anomaly?

For each of five network seeds (42–46), [the study](scripts/group_queues.mjs) reuses the seed 42 geography, radio positions, path loss matrix, sender and four friends. The network seed changes background demand, group assignments, timer phases and contention. Each row below varies one setting from the routine reference. These are five samples per condition at one location. They do not establish festival-wide percentiles.

All times are seconds since request. The delivery column gives the median and range **only when all four friends received the text**. The last two columns use all five runs. Final event means the later of the last transmission end and the last removal for this message.

| Condition | All four reached | All four delivered, median (range) | Median last TX end | Median final event (range) |
|---|---:|---:|---:|---:|
| MediumFast, routine | 5/5 | 27.96 (11.84–69.06) | 3,556.09 | 4,968.54 (3,483.59–10,334.06) |
| MediumTurbo | 5/5 | 4.04 (1.24–4.95) | 2,326.28 | 2,703.72 (1,719.53–10,659.69) |
| Two relay hops | 4/5 | 89.84 (16.65–283.15) | 1,539.07 | 1,539.07 (1,085.01–4,447.65) |
| Half of squad users share precise fixes | 5/5 | 16.68 (8.72–47.40) | 4,129.67 | 4,129.67 (2,434.68–10,314.51) |
| No precise private fixes | 5/5 | 15.89 (3.26–33.53) | 2,566.08 | 3,777.61 (2,098.80–5,215.48) |
| Ignore receive timer restarts | 5/5 | 26.08 (8.96–104.20) | 483.06 | 483.06 (273.51–1,276.56) |
| Quiet background | 5/5 | 2.04 (1.48–2.45) | 54.26 | 54.26 (51.72–61.06) |

The reference median for all four friends was 26.32 s before the readable retry fix and 27.96 s after it. Median final event time rose from 4,434.66 s to 4,968.54 s. Individual outcomes can change in either direction. In one two-hop run only two friends received a copy. All five MediumTurbo runs delivered to all four in under five seconds, yet one still had a transmission finish after 10,659 s. A preset recommendation needs more locations and measured demand.

**Correction.** With only precise private positions disabled, the seed 42 result was 33.53 s to all four both before and after the fix. The previously quoted 4.74 s does not reproduce with that control. Other squad traffic and coarse positions remain enabled.

Ignoring receive-triggered timer restarts is a diagnostic experiment. It cuts the median final event to 483.06 s while keeping the channel checks and queue rules. It can also increase channel use because more relays get a turn. Even a completely quiet background produced 501 transmissions from this one request in each seed. That separates a high forwarding count from a long queue under background load. The quiet run still includes contention between the request's own copies.

Run with Node 24. For the earlier comparison use the same command in a separate checkout of commit `aefdcce`. Each case checks for truncation, balances the queue ledger and walks the parent chain of the last transmission. The CSV records times to four decimal places. The digits show calculation precision. Hardware accuracy remains unmeasured.

```sh
node scripts/group_queues.mjs 42 43 44 45 46 > group-queues.csv
```

## What could conceal an anomaly?

| Area | Previous behavior or limitation | Current behavior |
|---|---|---|
| Timeline | Group playback could stop at delivery or the opening exchange. Other scenarios could open Review within ten seconds. | [The clock](web/replay.mjs) runs through the last send or queue removal. Playback defaults to 1× (real time). The initial cue is the first send. Drag to zero to inspect its wait. Selecting Auto explicitly compresses time and can pass several sends per screen refresh. |
| Silent intervals | A packet that never transmitted could outlast the final wave. | Queue count, removal ticks and the queue-clear time retain this interval. A rejection never generates a wave. Opening Review early shows the full-run result. |
| Relays | A single marker or hop total could conflate distinct radios with the number of sends. | [Hop totals](web/hops.mjs) show both. [Delivery](web/delivery.mjs) lists individual transmissions and removals, including repeated sends by the same radio. The map follows first decodes. Steps intentionally groups copies by hop and is an illustration of the full run. |
| Collisions and simultaneous starts | One displayed sender can obscure simultaneous activity. | Network load counts overlapping transmissions. The single-send timeline supports stepping through exact ties, and the map draws the active copies together. The display can merge marks that fall on the same pixel. |
| Drops and retries | An evicted original could be reported as a failed message while it could still retry. A later echo could be confused with a timely acknowledgment. | [Health](web/health.mjs) keeps the queue drop and separately tracks the text through retries. Delivery distinguishes a late echo from one accepted by the retry timer. |
| Diagnostic logs | A trace could favor a successful run. The optional background log could stop before a late eviction. | The trace export starts with trial one even if unsent. [The background recording test](simtests/ambient.test.mjs) checks that competing sends are retained up to a removal after the last TX. |
| Clock limits | A fixed measurement window can miss late drops, retries or successes. | Single-send tests continue background traffic and follow the selected work. Live and timed charts still have explicit reporting windows. Timed studies mark unfinished work. A request cannot extend the battery or occupancy comparison window. |

### How scheduling can magnify repeats

The [16-entry transmit queue](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/MeshPacketQueue.cpp#L17-L136) has no general age limit for normal queued packets. In this configuration an unreadable broadcast normally gets priority 64, an unreadable DM with the ACK flag gets 70, readable text gets 100 and a decoded routing ACK gets 120. At equal priority a relay precedes an original. An equal-priority packet cannot evict another to enter a full ordinary queue. Local packet priority is reconstructed at each radio.

A weak but decodable signal can give a relay a shorter randomized backoff. This is only the earliest opportunity. The [radio driver](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.cpp#L612-L709) can defer on an ongoing reception or a busy scan. A receive interrupt can displace a pending timer. A packet can inherit an opportunity from another queue entry. The radio selects the front entry at service time. Other packets can overtake it in the meantime. No timer limit, artificial packet lifetime or forced duplicate cancellation was added to shorten the results.

### How much should we trust these times?

* **The workload is synthetic.** The model assumes 65% active squad use, with all those users sharing precise positions by default. Key overlap, application behavior, position sharing, hardware mix and the persistence of that demand for hours are unmeasured. The gate geography remains stationary throughout this test. A real crowd and channel will change.
* **The radio timing is approximate.** The model estimates SNR from link power and a fixed noise floor, bounds it to −20 through +10 dB for backoff and models a 4.5-symbol scan. It assumes a receive interrupt after a valid header even for a payload CRC error. Real interrupt coalescing, CAD thresholds, standby transitions, allocator limits and scheduling on the T1000-E and X1 need board-level observations. See [receiver assumptions](SIMULATION.md#reading-a-route).
* **Node history matters.** [PositionModule](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L678-L687) receives [a node status count](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/ProtobufModule.h#L63-L68) based on [recent NodeDB records](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NodeDB.cpp#L3899-L3910). Those can include readable origins heard through multiple hops within two hours. For position interval scaling the simulator substitutes viable incoming links at the first snapshot, capped at 120. That can bias offered traffic in either direction.
* **Matching the observer’s airtime alone cannot validate the model.** In [the 400-radio study](OCCUPANCY.md), the current modeled meter averaged 41.07%. An experimental rule cancelling already queued unreadable copies produced 19.71% and only 1.01 forwarded copies per radio per minute. The previously quoted figure near 21% came from reports sent by other radios. The connected observer's own median was higher, with over three forwards per minute. The [older firmware and different sampling windows](QUEUE-PRESSURE.md#check-against-firmware) limit that comparison. The experiment remains separate from normal playback.

## Independent checks on private group forwarding

The distinction is **whether each relay can read the channel**. Encryption alone does not select this behavior. The sender and its friends can read the group channel. A relay lacking its key may still hear the frame and use its outer header. In EF27 [the receive path returns before normal duplicate cancellation](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L1981-L1996). EF27's [own tests](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/test/test_rebroadcast_mode/test_main.cpp#L332-L354) check a repeated opaque unicast and explicitly leave the already queued case open.

The [2.8.4 release](https://github.com/meshtastic/firmware/tree/24904d026546b3cab49344010a1948474e725d2f), plus the [base](https://github.com/meshtastic/firmware/tree/7e9e4b755018c3dcd07cbe6f67e05246f7934251) and [merged upstream revision](https://github.com/meshtastic/firmware/tree/61dc595c7607aeca27cf70e34d759ee3801088d9) named in the [EF27 build guide](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/BUILD.md#L1-L5) share byte-identical `Router.cpp`, `NextHopRouter.cpp`, `NextHopRouter.h`, `PacketHistory.cpp`, `PacketHistory.h`, `NodeDB.h`, `ReliableRouter.cpp` and `MeshPacketQueue.cpp` with EF27. [Sender exclusions and validity checks](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/mesh/Router.cpp#L1913-L1969) occur before the opaque branch. [A missing NodeDB record does not mean the sender is ignored](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/mesh/NodeDB.h#L972-L975). The [per-build event setting](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L9-L11) and [differences in radio receive checks](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/mesh/RadioLibInterface.cpp#L962-L999) still matter for real devices.

### Host check against firmware sources

The [host check](scripts/check_ef27_queue.py) compiles the pinned [opaque relay and cache methods](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L30-L100) and [queue implementation](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/MeshPacketQueue.cpp#L17-L91). It supplies a packet already classified as unreadable to an unlicensed forwarding client in ALL mode. Packet allocation, the router-to-radio handoff and radio service are test doubles. The [broadcast ACK flag](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L621-L623) is cleared before [priority assignment](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L666). There are no delayed-mode entries.

* A neighbor's duplicate left one copy in the queue. An origin repeat admitted another copy while the first was still queued.
* After 31 different intervening IDs, the neighbor's duplicate was still rejected. After 32, it was eligible again. Even a packet rejected from a full queue can advance that cache because the lookup and insertion precede admission.
* Under an intentionally extreme workload, one priority-100 text arrived before every service opportunity for 10,000 iterations. All 10,000 went first. The unreadable broadcast stayed queued at priority 64. This demonstrates possible starvation. It contains no clock, RF, collision or arrival-rate model and gives no estimate of real waiting time.

Reproduce with Python 3, Git and a C++20 compiler in the simulator checkout. The script reads the pinned Git objects without modifying the firmware checkout.

```sh
git clone --branch ef27 https://github.com/efmesh/firmware.git ../ef27-firmware
python3 scripts/check_ef27_queue.py ../ef27-firmware
```

### Which independent simulators test the same behavior?

| Source inspected | Useful cross-check | Limit for this question |
| --- | --- | --- |
| [EF Mesh's original simulator](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/efsim/radio.py#L16-L22) | LoRa airtime and coverage by occupied zone | Its [zone traversal](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/efsim/radio.py#L74-L96) has no per-radio queue or private-channel cache. |
| [Meshtasticator discrete event](https://github.com/meshtastic/Meshtasticator/blob/45d090bc1d4ecc2cf9b998f33f6078f701e4e0eb/lib/discrete_event_sim.py#L182-L191) | Finishes in-flight work after traffic generation stops and reports [extra time separately](https://github.com/meshtastic/Meshtasticator/blob/45d090bc1d4ecc2cf9b998f33f6078f701e4e0eb/lib/discrete_event_sim.py#L216-L220). | A [single SimPy resource](https://github.com/meshtastic/Meshtasticator/blob/45d090bc1d4ecc2cf9b998f33f6078f701e4e0eb/lib/node.py#L224) serializes transmissions. Flooding checks [sequence counts](https://github.com/meshtastic/Meshtasticator/blob/45d090bc1d4ecc2cf9b998f33f6078f701e4e0eb/lib/node.py#L409-L423) [at transmit time](https://github.com/meshtastic/Meshtasticator/blob/45d090bc1d4ecc2cf9b998f33f6078f701e4e0eb/lib/node.py#L465-L472) without EF27's separate unreadable-channel policy. |
| [Meshtasticator interactive](https://github.com/meshtastic/Meshtasticator/blob/45d090bc1d4ecc2cf9b998f33f6078f701e4e0eb/lib/interactive.py#L544-L579) | Runs native firmware and forwards simulator envelopes with receiver RSSI and SNR. | With this EF27 build, [SimRadio tries decoding the sender's own channel packet](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/platform/portduino/SimRadio.cpp#L224-L260) before loopback. [The receiver restores encrypted bytes only for a specific envelope type](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/platform/portduino/SimRadio.cpp#L287-L313). Verify that a relay lacking the key actually sees an unreadable frame before using this path as evidence. |
| [Meshtastic Lab](https://github.com/the-Drunken-coder/meshtastic-lab/blob/bc267395df0d7c34c31c249d1c66e90d3890bff9/backend/app/models/scenario.py#L94-L124) | A small directed graph and a [hidden-terminal integration test](https://github.com/the-Drunken-coder/meshtastic-lab/blob/bc267395df0d7c34c31c249d1c66e90d3890bff9/backend/tests/integration/test_native_mesh.py#L204-L246) with native daemons. | [Its default firmware differs](https://github.com/the-Drunken-coder/meshtastic-lab/blob/bc267395df0d7c34c31c249d1c66e90d3890bff9/Dockerfile#L12-L15) and the scenario configures one common logical channel. Per-radio keys and the correct firmware build are essential here. |
| [suinly/meshsim](https://github.com/suinly/meshsim/blob/6582541fe8fa1cb8d1e47ce7c3251bbca0add873/app/simulator/ClientNode.ts#L10-L38) | Interactive example of SNR-dependent rebroadcast delays | Its [repeat check](https://github.com/suinly/meshsim/blob/6582541fe8fa1cb8d1e47ce7c3251bbca0add873/app/simulator/BaseNode.ts#L80-L88) counts matching packet IDs and its [busy checks have a retry ceiling](https://github.com/suinly/meshsim/blob/6582541fe8fa1cb8d1e47ce7c3251bbca0add873/app/simulator/CADTransmitter.ts#L113-L153). Neither models the EF27 opaque queue. |

At Meshtasticator revision `45d090b`, 46 tests passed across the six suites below, including [late delivery and draining later relays](https://github.com/meshtastic/Meshtasticator/blob/45d090bc1d4ecc2cf9b998f33f6078f701e4e0eb/tests/test_grace_period.py#L170-L198). Run from that checkout with its Python dependencies. The native simulators were source-reviewed only.

```sh
python3 -m unittest tests.test_grace_period tests.test_node tests.test_next_hop tests.test_reliability tests.test_phy tests.test_discrete_event_sim
```

## What to measure next

To check actual timing, log the same message ID on an EF27 sender, two relays missing the group key and a recipient. Repeat with the relays added to the group. Record ingress classification, queue admission and removal, reception interrupts, busy checks, transmission and the recipient's first decode. Compare these under controlled RF isolation with the same offered traffic. End-to-end times alone cannot distinguish an extra relay from repeated timer resets.

Record timestamps and anonymous per-run packet IDs with priority, queue depth, duplicate decisions, retry cause and cache turnover. No text, channel keys or precise attendee positions are needed. Compare the distributions of first delivery, service delay, copies transmitted, cancellation share and local meter readings together.
