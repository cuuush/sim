# Why so many relays?

**At Sherwood Court, relays accounted for 99% of the signal time we added up. The afternoon radio meter read 37.4% channel use.** A group of five can create a lot of extra traffic because nearby radios can forward a message without knowing the group key. Private location updates travel the same way.

In **Network load**, select **Mix** and tap **Channel use**. **Source** includes retries by the sender. **Relayed** counts packets sent by other radios. **No key** is the part of **Relayed** sent by radios that could not read the contents.

## Where the time went

We repeated the [Sherwood Court trial](SHERWOOD-RF.md) without injecting a test message. All 24 default runs reproduced the six background measurements from the minute before the broadcast. The listener stayed at Sherwood. The senders could be anywhere on the map.

| Message type | Afternoon meter | Of that, relayed | Night meter | Of that, relayed |
| --- | ---: | ---: | ---: | ---: |
| Group text | 9.37 s | 9.31 s | 9.89 s | 9.76 s |
| Private GPS | 8.78 s | 8.77 s | 7.53 s | 7.53 s |
| Direct message | 2.44 s | 2.42 s | 3.25 s | 3.19 s |
| Public text | 0.58 s | 0.53 s | 0.40 s | 0.34 s |
| Coarse GPS | 0.61 s | 0.58 s | 0.19 s | 0.19 s |
| Acknowledgments | 0.26 s | 0.26 s | 0.16 s | 0.12 s |
| Node information | 0.41 s | 0.34 s | 0.10 s | 0.09 s |
| Camp IDs and telemetry | 0.00 s | 0.00 s | 0.00 s | 0.00 s |
| **Total per 60 s** | **22.45 s** | **22.21 s** | **21.52 s** | **21.23 s** |

Values are means across 12 layouts per scene, rounded independently. A zero here can mean a transmission never registered at this listener. The afternoon relay total includes **20.49 seconds** from radios that lacked the key. The simulator follows each message from its source, even if the receiver cannot identify its type.

Three readings describe the same afternoon minute.

* The **radio meter** credited 22.45 seconds, or **37.4%**. A packet counts when reception finishes, including a failed payload check after a usable header. Relays supplied 98.95% of the credit.
* A signal exceeded the detection threshold for **48.3%** of the minute. This counts each instant once, including activity that never became a readable packet.
* Adding the duration of every detectable signal separately gave **36.32 seconds**. Relays contributed 36.02 seconds, or **99.18%** of this sum. Simultaneous transmissions count separately here. This is the denominator in “Relay share of signal time.”

## Why the slider can feel stuck

At 400 texts per hour across the festival, a new text arrives about once every nine seconds on average. The slider changes the rate for upcoming requests. The five-second counts show what actually happened. The [meter](CHANNEL-USE.md) carries older activity in six rotating ten-second buckets. **Stop** leaves the queues and automatic reports running.

With routine texts off from the start, the afternoon meter still averaged **36.0%**. Private GPS alone accounted for **33.2 percentage points**. With both routine texts and private GPS off, channel use fell to **4.0%**. Those are comparisons across separate runs. Stopping a running simulation’s text demand leaves a backlog.

<!-- relay -->

## Is the firmware really doing this?

For a five-person chat, the sender puts one group broadcast on the air. A nonmember can read the routing header. On EF27 a CLIENT with ALL forwarding can queue an eligible frame without reading its contents. [The receive path returns early](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L1966-L1999), before the ordinary duplicate cancellation used for readable messages.

[The separate history](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L30-L100) remembers 32 sender and packet ID pairs. Another forwarded copy can be barred from joining the queue while the original stays queued. A direct repeat from the sender can qualify again. After 32 other insertions the old ID falls out, even if the radio is still waiting to transmit. A hop limit bounds the depth of each path. Hundreds of radios can share one hop.

