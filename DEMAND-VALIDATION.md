# What drives simulated channel use?

**Private position sharing is a major uncertainty.** In a stationary 400-handheld test, changing who shares precise positions lowered the typical radio meter from 37.69% to 23.88% with the same text requests. Removing all texts while keeping position sharing left it at 37.87%. These synthetic runs measure sensitivity to assumptions. They cannot establish what festival attendees actually enabled.

## Check the assumptions before changing firmware

The [EF27 draft settings](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L11-L41) set position precision to zero on the event and sample squad channels and 19 bits on forest-chat. The [firmware](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/PositionPrecision.cpp#L25-L56) blocks positions on the sample squad key. [Device telemetry starts disabled](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NodeDB.cpp#L1591). The simulator assumes that 65% of handheld users actively use private groups and that all those users have provisioned their own keys and turned on precise sharing. Ask organizers how many have done both.

The [study](scripts/demand_validation.mjs) uses 50,000 afternoon attendees, 400 handhelds, five 3 m camp clients, MediumFast, three relay hops and per-radio backoff. Each of three layouts runs for ten minutes after one minute of warm-up. Check-ins requests 150 short texts per hour with an expected mix of 10% public, 60% private group and 30% DM. The three windows actually contain eight public, 34 group and 23 DM requests. Matched runs check the time, sender, size and recipient IDs of every request. Text rate and audience experiments change the requests deliberately.

| Change from Check-ins | Detectable airtime | Radio meter | Good reads/min | Repeats/min | Relays/min | Canceled/min |
|---|---:|---:|---:|---:|---:|---:|
| Check-ins | 48.44% | 37.69% | 116.83 | 110.53 | 2.36 | 1.68 |
| Only 25% of active group users share precise GPS | 42.01% | 33.42% | 109.26 | 103.46 | 2.05 | 1.96 |
| Add the private channel after forest-chat | 40.78% | 32.53% | 109.46 | 101.61 | 2.04 | 3.43 |
| Disable forest-chat GPS, keep private GPS | 48.74% | 37.83% | 116.58 | 111.56 | 2.37 | 0.93 |
| Compact GPS frames (48 bytes instead of 59) | 47.52% | 36.93% | 126.32 | 119.94 | 2.54 | 1.56 |
| No private GPS, keep forest-chat GPS | 28.94% | 23.88% | 86.14 | 81.21 | 1.53 | 1.94 |
| All GPS sharing off | 29.35% | 24.00% | 88.14 | 83.85 | 1.57 | 1.47 |
| Enable device telemetry | 48.78% | 37.63% | 117.29 | 110.57 | 2.41 | 1.82 |
| Disable app-requested broadcast retries | 48.72% | 37.85% | 116.28 | 109.94 | 2.37 | 1.68 |
| All T1000-E cards | 49.16% | 38.12% | 116.88 | 110.90 | 2.42 | 1.43 |
| No routine texts | 47.90% | 37.87% | 98.11 | 93.24 | 1.93 | 1.44 |
| No texts or GPS sharing | 5.40% | 3.90% | 7.72 | 5.50 | 0.17 | 1.60 |
| Experimental cancellation with at least two queued packets | 45.46% | 35.43% | 106.72 | 99.00 | 2.17 | 3.01 |
| Same experiment and no private GPS | 25.05% | 19.71% | 71.64 | 66.51 | 1.32 | 2.42 |

Each row averages three runs. Detectable airtime is the median handheld fraction of time with one or more detectable signals. The meter takes each handheld's median of 600 one-second readings, then the median across handhelds. The rates average all handhelds. Repeats are successful physical reads of previously seen packets, including unreadable payloads. Cancellations count duplicate-triggered withdrawals. The [two-witness experiment](scripts/ef_airtime.mjs) also requests the fresh GPS gate, which has no moving devices to act on here.

Across Check-ins runs, handhelds started 55 precise and 65 coarse position broadcasts. Including relays, precise GPS traffic accounted for **51.72% of credited milliseconds** and coarse GPS for 3.78%. Credits count the sends and reads completed during each window, including late copies from warm-up. Relays carrying unreadable packets of all kinds contributed 89.46% of the total. These categories overlap. Making room for one source can let other traffic through. With no texts, private GPS starts rose to 70. Removing private GPS also changes how forest-chat updates are scheduled because the coarse channel can become the main position channel.

The three Check-ins meters ranged from 36.88% to 38.57%. Without private GPS they ranged from 21.73% to 27.17%. Small differences between rows can reverse on a different layout. For example, turning telemetry on lowered the meter on one seed and raised it on the others. Compare the [individual runs](out/demand-validation.csv) before recommending changes. These short tests do not measure hourly hop adaptation.

See the [duplicate cancellation comparison](CHANNEL-USE.md#why-an-earlier-network-can-look-much-quieter) for the separate one-repeat diagnostic.

## Why channel order matters

EF27 [sends on the highest-precision channel](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L377-L466), but [tests for movement on the first enabled position channel](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L575-L615). With a 32-bit private channel first, the firmware always treats the position as outside a coarse cell. With 19-bit forest-chat first, an unchanged cell brings the minimum periodic interval up to 6 hours 6 minutes. Even then, the private channel still gets the primary transmission. A secondary forest-chat copy has its own 15-minute minimum and 30-minute keepalive.

Adding the private channel after forest-chat reduced private starts from 55 to 13 across the three runs. The private GPS share of credited time dropped from 51.72% to 18.52%. Coarse starts rose from 65 to 147. Check the actual channel order before attributing load to every private group. Walking and GPS jitter can change the coarse cell. The [position clocks](web/position.mjs) here start with a valid stationary fix and randomized prior send times, without boot traffic or GPS jitter.

## How many radios count as online?

[EF27](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Default.h#L119-L158) scales the periodic interval according to the [number of recent entries](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NodeDB.cpp#L3899-L3912) in the radio's node database. The two-hour history can include relayed senders. The simulator estimates that count from initially viable direct links, capped at 120 on these cards. This can overestimate the count on a freshly started device or underestimate it after hours at the festival.

The script prints a separate estimate of expected private updates before the channel-use gate. At MediumFast in event mode, 40 online nodes give a 900-second interval and 120 give 6,798 seconds. The direct-link estimate gives 48.32, 47.42 and 47.13 private updates per ten minutes across the three layouts. If all handhelds had 120 online entries, each layout would average 22.95. These are expectations from the clocks alone. The packet runs keep the direct-link estimate throughout. Recording the actual online count alongside utilization would test this assumption.

## Comparing with a field radio

1. Record the local radio's hardware, firmware, role, placement, uptime and modem. Compare local readings with the same kind of meter. For Check-ins, the mean simulated meter at the passive GA listener was 37.40% while detectable airtime was 54.51%. Remote telemetry is [selectively transmitted](OCCUPANCY.md#why-a-remote-report-can-look-quieter).
2. Use intervals with monotonic uptime and counters. Compare changes in good RX, bad RX, TX, relayed and canceled counts per minute. [DeviceTelemetry](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/Telemetry/DeviceTelemetry.cpp#L145-L166) includes bad reads in total RX. Subtract them once to obtain good RX. The router's duplicate counter can differ from a physical repeat count, especially across [firmware revisions](QUEUE-PRESSURE.md).
3. Separate packet duration from frequency. Across the simulated handhelds, Check-ins averaged 116.83 good reads, 15.93 bad reads and 2.38 sends per minute. At about 174 credited milliseconds per event and roughly 55 seconds of retained history, that implies about 36% utilization. The actual mean of all handheld meter samples was 36.03%. The [six-bucket meter](web/radio-time.mjs) varies with radio uptime and traffic bursts.
4. Check several counters together before treating any percentage as a match. The two-witness experiment without private GPS has a meter near 20%, but still averages over 66 repeats per minute and only 1.32 relays. A single receiver cannot determine how often people send private messages or GPS fixes across the festival.

## Can an unheard camp radio change the test?

Yes, in the old simulation. A single random sequence supplied the backoff slots for every transmitter. A beacon too far away to hear could take the next random number and change which nearby radio forwarded a message. That added noise to a paired comparison in either direction.

The [regression test](simtests/demand-audit.test.mjs) puts ten handhelds in a chain. Each hears up to three neighbors on each side. One public message goes out at 130 seconds with one relay hop allowed. GPS and routine texts are off. **All links to and between camp radios have infinite loss.** At seed 0 an extra camp radio sends NodeInfo just before the test.

| Backoff model | Five isolated beacons | Ten isolated beacons |
|---|---:|---:|
| Shared sequence | 5 of 9 received | 6 of 9 received |
| Per radio | 6 of 9 received | 6 of 9 received |

With `independentBackoff: true`, [the packet engine](web/network.mjs) keys each stream by simulation seed, simulated RF channel instance and stable radio ID. The complete handheld transmission sequence now matches across the two layouts. Public, private and direct traffic on one radio still compete for its queue and timers. A radio that actually hears another transmission can still change its delay. Omit the flag to use the historical shared sequence.

## Matched traffic

The moving test uses 40 handhelds, 5,000 people, five or ten camp clients and 330 short texts per hour. It crosses the four-minute traffic generator boundary. All eight combinations of camp count, fresh GPS gate and two-witness cancellation receive the same 54 text requests, including identical timestamps, senders, recipients and sizes. This small fleet checks software behavior.

- In the first ten minutes, continuous and timed runs match on each transmission start and end, text delivery, DM acknowledgment and private position delivery. The test checks queue totals and passive radio meters in every area each second and local busy readings within 0.00001 percentage points. It also requires the fresh GPS gate to change the trace. Continuous offline studies previously ignored that flag.
- A separate test injects a public message, private group message and DM at 130 seconds in independent sessions. With matching settings and audience, map and Live agree on the resulting request transmissions and delivery counts. A map replay begins with fresh state. The live engine test injects into the running queues through the test API.
- At the time limit, stop comparing the traces. Timed stops new demand and allows one minute for outstanding work. [The camp study](scripts/camp_audit.mjs) runs ordinary traffic for 30 more seconds so even the last request gets its full 30-second delivery window under load. A timely position counts from creation of the message. The GPS sample itself can be older.

## What five more sites change

The five paired festival layouts retain all 50,000 attendee positions, the same 500 handhelds and the original five camp locations. All 50 sampled sites lie inside modeled camp boundaries and outside parked vehicles and structure footprints. Location still matters. Of the first 25 sites, two landed east of map x = 1300. Of the 25 added sites, five landed there, including all four Good Life sites. No site landed in Back 40. This tests random additions and cannot determine the value of a dedicated mast in either neighborhood.

Walking follows broad routes without individual obstacle avoidance. At second 600 in layout 73171, 771 attendees including ten radio carriers overlap modeled structure footprints in the all-walk stress case. With gradual movement the counts are 131 and one. Some footprints are accessible tents or vendors. These counts describe the modeled geometry. Radio links use minute snapshots, passive listeners use 15-second snapshots and GPS samples interpolate along the minute waypoints.

## Reproduce

Run from the repository root with Node 24.

```sh
node --test --test-isolation=none simtests/demand-audit.test.mjs
node scripts/demand_validation.mjs > out/demand-validation.csv
```
