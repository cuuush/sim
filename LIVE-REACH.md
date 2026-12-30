# How congestion changes broadcast reach

**Tap a sender, then open By area.** Compare the radios reached with traffic and on a quiet channel. In five afternoon layouts at Sherwood Court, the quiet test reached 498 or 499 other handhelds. With the default background traffic, the same broadcasts reached **226 to 489**. The stage meter stayed between 36% and 40% across those five sends.

A single local percentage cannot predict delivery. For example, the sender in the most successful run had no queued copies and transmitted after 164 ms. The sender in the least successful run transmitted after 186 ms. Both reached the air quickly. The difference arose farther along the paths.

[All 30 results](out/receivers/live-reach.csv) · [Reproduce the audit](scripts/live_reach_audit.mjs) · [Receiver assumptions](RECEIVER-EVIDENCE.md)

## What tapping a radio tests

- **Before the first visit to Network load**, the ordinary map includes a minute of warm-up and 130 seconds of simulated activity before requesting a packet. It uses your configured traffic. **Propagation only** explicitly removes unrelated activity.
- **After opening Network load**, closing the panel leaves its clock, queues, movement and graph intact. Tap a radio to forecast one send from the latest completed second. If a slider edit has already been scheduled ahead of the display, the forecast advances to that edit. The preview shows the request time. Pause before leaving the panel to hold a moment fixed.
- **Transmit** takes a new reading if time or the pending inputs have changed. **Replay** keeps the original exchange. A test runs independently so tapping around cannot create additional congestion in the live session. Later slider changes apply to the next test.
- **Refresh, reset, a new scenario or a change of radio setup** starts a new experiment. Rate, mix, Walk and Hold walk adjust a running experiment. Pausing playback or hiding the browser tab holds the live clock. Scenario scripts have their own timeline. The reverse survey of many incoming DMs is a quiet RF comparison. Settings comparisons use fresh, matched traffic for both setups.

The [packet engine](web/network.mjs) reconstructs the event queue from the original layout, traffic seed and the second when each edit took effect. Changing the selected radio or message recipients cannot change earlier squad traffic. The forecast includes in-flight signals, local channel access, pending copies, timer restarts, duplicate memory, learned DM routes and acknowledgments. It continues generating traffic at the selected rate while the test packet makes its way through the mesh. A queued copy can outlast the graph window. The test follows it until it transmits or leaves the queue.

The colored reach markers come from actual simulated decodes. The shaded field illustrates **direct signal strength** for a reference receiver. It can finish drawing later. The engine applies each receiver's threshold, shadowing, motion and overlapping traffic separately. Hearing a private frame does not grant permission to read it. Group delivery counts only the intended friends.

## Same history, different future

For Node 79 in seed 42, we made three copies of the same experiment at 2:10. The sender had a 36.93% channel reading and nothing waiting. Across the mesh, 3,406 packet copies were waiting. In all three tests the first transmission started after 215 ms and reached 83 handhelds directly.

| Routine demand from that moment | Other texts during follow-up | Reached out of 499 | Last transmission ended |
| --- | ---: | ---: | ---: |
| Stop new texts | 0 | 309 | 68.70 s |
| Continue at 400 per hour | 3 | 309 | 27.26 s |
| Increase to 2,400 per hour | 92 | 248 | 146.73 s |

Follow-up counts cover whole seconds through completion. Longer runs allow more requests. Last transmission includes late relays and can follow the final delivery. Stopping texts leaves automatic reports and previous queues in place. A change in contention can reorder transmissions and help some routes while hurting others. Across the five layouts, raising the rate at the request improved delivery in three and reduced it in two. Use several sends before choosing a setting.

## Where did the message get lost?

We used **50,000 people, 500 handhelds, 10 camp radios, Medium Turbo, three relay hops and EF27 without experimental patches**. Each seed used the handheld nearest the front of Sherwood Court, a standing afternoon crowd and a 60-byte public packet. The routine rate was 400 texts per hour across the fleet. For each matched pair, all radios, obstructions and powers stayed in place.

| Seed | Sender | Sender meter | Stage meter | Direct | Total with traffic | Quiet |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 42 | 79 | 36.9% | 37.1% | 83 | 309 | 498 |
| 43 | 87 | 34.7% | 37.6% | 78 | 302 | 499 |
| 44 | 92 | 35.1% | 38.0% | 90 | 282 | 499 |
| 45 | 66 | 28.5% | 39.7% | 86 | 489 | 499 |
| 46 | 86 | 28.9% | 36.3% | 62 | 226 | 499 |

The five loaded broadcasts reached **1,608 of 2,495** possible recipients. Of the 887 misses, 819 had no copy above sensitivity, 45 had a receiver locked to another packet on their best copy, and 23 lost that copy to interference. None of these five test messages lost a copy to a full queue. The mesh still dropped copies of *other* messages.

**Too weak can be an indirect result of congestion.** The quiet tests averaged 37.6 relay transmissions per broadcast. Loaded tests averaged 13.2. When a useful intermediate radio fails to decode, defers or cancels, a distant receiver may hear only weaker copies. The best copy at the destination cannot tell us which upstream change would have rescued the path.

## What to check in Network load

Compare **Queues** and **Drops** as well as Airtime. We changed the rate one minute before sending, with everything else held fixed within each pair. Raising it from zero to 2,400 routine texts per hour moved the average Sherwood meter from 36.7% to 39.0%. Meanwhile the average number of queued copies across the mesh rose from 2,271 to 5,592. Cumulative queue drops since the live clock began rose from 19 to 922. A dropped copy can be a relay of an already delivered message.

The passive stage receiver averaged **37.74% on the firmware meter**, **41.40% over an exact minute of completed reads** and **49.44% detectable airtime** in the baseline tests. The first two credit the same decoded packets and eligible payload failures. EF27 [ages six ten-second buckets](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/airtime.cpp#L119-L125) on each radio's own clock. The oldest bucket disappears in one step. The dashed line uses the last 60 completed seconds. Detectable airtime counts overlapping in-range signals once, even when a receiver cannot read them. Weak signals can interfere without independently earning meter credit.

## How far to trust this result

All **25 loaded forecasts** matched a second run with the packet injected directly into the running network. The audit checks transmitters, hops, exact start and end times, attempts, recipient counts and queue outcomes. The [regression tests](simtests/live-forecast.test.mjs) also exercise private broadcasts, DMs, route discovery, a stopped walk, audience changes and sends beyond four minutes. This checks consistency between simulator paths. Both share the same radio model.

Five sends are far too few to establish a festival delivery probability. The simulator uses an estimated capture margin, a single decoder per radio and an above-sensitivity approximation for a busy-channel check. Real [LR11x0](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR11x0Interface.cpp) and [LR20x0](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR20x0Interface.cpp) scans depend on chip-specific detection and header state. The model lacks measurements of local interference, body orientations and actual GPS provisioning. One recorded radio cannot validate a whole festival. The next field check should place paired logging radios at the sender, a likely relay and a remote receiver, then compare time-synchronized queue, transmit, decode and duplicate counters.

Run `node scripts/live_reach_audit.mjs` for the full table or `node scripts/live_reach_audit.mjs 42` for the example. The five seeds vary radio placement and random activity together. Each rate comparison uses the same seed. The CSV labels **pause** for stopping new routine text requests, while the radio clock keeps advancing.
