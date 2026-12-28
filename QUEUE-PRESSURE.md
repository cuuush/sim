# Would a group message really take 47 minutes?

**The 47-minute mark is the last rebroadcast in the archived run.** In this [five-camp example](https://github.com/cuuush/sim/tree/c8656714e4cfe7ea71da0a2973c7022f487a477e) all four friends got the message within 64 seconds. Two other copies were still queued when the last transmission ended. They were both evicted without transmitting, the last at 67 minutes.

![A linear time plot for the gate send. All friends receive the message by 63.39 seconds, and the number of distinct receiving radios stops increasing at 6 minutes 50 seconds. The last of 811 transmissions ends at 47 minutes 10 seconds.](charts/gate-timeline.svg)

[All 90 simulated results](out/receivers/group-pressure.csv) · [Experiment](scripts/group_pressure.mjs) · [Original routing audit](QUEUE-AUDIT.md) · [Build the chart](scripts/gate_timeline.mjs)

The [updated replay](#what-changed-in-the-replay) reruns the original crowd after two radio timing fixes. The [current web example](FIRMWARE.md#current-ten-camp-example) uses ten camp clients, a different squad distribution and independent backoffs.

## Where the time went

* The simulated friends received their first copies at 6.21, 6.97, 42.55 and 63.39 seconds. These times come from receiver events. The sender of a real group message has no per-person delivery receipt.
* A radio wave crosses 3 km in about 10 microseconds. The original encoded frame takes roughly 0.22 seconds to transmit at this preset and size. Each new relay has to receive the frame, wait and transmit a fresh copy. A hop limit bounds the length of each route. Many radios can repeat the same hop.
* 405 transmissions started **after every other radio had already heard the frame**. Across the whole 2,830-second interval, at least one copy of this message was on air for 167.84 seconds, counting overlaps once. This is a union across the site. A single receiver hears only part of it. Other traffic continues in the gaps.
* At the instant of the request, 2,965 packet copies were already waiting across 505 radios. Of these, 2,870 were relays of traffic the forwarding radio could not read. In the last transmitting chain, Radio 010 waited 2,054 seconds while it sent 52 other packets, including 33 private direct message relays. [The full path and queue accounting](QUEUE-AUDIT.md#follow-one-message) show how a three-hop limit can coexist with this delay.

## Which assumptions matter?

We held the [afternoon gate layout](scripts/gate_fixture.mjs), 500 handhelds, five camp clients, sender, four friends and text fixed. Each row uses five network seeds (42–46). Each seed changes the background workload, group membership, handset assignment and contention draws. All runs follow the selected message until its last transmission, removal or pending retry has resolved. The ordinary player uses none of the experimental queue rules.

The table reports medians in seconds. **All four received** uses only runs that reached all four. The other columns use every run. The final column includes removals with no transmission. Five trials on one layout cannot establish festival-wide probabilities.

| Change from the MediumFast reference | All four reached | All four received (s) | Last TX (s) | Last event (s) |
|---|---:|---:|---:|---:|
| None | 5/5 | 27.96 | 3,556.09 | 4,968.54 |
| Stop new routine requests at Send | 5/5 | 10.71 | 301.08 | 301.08 |
| Stop new routine requests 110 s later | 5/5 | 27.96 | 431.81 | 431.81 |
| Let all radios read just the selected message | 2/5 | 4.22 | 77.34 | 77.34 |
| Let all radios read background group texts and private positions only | 5/5 | 3.87 | 115.48 | 115.48 |
| Combine the two readability changes | 4/5 | 3.61 | 12.53 | 12.53 |
| Cancel queued unreadable duplicates experimentally | 4/5 | 2.22 | 9.00 | 9.00 |
| Expand the unreadable packet history from 32 to 240 IDs experimentally | 5/5 | 27.96 | 4,104.51 | 4,408.86 |
| Subtract 4 dB from the timer's SNR input only | 5/5 | 30.57 | 4,717.66 | 4,717.66 |
| No background DM destinations have a known key | 5/5 | 33.40 | 3,481.65 | 3,481.65 |
| Disable phone broadcast retries | 5/5 | 13.69 | 5,120.60 | 6,742.49 |
| Allow half the handhelds to relay in expectation | 5/5 | 9.13 | 2,984.70 | 2,984.70 |
| Allow one quarter to relay in expectation | 5/5 | 6.47 | 1,126.39 | 1,126.39 |
| Disable routine squad participation | 5/5 | 2.45 | 153.32 | 153.32 |
| Disable routine texts and DMs | 5/5 | 11.95 | 557.90 | 557.90 |
| Also disable private position reports | 5/5 | 3.29 | 58.84 | 58.84 |
| Reduce handheld power from 20 to 14 dBm | 4/5 | 308.25 | 3,431.94 | 3,431.94 |
| Reduce handheld power from 20 to 8 dBm | 4/5 | 29.72 | 2,138.33 | 4,304.22 |

**The cleanest comparison is stopping new requests after 110 seconds.** The queue snapshot at Send and every selected transmission and removal completed before that point match the reference. By then, every friend had received the message in all five runs. Queued packets, replies, retries and forwarding remain active. Stopping only new routine requests cut the median last transmission from 59.3 to 7.2 minutes. Stopping at Send still left a median of five minutes to drain this message. Both existing backlog and continued demand matter.

**Who can read the background traffic matters even with the same chat demand.** Making background group texts and private fixes readable kept the selected text private and retained DM handling. The median number of copies waiting across the site at Send fell from 1,108 to 79 packets. This comparison keeps the routine text schedule fixed. Changed congestion can change the automatic position schedule, packet priorities, duplicate handling, retries and subsequent random draws. Keep group keys private. This experiment isolates how readability changes relay decisions. Disabling squad participation is a broader change that also reduces demand.

**Fewer transmissions don't guarantee an earlier finish.** The larger history reduced the five-run total from 3,211 to 2,420 transmissions of this message. Transmissions admitted after an ID fell out of history fell from 1,192 to 251. The median last transmission still rose. Dropping background DMs also failed to clear the long waits, even though they accounted for 225 of 302 intervening sends at the five worst-waiting successful relays. That count deliberately selects one extreme relay per run. Lowering power changes both interference and reach. Neither lower-power setting reached all friends every time.

**Avoid optimizing the last transmission alone.** In the five reference runs 1,829 forwards began after five minutes and 36 radios first heard a frame that late, counting each radio once per run. No intended recipient first received it that late. Some alternative settings did cause very late friend deliveries or misses. Evaluate how many friends get a message within a useful interval, how many never get it and how much extra channel use their message creates.

## Check against firmware

The [EF27 build](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/BUILD.md) is a draft for 2027. For comparison, the older reference build is [2.7.25.104df5f](https://github.com/meshtastic/firmware/commit/104df5f9e590119e99b289b8331e0ea59940514c). These two source revisions cannot establish what every attendee ran.

* **Older client.** [Duplicate filtering ran before decoding](https://github.com/meshtastic/firmware/blob/104df5f9e590119e99b289b8331e0ea59940514c/src/mesh/Router.cpp#L874-L883). [A repeated relay](https://github.com/meshtastic/firmware/blob/104df5f9e590119e99b289b8331e0ea59940514c/src/mesh/NextHopRouter.cpp#L37-L83) could trigger [cancellation of a waiting CLIENT copy](https://github.com/meshtastic/firmware/blob/104df5f9e590119e99b289b8331e0ea59940514c/src/mesh/FloodingRouter.cpp#L119-L145). Exceptions included origin retries, explicit next hops and fallback. This helps explain why the older observer can report many cancellations. It cannot identify the contents of its canceled queue entries.
* **EF27.** [An unreadable frame leaves the receive path before ordinary duplicate cancellation](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L1966-L1996). [Its separate history](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L30-L100) can prevent a **new** relay while an **existing** copy stays queued. Origin transmissions have an exception. A sender and ID can become eligible again after 32 other insertions. [The upstream fix](https://github.com/meshtastic/firmware/pull/11522) describes 23 repeats on a radio **before** that cache existed and explicitly flags turnover under load. [The private DM routing issue](https://github.com/meshtastic/firmware/issues/12635) also describes the cost of flooding.
* **Radio service.** At MediumFast a normal client draws up to 4.336 s of [weighted relay delay](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L883-L947) per attempt, before checking the channel. [Receive interrupts and busy checks](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.cpp#L612-L710) can trigger new draws. The [60-second watchdog](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.cpp#L155-L192) concerns a transmission already in progress. It cannot age out a packet awaiting service. [Issue 12435](https://github.com/meshtastic/firmware/issues/12435) reports a 237 s stall on a different delayed role and build. [Issue 12816](https://github.com/meshtastic/firmware/issues/12816) tests a proposed change on a simulated 60-node LongFast mesh with different forwarding rules. Neither establishes 47-minute waits on these cards.

### Replaying the real queue implementation

The [trace writer](scripts/gate_queue_trace.mjs) tags each attempted copy, including every copy of the same message. The [host test](scripts/check_ef27_queue.py) compiles the pinned EF27 queue and opaque relay functions. The [replay](scripts/gate_queue_replay.cpp) supplies the sequence of offers, cancellation requests and service opportunities across 505 independent queues. For unreadable traffic it reconstructs the incoming hop count and broadcast or DM header, then checks that the firmware offers the copy at the expected priority. The queue chooses the packet to transmit or evict.

| Seed 42, all traffic including warm-up | Copies |
|---|---:|
| Queue offers | 251,625 |
| Of those, unreadable relays | 194,010 |
| Rejected on arrival | 64,284 |
| Evicted after admission | 29,441 |
| Removed on request, including superseded copies | 59,677 |
| Transmissions started | 91,772 |
| Background packets still queued at the end | 6,451 |

**The C++ queue reproduced every outcome and the exact copy served each time.** The last five rows sum to all offers. The replay stops at the simulator's next ten-second checkpoint after the selected message clears. Only unrelated traffic remains. This rules out a queue-ordering mismatch on this input. The host supplies readable priorities, a simplified router-to-radio handoff and unlimited allocation. It cannot catch receptions or offers the simulator omitted, decide whether a cancellation should have been requested or validate the times between service opportunities.

## What changed in the replay?

A regression check expected the five-client example to end at 2,830.28 seconds. Replaying that fixture with the current code produced a different answer. We reran the archived simulator and verified that its radio loss matrix and original sender matched the current fixture. The archived code reproduced the published 811 transmissions. The version before the [movement audit](DYNAMICS.md) already produced 676.

The first difference came during the warm-up. One radio had already acquired a packet when it would have checked for a clear channel. [The updated timing](https://github.com/cuuush/sim/commit/14fb39f) restarts that transmit timer if reception finishes during the proposed scan. Another change removes a waiting acknowledgment when a radio hears the corresponding receipt. Temporarily reverting both rules in an isolated comparison restored the first 35,000 queue decisions, the 811 transmissions and the archived final time. The web simulator retains both corrections.

| EF27 five-client replay | Last friend reached | TX for this message | Last TX ended | All queue offers |
| --- | ---: | ---: | ---: | ---: |
| Archived timing | 63.39 s | 811 | 2,830.28 s | 251,625 |
| Updated timing | 106.65 s | 676 | 4,289.27 s | 464,446 |

The pinned C++ queue matched each replay when given the corresponding sequence of offers, removals and service opportunities. The updated replay ran longer, exposing it to more background requests. These totals cover different lengths of time. The comparison establishes how sensitive one message can be to competing traffic. It does not establish a typical festival delay.

## What remains uncertain?

1. **Background demand and adoption.** The model's [routine mix](web/traffic-mix.mjs) gives each user 0.25 shared texts and 0.15 DMs per hour, plus 0.4 private texts for an assumed 65% of users. That is 330 expected requests per hour across 500 radios. It assumes every active squad user has enabled private positions. The [shipped example channel](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L18-L25) starts with positions disabled. Private sharing, known contacts and the proportion of relay-capable clients are unmeasured. A single radio can count only the messages it receives and understands.
2. **RF and scheduling.** The static gate snapshot freezes shadowing, crowd geometry and carry positions throughout the wait. The model turns simulated link power into SNR, approximates channel sensing and schedules interrupts from simulated readouts. The [observer timer check](scripts/observer_timers.py) compares the expected backoff from recorded SNR with the estimate from received power. Run it on a local, read-only backup. The samples include successfully logged frames only and may overlap. The −4 dB sensitivity test changes only the timer input and leaves RF eligibility intact. Calibration still requires actual devices. The 14 and 8 dBm cases instead reduce the power of every handheld transmission, affecting both reach and interference.
3. **Independent validation.** [Other simulators](QUEUE-AUDIT.md#which-independent-simulators-test-the-same-behavior) cover parts of this problem. I found no matched measurement of several hundred EF27 clients using private channels. The historical meter readings and the [400-radio comparison](OCCUPANCY.md) come from different populations and time windows. Forcing one utilization percentage would leave delivery, cancellations and queue ages untested.

### The hardware experiment that would decide this

Use the intended T1000-E and X1 builds, with the same sensor positions, roles, power, hop limit and encoded frame length. Alternate equal-size test messages over a shared channel and a small private channel. Give one instrumented CLIENT the group key and leave another without it. Swap their key assignments halfway through. Record anonymous per-copy IDs, queue admission time, priority, first time at the front, receive interrupts, redraws, busy scans, TX start or removal and each friend's first reception. Compare at least one busy site and one quiet site, with routine traffic continuing and then stopped. Keep unresolved entries visible when logging ends.

The deciding observation is whether unreadable copies stay queued through duplicates **and** how many sends a client actually completes in the interval. If real clients clear queues quickly under the same measured input, investigate receive locking, interrupt frequency and channel-sensing assumptions before changing hop limits or recommending additional relays.

## Reproduce

Use Node 24 and the repository's site data. The C++ check also needs Python 3, Git, a C++20 compiler and the [EF27 checkout](QUEUE-AUDIT.md#host-check-against-firmware-sources). Synthetic experiments need no monitor backup.

```sh
# Archived chart, table and host replay
archive=$(mktemp -d)
git archive c8656714e4cfe7ea71da0a2973c7022f487a477e web scripts | tar -x -C "$archive"
node "$archive/scripts/group_pressure.mjs" 42 43 44 45 46 > group-pressure.csv
cmp group-pressure.csv out/receivers/group-pressure.csv
node "$archive/scripts/gate_timeline.mjs" > gate-timeline.svg
python3 "$archive/scripts/check_ef27_queue.py" ../ef27-firmware --gate

# Current host replay of the same five-client setup
python3 scripts/check_ef27_queue.py ../ef27-firmware --gate
npm test
```

CSV times are seconds from Send unless a duration is specified. `oldest_at_request_s` is time since queue admission. `last_friend_s` is the latest first arrival among those reached, so check `reached` before comparing it. `first_decodes` counts distinct other radios that received an intact frame, including nonmembers. `slowest_sent_relay` uses one-based radio numbers. `max_wait_s` and `first_head_s` measure time from admission to service and first reaching the front for that same copy. `admitted_ahead` counts new admissions ahead of it. `intervening_tx` counts actual sends on that radio while it waited. A rejected, evicted or canceled copy can never be the slowest **sent** copy.
