# Reducing congestion at Electric Forest

**Keep three hops, preserve elevated camp relays and test smaller position packets first.** In this model GPS changes helped a quiet afternoon, but could not solve a rush of encrypted check-ins. Fewer forwarding handhelds made the biggest difference to a long-running queue. The same change could strand a less populated campground.

These are planning results for EF Mesh, independent of the organizers. The published [EF community settings](https://efmesh.com/docs/recommended-settings.html) and [camp guidance](https://efmesh.com/docs/camp-nodes.html) govern participation. The [EF27 draft](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/BUILD.md) and the 2026 community instructions have different defaults. Check which one is on the radio.

**[Follow-up firmware trials](EF27-TRIAL.md)** test two changes beyond provisioning, including staggered adoption and a case where suppressing a relay breaks the only path.

## What I would configure

| Setting | Recommendation | Why |
|---|---|---|
| LoRa | US, MediumFast, frequency slot 0, EF channel bundle, 3 hops | Stay compatible with the published network. Changing the preset alone can isolate a radio. |
| Device | Client and rebroadcast ALL, including camp radios | Keep bridges available. EF27 resets Router and Router Late to Client on device configuration writes. |
| Location | Primary position off. Use a private squad with a unique key for people who need location sharing. Leave optional public location sharing off unless participating in a coordinated location project. | A second copy uses airtime. A position on a public channel is visible outside the group. |
| Position flags | Deselect all optional fields | A representative update falls from 59 to 42 bytes. At MediumFast that is 201 to 160 ms for each transmitted copy. The coordinates remain. |
| Base broadcast interval | 3,600 seconds | A starting interval, with congestion scaling, stationary logic and movement updates. It does not guarantee a fresh dot once per hour. |
| Smart Position | On. Use the guide's 100 m and 30 s with stock firmware. For the EF27 trial keep 200 m and 300 s. | The EF27 event build enforces at least 300 s for smart movement triggers. Try 400 m and 900 s only if groups accept staler positions. |
| GPS sampling | The stock guide uses 30 s. Our EF27 runs use 120 s. | Sampling provides a local fix. It can trigger a movement update but does not itself require a packet every time. |
| Other automatic traffic | Leave unneeded over-air device telemetry, environmental reports and Store & Forward off. Keep the organizer's channel settings. | Periodic telemetry was already off in the control. No modeled savings are credited for disabling it. |

**For organizers building EF27.** In the [fresh profile](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L1-L52), the trial changes `USERPREFS_CONFIG_POSITION_BROADCAST_INTERVAL` from 900 to 3600 and `USERPREFS_CHANNEL_2_PRECISION` from 19 to 0 for forest-chat. If coarse positions support the crowd estimate, let attendees opt back in to sharing on forest-chat and explain the privacy tradeoff. Set `position.position_flags` to 0 during provisioning. [The default flags are initialized in code](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NodeDB.cpp#L1434-L1438). Read back values after reboot, since [upgrades can retain settings](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NodeDB.cpp#L2945-L2963). Keep private keys out of any shared firmware or QR.

EF27 can transmit a [second location on its own schedule](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L418-L468). Turning off only the squad's location can make forest-chat the primary location destination. To stop automatic position broadcasts, turn position sharing off on **every** channel. Keeping the GPS receiver on is a separate choice. A [fresh hardware fix](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/gps/GPS.cpp#L1717-L1731) can still call [the movement check](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L823-L875) with the Smart switch off. In the EF27 walk tests that switch alone produced identical results.

## What changed in the tests

The **radio meter** estimates utilization as reported by handheld firmware. **Busy** measures time with at least one detectable RF signal, including overlaps. **Within 30 s** counts intended group recipients who had their first readable copy by then, starting when the sender requested the message. An unsent message contributes four misses. **All four** requires the entire group to have received it by 30 s. **By end** includes a further minute after new traffic stops. These are synthetic tests. The 30-second target is our check-in criterion, separate from the [firmware's automatic traffic thresholds](OCCUPANCY.md).

### Afternoon with 500 handhelds and five camp radios

| Change from EF27 | Radio meter | Busy | Within 30 s | All four | By end |
|---|---:|---:|---:|---:|---:|
| Reference | 41.4% | 54.5% | 82.6% | 58.9% | 96.1% |
| Position flags off only | 39.6% | 51.8% | 82.9% | 55.8% | 97.4% |
| One-hour base only | 38.7% | 49.8% | 87.9% | 72.6% | 97.4% |
| Forest-chat GPS off only | 41.1% | 54.0% | 80.5% | 52.6% | 94.2% |
| All three changes, called squad GPS below | 37.5% | 48.1% | 89.2% | 73.7% | 98.7% |
| All channel GPS off | 35.7% | 44.8% | 92.1% | 79.5% | 99.7% |
| Squad GPS and about half the handhelds forwarding | 30.2% | 37.3% | 94.5% | 87.4% | 100% |

The squad GPS change improved timely delivery in all five runs, from 314 to 339 of 380 total recipient opportunities. It also reduced the mean number of distinct sender–friend pairs with a private location update received within 30 s from 31 to 15 per ten minutes. In the reference, 41 of 42 DMs arrived and 29 returned an ACK. With squad GPS, 42 arrived and 25 returned an ACK. A missing ACK does not establish that a DM was lost.

### What the shorter tests missed

We ran the same stationary afternoon workload through the continuous engine for two hours per setup on three seeds. These are **second-hour** means. Ranch and GA are passive local RF listeners. Waiting copies and full queues cover the entire network, sampled once per second.

| Setup | Ranch busy | GA busy | Mean queued copies | Mean full radios | Relay copies dropped per hour |
|---|---:|---:|---:|---:|---:|
| EF27 reference | 56.0% | 65.5% | 5,669 | 187 | 75,428 |
| Squad GPS | 55.3% | 61.5% | 5,503 | 175 | 66,354 |
| Squad GPS, about 50% forwarding | 29.7% | 32.5% | 166 | 0.05 | 7.3 |
| Squad GPS, about 20% forwarding | 16.3% | 23.3% | 36 | 0 | 0 |

The meter can flatten while queues fill. Even with squad GPS the mean outstanding copies rose from 3,024 in hour one to 5,503 in hour two. A queue contains separate relay copies and originals. A dropped relay does not imply a missed message. None of these sessions recorded a text dropped before first transmission. These sessions measure pressure only, with the normal hourly adaptation of routine hops. The separate timed runs measure delivery.

### Why I would not prescribe a mute percentage

A `CLIENT_MUTE` can originate, receive and acknowledge its own messages. It does not forward other people's traffic. [Meshtastic suggests this for redundant radios near stronger nodes](https://meshtastic.org/docs/configuration/tips/). EF's published recommendation is Client and ALL. Any departure needs coordination. The simulator draws a fixed random subset of forwarding handhelds and keeps all camp radios forwarding. It does not specifically pick co-located spares or model every role-specific behavior.

With 100 handhelds in Afternoon, a nominal 20% forwarding share reached 265/268 group recipients within 30 seconds with five camp radios. Removing those five reduced that to 161/268. Keeping all handhelds forwarding with the same squad GPS settings and no camp radios reached 249/268. At a 10% forwarding share without camp radios only 106/268 were reached. **Do not optimize for a 20% meter reading.** A disconnected network can look quiet.


## Changing stages at night

The **walk** sends ordinary short messages while stage audiences move for ten minutes. The **rush** adds 125 group broadcasts, each to four friends, spread across one minute starting at 2:00 during a four-minute walk. The table scores only the surge group messages in the rush. Both runs also include normal automatic packets and background chat.

| Setup | Walk meter | Walk within 30 s | Walk by end | Rush within 30 s | Rush all four within 30 s |
|---|---:|---:|---:|---:|---:|
| EF27 reference | 44.6% | 52.6% | 84.0% | 31.2% | 3.4% |
| Stock 2.8.4 Alpha with EF community GPS | 43.6% | 49.9% | 80.6% | 30.3% | 2.9% |
| EF27 squad GPS | 43.5% | 56.5% | 82.9% | 30.7% | 3.5% |
| Squad GPS with about half forwarding | 39.7% | 55.3% | 71.9% | 33.0% | 4.5% |
| Squad GPS with 400 m / 900 s smart thresholds | 43.5% | 60.3% | 87.1% | 30.9% | 3.4% |
| Those thresholds, about half forwarding | 39.4% | 66.3% | 83.2% | 32.8% | 3.4% |
| Those thresholds, MediumTurbo, everyone forwarding | 35.2% | 78.4% | 91.0% | 35.4% | 5.3% |
| All location sharing off, EF27 reference otherwise | 43.3% | 63.8% | 90.4% | 30.8% | 3.8% |

**GPS can use the capacity freed by another change.** During the walk the squad GPS scenario averaged 9.6 original private position starts across the fleet in ten minutes. After reducing forwarding to approximately half it started 187, while group delivery by the end fell from 82.9% to 71.9%. The 400 m / 900 s thresholds with everyone forwarding improved timely group delivery, but reduced distinct pairs with a timely private position from 13 to 5. Losing location freshness is a real cost. These tests start each handset with an independent position clock and an existing fix.

**Two hops helped some messages and hurt others.** With the 400 m / 900 s thresholds, changing from three to two hops improved walk group delivery within 30 seconds from 60.3% to 64.6%. But public recipient delivery by the end fell from 69.8% to 57.7% and the DM ACK count from 59 to 49 out of 76. In the small network with no camp relays, group delivery fell from 92.9% to 83.2%. The whole network had the same hop limit in these comparisons. Changing your own hop limit primarily changes traffic you originate.

### Which modem would I test?

**Try MediumTurbo on a separate coordinated test network first.** It halves airtime for the same frame and lost less sparse-network coverage here than the two fastest presets. The [US profile supports these choices](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L45-L123). Everyone, including camp clients, must use [compatible LoRa settings](https://meshtastic.org/docs/configuration/radio/lora/). Changing a logical channel alone does not create more RF capacity.

All rows below hold squad GPS at 200 m / 300 s, three hops and every client forwarding. The sparse column is 100 handhelds with no camp clients. The first airtime column is for **one 32-byte transmission** of “where u at”. The other percentages come from the simulations.

| Modem | Single TX | Walk meter | Walk within 30 s | Rush within 30 s | Sparse within 30 s |
|---|---:|---:|---:|---:|---:|
| MediumFast | 140 ms | 43.5% | 56.5% | 30.7% | 92.9% |
| MediumTurbo | 70 ms | 36.0% | 68.4% | 35.3% | 88.8% |
| ShortSlow | 75 ms | 34.7% | 62.9% | 34.7% | 89.2% |
| ShortFast | 40 ms | 27.2% | 68.5% | 35.6% | 82.8% |
| ShortTurbo | 20 ms | 18.7% | 70.7% | 38.8% | 77.6% |

Under identical squad GPS settings, MediumTurbo improved timely walk delivery in all five seeds, from 384/680 to 465/680 pooled. All 76 DMs arrived on each modem, but ACKs returned for 63 on MediumFast and 57 on MediumTurbo. With 400 m / 900 s movement thresholds instead, MediumTurbo reached 533/680 group recipients within 30 seconds. This latter comparison changes two things relative to the standard squad setup.

MediumTurbo costs an estimated [2.5–3.4 dB of receive sensitivity](web/receivers.mjs) on the two cards. Modems also change [how the base position interval scales](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Default.h#L119-L156). With 120 modeled online neighbors, EF27 stretches the 900 s base to about 113 minutes on MediumFast or 64 on MediumTurbo before other rules. ShortTurbo produced a walk meter below 20% alongside roughly 7,379 queued copies at minute ten. No tested setup delivered even 40% of rush recipients within 30 seconds. Agree on a physical meetup in advance. Avoid coordinated mass check-ins and immediate duplicate sends.

## Can firmware suppress the extra relays?

A radio can forward a private packet without reading its content. With the afternoon reference setup, such relays accounted for 94.1% of the radio time credited by the model, including private location packets. This is a fraction of credited time across radios. It is not the fraction of unique texts or the fraction of time a single antenna was busy.

- **Hearing a duplicate.** The [EF27 receive path](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L1966-L2000) diverts opaque traffic before ordinary duplicate handling. The [opaque relay gate](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L30-L99) skips a repeated forwarded copy but leaves an existing queued copy. Origin retries have a separate exception. A [readable matching ACK](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L412-L429) can cancel a queued DM. Private group broadcasts have no per-member ACKs.
- **Unknown Packet Threshold.** The module does not get those opaque packets in the two pinned builds. See [upstream issue 12431](https://github.com/meshtastic/firmware/issues/12431) and [proposed change 12547](https://github.com/meshtastic/firmware/pull/12547). A per-origin rate limit also addresses a different problem from hundreds of occasional senders. [Adaptive hop scaling](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L631-L651) applies to certain automatic broadcasts. It does not lower the hop budget for human chat.
- **LOCAL_ONLY.** This keeps readable messages eligible but blocks forwarding a foreign encrypted group broadcast. A channel-zero opaque DM needs a known user record for either endpoint at the relay. In a sensitivity test with every handheld on LOCAL_ONLY, five camp clients on ALL and every relay assumed to know a DM endpoint, the afternoon meter fell to 12.4% but group delivery by the end fell to 77.6%. With 90% LOCAL_ONLY during the walk, the two endpoint-knowledge assumptions produced 66.3% and 78.8% timely group delivery. These are scenarios, not bounds. Real handheld contact lists are finite. Do not use LOCAL_ONLY across the fleet.
- **KNOWN_ONLY and CORE_PORTNUMS_ONLY.** KNOWN_ONLY can additionally block unfamiliar senders and interfere with discovery. CORE_PORTNUMS_ONLY still permits opaque relays. Neither is a general solution. [Router role changes](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/AdminModule.cpp#L977-L983) do not solve this either. The event build resets Router and Router Late to Client.

The [host check](scripts/check_rebroadcast.py) compiled the actual relay and queue functions from EF27 `5741a58` and [upstream 2.8.4 Alpha](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/mesh/NextHopRouter.cpp#L30-L99). Each passed 1,152 combinations of role, rebroadcast mode, destination, channel, user records, remaining hops and next hop. Each accepted 108 combinations. A forwarded duplicate left the original queued in all accepted cases. These are code checks with synthetic records and an empty starting queue. They do not emulate the entire firmware, radio or phone.

## Field trial before a rollout

1. Start with the published setup. Record firmware revision and effective settings after reboot. Confirm two-way squad and DM delivery, then log the same sender–receiver pairs at Ranch, Sherwood, Tripolee, a wooded trail, GA and a remote camp. Include an obstructed link and one with a camp relay offline.
2. Test the squad GPS change alone. Next test the modem **or** selectively mute redundant devices with organizer approval. Keep elevated clients, trail links and isolated groups forwarding. Test groups separating after a set. A random half of handhelds was a sensitivity experiment, not an assignment rule.
3. Repeat the baseline between changes. Use separate matched blocks during quiet and moving periods. Log scheduled attempts and receiver-side timestamps with synchronized clocks and anonymous test IDs. Count delivery by 30 and 60 seconds, all intended friends reached, ACKs returned, age of the last usable fix, queue growth and loss of originals separately from relays. Record local channel utilization at several radios. Avoid collecting private texts, keys or precise locations.
4. Keep sessions running past an hour to observe adaptive behavior. Reject a change if distant pairs lose reliable access, location ages exceed the group's tolerance or queues keep growing. Have the original settings ready to restore. A remote observer alone [can miss the busier devices](OCCUPANCY.md#why-a-remote-report-can-look-quieter).

## Reproduction and limitations

**Seed dependence.** After four minutes the message generator uses the seed plus radio index. Adjacent seeds in this earlier comparison reuse many timing, audience and size draws on different radios. Within-layout comparisons remain paired. Treat the layouts as correlated. The [firmware follow-up](EF27-TRIAL.md) tests widely spaced seeds.

In the [simulator](https://cuuush.github.io/sim/), start with Afternoon, EF27, MediumFast, three hops, 500 handhelds and five camp clients. In **Network load → Settings**, choose **Check-ins** and **GPS 42 B · No flags**. Disable Forest-chat GPS. In Advanced set the base position interval to 3,600 seconds. **Relays** is the fraction of handhelds still forwarding. A setting of 50% approximates half on Client Mute. The offline LOCAL_ONLY study does not add an app setting. No defaults were changed.

- The study includes 765 timed runs including 35 repeated controls, plus 12 continuous sessions. The [main sweep](out/config-pressure.csv) uses five seeds, 42–46, with 50,000 attendees, the same crowd and parking seed, independently placed radios, a nominal 50/50 T1000-E and X1 mix, 20 dBm handhelds and five 24.5 dBm camp clients at 3 m. The [smaller fleet](out/config-small.csv) uses ten seeds, 42–51, with 100 handhelds and five or zero camp clients. The [modem sweep](out/config-modems.csv) repeats the squad GPS control for every mode and seed. The [summary](out/config-summary.csv) counts each repeated control once. All five afternoon control runs also reproduced the [previous Check-ins results](out/check-ins.csv).
- Afternoon expects 150 routine texts per hour. Walking and rush expect 330. Smaller fleets expect 66. The assumed split is 10% public, 60% encrypted group and 30% DM, with brief synthetic examples. Requests are random. For each seed and condition, the script checks that time, sender, recipient IDs, audience, payload length and surge membership match across settings. Contention, retries and automatic sends respond to the new settings. No user-supplied message data is published.
- We warm up for one minute, then simulate ten minutes for day, walk and small, or four minutes for rush. After scoring the load window we allow a minute for pending traffic. Late work can remain. Group scores pool 380 day, 680 walk, 2,500 surge and 268 small-fleet recipient opportunities per setup. Each five-person squad has four targets per request. The configured 50% forwarding share yielded 242–259 forwarding handhelds across the five 500-radio layouts. The 20% share yielded 86–106. In rush, DMs and public results describe background traffic. Times run from request to first readable reception. The 30-second measure includes misses in its denominator. Recipients on the same message are correlated.
- Meter figures average each run's median across handhelds of their median once-per-second firmware estimates. Busy figures average each run's median detectable fraction across handhelds. Queues count copies across all radios and include warm-up backlog. The [continuous test](out/config-long.csv) uses the same day workload across three seeds, 42–44, four settings and two hours each. Its [hourly summary](out/config-long-summary.csv) uses local passive listeners and second-by-second queue counts. There is no traffic cutoff between hours. Hourly comparisons check the number of new text requests in every second of the session.
- The model approximates RF, radio callbacks and battery-powered hardware. It omits GPS outages, changing key availability and actual contact lists. It assumes valid position fixes, known DM destination keys, shared readable ACKs, assigned five-person groups and 65% active squad users. It does not model a crowd of mixed presets, a simultaneous reboot or real human conversation. The 125-sender test is deliberately extreme. Queue lifetime and the measured-versus-modeled airtime gap remain open hardware questions. No threshold or loss was adjusted to fit an observer.

In the data, `ef` is the starting EF27 setup and `squad` is the three GPS changes. `sparse` adds the 400 m / 900 s smart thresholds. `optIn` applies those settings with precise sharing on 25% of active group users. `two`, `turbo`, `muteN` and `localN` also start from `sparse`. `muteN` and `localN` select an expected N percent of handhelds for a forwarding restriction. Camp clients always forward when eligible. `localAll` assumes known endpoints. `efMuteN` applies the change without GPS edits. `squadMT`, `squadSS`, `squadSF` and `squadST` use the original squad GPS thresholds. `guide` uses stock firmware with community GPS timing. `stockSparse` uses stock with 400 m / 900 s and 120 s GPS sampling. See the [case definitions](scripts/config_pressure.mjs) for each individual change.

Run from the repository root with Node 24, Python 3 and a C++ compiler for the optional firmware check. The latter expects local Git repositories containing the pinned commits.

```sh
node scripts/config_pressure.mjs 42 43 44 45 46 > out/config-pressure.csv
node scripts/config_pressure.mjs --small 42 43 44 45 46 47 48 49 50 51 > out/config-small.csv
node scripts/config_pressure.mjs --modems 42 43 44 45 46 > out/config-modems.csv
node scripts/config_pressure.mjs --small-modems 42 43 44 45 46 47 48 49 50 51 | tail -n +2 >> out/config-modems.csv
node scripts/config_long.mjs 42 43 44 > out/config-long.csv
python3 scripts/config_summary.py > out/config-summary.csv
python3 scripts/config_summary.py --long > out/config-long-summary.csv
python3 -B scripts/check_rebroadcast.py /path/to/ef27 --stock /path/to/stock
```