We compiled the [pinned firmware functions and transmit queue](scripts/check_ef27_queue.py) for both EF27 and [Meshtastic 2.8.4](https://github.com/meshtastic/firmware/commit/24904d026546b3cab49344010a1948474e725d2f). Each of 96 nonmembers received one eligible group broadcast followed by four neighbor copies before any radio could send.

* **CLIENT with ALL or CORE_PORTNUMS_ONLY** kept one pending copy on each of the 96 radios, with one or three initial hops. No radio added a second copy for those forwarded duplicates.
* **LOCAL_ONLY, KNOWN_ONLY and CLIENT_MUTE** queued zero of these unreadable group broadcasts. These modes can also cut off useful delivery paths.
* Replaying 464,446 synthetic queue offers on EF27 and 282,393 on the stock build matched queue decisions for those inputs. This checks selected firmware functions. The test supplies RF decodes and service times and cannot establish how many radios at the festival would actually hear the frame.

Older builds matter. [Meshtastic 2.7.25](https://github.com/meshtastic/firmware/blob/104df5f9e590119e99b289b8331e0ea59940514c/src/mesh/Router.cpp#L874-L883) checked ordinary duplicates earlier. [A received duplicate could remove a pending relay](https://github.com/meshtastic/firmware/blob/104df5f9e590119e99b289b8331e0ea59940514c/src/mesh/FloodingRouter.cpp#L118-L146). The [upstream change](https://github.com/meshtastic/firmware/pull/11522) documents the risk of repeated forwarding and history turnover.

## Which radios sent the extra copies?

Across the 12 afternoon minutes, **9,302 group relay transmissions** started across the festival. Of those, 9,283 came from nonmembers. In 8,597 cases the radio had successfully heard another forwarded copy while its own was queued. Only 93 were another transmission of the same ID by a radio that had already sent it. Early on, the main cost came from many different radios each sending once.

Dividing those 9,302 forwards by the new texts in the same minute would inflate the result. **5,620** were for messages created before their measurement window. Instead we followed every new text requested in the first 210 seconds for exactly 30 seconds each. The clock includes time waiting in a queue. Late arrivals stay in the simulation.

| Type | Requests per scene | Afternoon sends per request | Night sends per request |
| --- | ---: | ---: | ---: |
| Group text | 127 | 93.1 | 53.4 |
| Direct message | 45 | 144.2 | 118.8 |
| Public text | 89 | 23.2 | 16.9 |

The counts include the original, retries and relay transmissions for the message itself. A response or acknowledgment has its own ID. Even a DM can impose substantial load on the rest of the mesh.

## What happens if we let the queues run?

We ran 60 continuous twenty-minute sessions, spanning six layouts, two crowds and five settings. For this check, a **repeat** means the same nonmember radio actually sent the same group text ID before, even if its earlier transmission was in a previous minute. The count includes retries by the original sender that triggered another relay. It excludes private GPS and DMs.

| Minutes 11–20 | Afternoon repeats | Night repeats | Afternoon meter | Night meter |
| --- | ---: | ---: | ---: | ---: |
| Default EF27 | 55.4% | 49.6% | 37.8% | 35.2% |
| Stop new texts after 120 s | 81.9% | 78.4% | 36.8% | 37.1% |
| Private GPS off from start | 39.5% | 38.7% | 37.4% | 34.5% |
| Remember 4,096 IDs instead of 32 | 4.0% | 10.2% | 38.3% | 35.7% |
| Experimental patches | 8.5% | 9.9% | 29.6% | 28.8% |

In the first two minutes just **2.0%** of afternoon nonmember group transmissions were repeats. In minutes 11–20 the radios repeated **34,686 out of 62,594**. Stopping new texts cut this to **8,886 out of 10,845**. The fraction rose because fewer new IDs were arriving. The stop test verified zero new requests after second 120.

Increasing the history to 4,096 IDs prevented all evictions in these trials. Repeats fell to **2,107 out of 52,497**, and the average number of queued entries across all radios fell from 6,643 to 4,319. The meter stayed high because radios could spend the available time sending other copies. The larger history is a diagnostic. The real firmware uses 32 entries.

## What would help?

| Change from default | Afternoon meter | Group delivery in 30 s | Night meter | Group delivery in 30 s |
| --- | ---: | ---: | ---: | ---: |
| None | 37.4% | 74.9% | 35.9% | 71.2% |
| Withdraw queued group texts only | 37.2% | 64.8% | 37.1% | 58.3% |
| Withdraw queued private GPS only | 35.1% | 91.8% | 34.0% | 88.7% |
| Withdraw both | 23.4% | 86.6% | 22.5% | 83.4% |
| Experimental patches | 28.3% | 90.1% | 26.8% | 90.8% |
| Private GPS off | 32.9% | 90.8% | 33.9% | 91.5% |
| Medium Fast | 46.1% | 63.8% | 44.7% | 51.2% |

**A blanket change to group texts alone risks making delivery worse.** Withdrawing a queued copy after one successful forwarded duplicate reduced group texts from 15.6 to 1.1 percentage points of the afternoon meter. Private GPS rose from 14.6 to 26.4 points. The remaining transmissions served fewer friends. These selective withdrawals use the simulator’s knowledge of hidden message types. A forwarding radio without the key cannot make that distinction.

**The best candidate for a field test is the [experimental firmware](experiments/README.md).** It looks for two distinct relay identifiers with sufficient remaining hops before withdrawing a queued unreadable broadcast. It protects retries and DMs and also gates fresh position updates. The fresh-position change alone had no effect in these stationary trials. The combined model raised afternoon delivery from 302 to 363 of 403 intended recipients and night delivery from 309 to 394 of 434. The afternoon meter fell in all 12 layouts. Delivery improved in 10 of 12. These trials assume all handhelds adopt the change and camp radios keep their usual behavior.

For a configuration-only test, compare fewer people sharing private GPS with the current setup. Record the cost in location freshness as well as text delivery. The [EF27 draft](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L2-L40) starts with private position sharing disabled on the placeholder channel. The web simulation assumes everyone has already set up a real squad and enabled private GPS. The draft uses Medium Fast on fresh installs. The web default here is Medium Turbo. Updating a configured device can preserve older choices.

## Comparing with a real observer

An observer can report how many copies **it transmitted**, how many pending relays it canceled and how much time **its own receiver** credited. Those have different denominators. Even a radio that cancels most of its queued copies can spend nearly all its own transmit time relaying if it rarely originates a message.

For example, compare these **simulated** afternoon handhelds over four minutes. Counts are per radio per minute. The last row withdraws unreadable duplicates aggressively, including DMs. This diagnostic also changes later admission of previously seen frames.

| Simulation | Relays sent | Canceled | Good receives | Mean local meter |
| --- | ---: | ---: | ---: | ---: |
| 500, Medium Turbo | 3.46 | 2.53 | 208.3 | 35.4% |
| 400, Medium Turbo | 3.94 | 2.36 | 198.6 | 33.9% |
| 400, Medium Fast | 2.46 | 1.54 | 118.0 | 41.7% |
| 400, Medium Fast with aggressive cancellation | 1.17 | 14.59 | 69.4 | 25.1% |

A close meter match can hide a poor match in forwards per minute. Check all four columns, firmware version, location and hardware together. A MeshMonitor database of decoded messages and device counters cannot recover a breakdown by type for packets the observer could not read. The [local analysis script](scripts/observer_relays.py) reads an offline snapshot in read-only mode and reports aggregates. Keep the database and its output private.

## Method and data

The [short trials](scripts/relay_mix.mjs) ran on the revised 2026 map with 50,000 stationary attendees, 500 handhelds split equally by probability between T1000-E and X1, ten camp clients, EF27 rules and three hops. Seeds 42–53 each supplied an afternoon and night layout for 11 conditions. Another 48 trials used 400 handhelds with four conditions and seeds 42–47. The target was 0.8 texts per person per hour, split into 50% group, 31.25% public and 18.75% direct. The verifier matches request times, senders, types, byte lengths and audience sizes across paired trials.

* [Trials and delivery](out/relay-mix.csv) include the listener at second 130, four-minute means and intended recipients across the whole map. The meter comparisons use equal weight per layout. Delivery pools recipients and excludes the sender. Airtime and delivery describe different populations.
* [Types and transmissions](out/relay-types.csv) count festival-wide starts from second 70 up to 130. Signal seconds are clipped at both boundaries. Meter milliseconds follow the local radio’s bucket clock. A copy marked `kept` was still pending when the radio decoded another forwarded copy. A corrupt packet or a busy-channel check cannot mark it.
* [Continuous samples](out/relay-history.csv) record one minute per row. `expired` identifies admission after the 32-entry history turned over. `repeatTx` counts actual transmissions after the same radio already sent that ID. A previous admission may have been rejected or evicted from the queue. The two columns can differ. Meter values average the second-by-second readings.

The [verification script](scripts/relay_summary.py) checks 312 short trials, 2,808 type rows and 1,200 continuous minutes. These runs used Node 24.22.3. After building the site, run the following from the repository root in Bash.

```sh
node scripts/relay_mix.mjs {42..53} > out/raw/mix.jsonl
node scripts/relay_mix.mjs --gps {42..53} > out/raw/gps.jsonl
node scripts/relay_mix.mjs --400 {42..47} > out/raw/smaller.jsonl
node scripts/relay_history.mjs {42..47} > out/relay-history.csv
node scripts/relay_history.mjs --controls {42..47} > out/raw/control.csv
tail -n +2 out/raw/control.csv >> out/relay-history.csv
python3 -B scripts/relay_summary.py out/raw/{mix,gps,smaller}.jsonl
```

The reported precision makes the calculations reproducible. Real reach, how often people share their positions, receiver capture, the proportion of clients that forward and the effect of firmware scheduling under load still need field measurements. For background on very long queues, see [What keeps queues full?](QUEUE-PRESSURE.md).
