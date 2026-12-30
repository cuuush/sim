# EF27 and stock Meshtastic at Electric Forest

[EF27 group send](https://cuuush.github.io/sim/?scenario=gate&firmware=ef27&preset=MediumFast) · [Stock group send](https://cuuush.github.io/sim/?scenario=gate&firmware=stock&preset=MediumFast) · [Current comparison](out/receivers/firmware-current.csv) · [Earlier data](out/receivers/firmware-comparison.csv)

## Current ten-camp example

The gate links above use 500 handhelds in [varied squads](SQUAD-DYNAMICS.md), ten camp clients and an independent random wait for each radio. One group request on the MediumFast reference modem gave the following times after the request. Changing the firmware selector also changes the default GPS setup. This is a comparison of two complete configurations.

| Build | Final friend received | All transmissions | Final TX ended | Final queue exit |
|---|---:|---:|---:|---:|
| EF27 | 97.83 s | 715 | 5,243.05 s | 6,144.44 s |
| Meshtastic 2.8.4 alpha | 30.38 s | 753 | 5,102.76 s | 5,102.76 s |

For EF27, the sender made three attempts. Relays without the key accounted for 711 of the 715 transmissions. Both the [previous simulation](https://github.com/cuuush/sim/tree/5e8e350) and the updated one produced these same results. The [older example](https://github.com/cuuush/sim/blob/62ad084/out/receivers/firmware-current.csv) predates changes to the site geometry and receiver model.

These unusually long simulated waits are visible in full. The last queue exit can represent an eviction. They have not been verified on radios. Run `node scripts/firmware_compare.mjs --current` to repeat this example. For a different question, the [channel utilization audit](CHANNEL-USE.md) isolates one earlier duplicate-cancellation behavior under the same traffic.

The **Experimental patches** switch applies two [proposed changes](EF27-TRIAL.md) to handhelds only. Leave it off to reproduce the published EF27 row.

## Earlier five-camp comparison

**Both builds can leave encrypted copies waiting after all four friends receive their text.** The upstream report describes a real mechanism. It does not establish that a particular queue delay will happen at Electric Forest.

Use **Crowd & radios → Firmware** to change the whole fleet. In a single-send scenario, **Review → Details → Try** reruns the same request on the other build. Review compares delivery time, transmission count and the time of the last transmission. **Replay** keeps every copy and queue removal. **Network load** edits to the traffic rate and mix also apply to the map and scenarios. Switching builds starts fresh packet queues.

<a href="https://cuuush.github.io/sim/?scenario=gate&firmware=ef27&preset=MediumFast"><img src="charts/firmware-mobile.png" width="290" alt="Phone review comparing 811 EF27 transmissions and 595 stock transmissions for the same group send"></a>

## Which software is modeled?

| | EF Mesh | Meshtastic |
|---|---|---|
| Source | [EF27 draft at 5741a58](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/BUILD.md) | [2.8.4.24904d0 Alpha](https://github.com/meshtastic/firmware/releases/tag/v2.8.4.24904d0) |
| Revision | December 23, 2026 | Published December 24, 2026 |
| Modem | Medium Fast in the event settings | Long Fast is the US fallback after selecting the region |
| Relay limit | Three. The first relay leaves at most two | Three by default, configurable through seven |
| GPS acquisition | Every 120 s | Every 120 s |
| GPS sharing | 19-bit forest-chat. A provisioned private group can also share precise fixes | Off initially. The first enabled position channel wins |
| Smart movement defaults | 200 m and 300 s | 100 m and 300 s |
| Base position interval | 900 s | 3,600 s |
| Device telemetry | Off in this experiment. Configured interval 1,800 s | Off. If enabled with the normal default interval, 3,600 s |
| Delay scaling above 40 online nodes | Event mode multiplies the extra interval by four | Standard scaling |

We selected the newest published upstream release as of December 26, including prereleases. The latest non-prerelease entry was [2.7.26 Beta](https://github.com/meshtastic/firmware/releases/tag/v2.7.26.54e0d8d). Both simulated versions are pinned. A new GitHub release cannot silently change a comparison.

**What the switch holds fixed.** Both fleets use US settings, compatible channels and the same map, modem, power, participants, group membership, message and demand settings. The web app starts on EF27 with Medium Turbo. The pinned comparison above uses Medium Fast to match the EF27 draft. Select Long Fast separately to try the upstream US fallback. Private groups have working keys in both models. The switch changes the firmware rules and recalls that build's GPS and report settings. It preserves the selected hop limit through three and lowers four through seven to three on entry to EF27. Moving the EF27 slider above three explicitly tests a hypothetical build. Zero is a direct-only experiment.

**Provisioning matters.** These are already-running clients with fresh settings and independently phased clocks. The [EF27 sample squad](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/PositionPrecision.cpp#L25-L68) has no precise sharing. The festival experiment assumes active groups replace the placeholder with a private key and enable precise sharing. To test private texting without precise fixes, set **Advanced → Share precise GPS** to zero. To suppress all GPS broadcasts, also turn off the coarse channel. This keeps GPS acquisition and its battery cost separate.

[Installing EF27 over a saved configuration](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NodeDB.cpp#L2945-L2963) can preserve non-LoRa preferences. To test inherited stock GPS timing in EF27, use 3,600 s for the base position interval and 100 m for movement. A simultaneous power-on can produce extra [NodeInfo exchanges](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/MeshService.cpp#L89-L114). Resetting the simulation does not model that boot surge.

## Matched group experiment

The [gate fixture](scripts/gate_fixture.mjs) uses a fixed afternoon map with 50,000 people, 500 handhelds, five elevated camp clients, Medium Fast and three relay hops. The card mix is nominally half T1000-E and half MeshTracker X1. Both use 20 dBm and the same modeled carry distribution. Camp clients use 24.5 dBm and 3 m antenna height. Everyone is a CLIENT with ALL forwarding. The sender at the entrance addresses the same four friends. The request occurs at 130 s after a 60 s warm-up before the clock starts. New background traffic continues while the selected packet has copies outstanding.

Medians across **five network seeds, 42–46, on one layout** follow. Every send reached all four friends. Columns are independent medians. The last two events can occur on different radios.

| Mode | Last friend received | Transmissions of this message | Last TX ended | Last copy resolved |
|---|---:|---:|---:|---:|
| EF27, provisioned groups | 27.96 s | 726 | 59.3 min | 82.8 min |
| EF27, GPS sharing off | 9.76 s | 523 | 44.6 min | 72.9 min |
| 2.8.4 Alpha, GPS sharing off by default | 33.53 s | 567 | 40.5 min | 64.5 min |

**The result depends on the seed.** With seed 42, EF27 reached the last friend at 63.39 s and finished transmitting at 2,830.28 s. Stock reached the last friend at 33.53 s and finished transmitting at 4,589.38 s. Stock delivered earlier and kept sending longer. With seed 46, the last friend received the EF27 text at 16.72 s and the stock text at 119.70 s. These five sends give no reliable ranking for a festival deployment.

The last copy resolves when every copy of **this message** has transmitted or been removed, including evictions. Other messages can still be waiting. A firmware echo is insufficient evidence that every group member received the text. The simulator can see each receiver's first successful decode.

## Load experiment without a selected send

Each independent four-minute window uses a 60 s warm-up. The comparison checks matching message times, byte counts, senders and recipients. Across five windows each setup offered **37 public texts, 51 group texts and 21 DMs**. The assumed average rates per hour are 0.25 public texts and 0.15 DMs per handheld, plus 0.4 group texts for about 65% of handhelds. Precise GPS participation applies to those active group users. Telemetry, forced surges and walking are off.

| Mode | Local radio meter | All TX starts | Relay starts | GPS originals | Queue rejections | Queue evictions |
|---|---:|---:|---:|---:|---:|---:|
| EF27, provisioned groups | 43.99% | 23,479 | 23,272 | 33 | 22 | 11 |
| EF27, GPS sharing off | 41.28% | 21,260 | 21,103 | 0 | 3 | 0 |
| Stock | 40.68% | 21,157 | 20,999 | 0 | 3 | 0 |

Counts cover the five windows combined and include relays of traffic from warm-up. A rejected copy is a failed queue insertion. An eviction removes an already queued copy. Neither establishes that a friend missed a text. The [CSV](out/receivers/firmware-comparison.csv) separates first readable arrivals by audience. Dividing arrivals by the number of new requests would mix different time windows and recipient counts.

The meter is the median of each handheld's 240 one-second meter samples, then the median across handhelds and across runs. It approximates the radio's six ten-second buckets. The map's area listeners measure detectable airtime, including overlapping and undecodable signals. [These metrics differ](OCCUPANCY.md). The 500-radio experiment cannot be compared directly to a single field observer on a different build with uncertain placement and traffic.

**Why do the GPS-off rows still differ?** With telemetry disabled, the event multiplier still affects the minimum spacing between NodeInfo announcements. A diagnostic run matched this timer by disabling event scaling on the GPS-off EF27 case at three hops. All reported metrics then matched stock for all five seeds. This checks the implementation under those inputs. It does not predict that the builds are interchangeable.

## Firmware evidence

- [Encrypted relay handling in EF27](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L30-L100) and [stock](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/mesh/NextHopRouter.cpp#L30-L100) is identical here. A radio without the key checks a separate 32-entry sender and packet ID history. A repeated relay can suppress a new insertion while leaving a queued copy untouched. A fresh origin attempt is exempt. After 32 other insertions the old ID can be eligible again. The [upstream PR](https://github.com/meshtastic/firmware/pull/11522) describes excessive rebroadcasts **before** this protection and the risk of turnover under load. The simulator includes the fix.
- Both builds use a [priority queue](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/mesh/MeshPacketQueue.cpp) with 16 transmit slots on these boards. Readable traffic follows [ordinary duplicate handling](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/modules/RepeatScalingModule.cpp). DMs can learn routes. Opaque relays cannot use the unreadable payload for route learning. See the [queue pressure audit](QUEUE-PRESSURE.md).
- [EF27 event settings](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L8-L41) activate conditional code in otherwise identical source. The [event filter](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L1771-L1804) blocks coordinates on the everyone channel and restricts readable port types. The traffic generator uses supported ports. EF27 [chooses the most precise channel](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L377-L466) and can send a coarse copy after a cell change with a 900 s minimum or a 1,800 s keepalive. Channel order matters for the stationary check.
- Stock starts with [sharing disabled](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/mesh/Channels.cpp#L178-L180). [First eligible channel](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/modules/PositionModule.cpp#L363-L378) means the 15-bit public primary overrides a private channel when both are enabled. The public primary imposes [minimum intervals](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/mesh/NodeDB.cpp#L741-L757). The [receiver filter](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/modules/TrafficManagementModule.cpp#L1308-L1386) suppresses unchanged public fixes over 60 six-minute ticks. Each receiver tracks its own last admitted cell. A suppressed frame still consumes airtime. Private groups and named forest-chat bypass this filter.
- Both models sample movement at the GPS interval. A fresh fix may trigger a smart update outside the scheduled 25% meter gate. A readable position can change the precision used for the next movement check. Unchanged coarse cells have a stationary floor of 21,960 s. See [position timing](web/position.mjs) and [receiver history](web/position-history.mjs).
- The [online-count multiplier](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/mesh/Default.h#L119-L156) is 1 through 40 online nodes. Above that it adds `(online − 40) × 2^SF / (bandwidth_kHz × divisor)`. The divisor is 25 for EF27 event mode and 100 for stock. At 120 online nodes on Medium Fast the factors are 7.5536 and 2.6384. Handhelds poll NodeInfo every three hours, subject to a scaled 30-minute minimum since the last accepted send and the 40% channel gate. The configurable camp interval is an explicit demand assumption.

## Validation and limits

The [source audit](scripts/firmware_diff.py) compares 37 selected files by Git object ID and checks 18 EF27 overrides. It found 29 matching files and eight changed files. The [host harness](scripts/check_ef27_queue.py) compiles selected functions from the pinned Git objects. For **each** build it checked 36 readable duplicate cases, 50 scaling inputs, 800 retry timers and 2,400 airtimes covering 16–255 bytes across ten presets. RadioLib's LR11x0/LR2021 arithmetic matched at microsecond resolution. The host test also verified both hop caps, the 32-entry history and the origin exception.

The seed 42 replay checked 251,625 queue offers for EF27 and 320,826 for stock across all 505 radios. These totals include unrelated messages over **different elapsed durations**. The C++ queue agreed on admission, eviction and service order given the simulator's inputs. The simulator supplies reception, cancellation requests and the opportunities to transmit. A matching replay cannot validate those inputs.

The browser runs a packet model. It does not boot a firmware binary. Online count uses viable incoming links at the initial snapshot, capped at the nRF52840 hot table's 120 entries. Position history approximates eviction from a shared 250-entry table. Radio interrupt timing, GPS noise, carry loss, crowd blockage, interference and background demand remain uncertain. Upstream's [short RX FIFO guard](https://github.com/meshtastic/firmware/commit/24904d026546b3cab49344010a1948474e725d2f) addresses a driver fault without a measured rate here. We inject no synthetic driver errors. Phone MQTT transport, server downlinks, simultaneous startup and mixed-version fleets are outside these runs.

The best field check is to log simultaneous sends on both card models and a camp client. Record the firmware revision, modem, hop limit, channel roles and GPS settings together with timestamped queue admission, cancellations, radio starts and first readable deliveries. Compare per-radio forwarding and local meters before tuning propagation or backoff. No field records or channel secrets are needed to reproduce the synthetic runs.

## Reproduce

Use Node 24, Python 3, Git and a C++17 compiler. Supply local Git repositories containing the commits above. The optional RadioLib file is pinned and its digest is checked. The comparison keeps background traffic running until the selected message has no outstanding copies. The C++ queue replay uses the [five-client fixture](QUEUE-PRESSURE.md#what-changed-in-the-replay). The web example below uses ten camp clients. It can take several minutes. The [older five-seed results](https://github.com/cuuush/sim/tree/c8656714e4cfe7ea71da0a2973c7022f487a477e) use the simulator at that revision. The following commands check the current gate example.

```sh
npm test
python3 scripts/firmware_diff.py /path/to/stock /path/to/ef27
curl -fsSL https://raw.githubusercontent.com/jgromes/RadioLib/5878f990bdb4c95c75494a21562c0c5a49659c6f/src/modules/LR11x0/LR_common.cpp -o /tmp/LR_common.cpp
python3 scripts/check_ef27_queue.py /path/to/ef27 --stock /path/to/stock --radiolib /tmp/LR_common.cpp --gate
node scripts/firmware_compare.mjs --current > /tmp/comparison.csv
diff -u out/receivers/firmware-current.csv /tmp/comparison.csv
```

For the phone test, follow the [local Pages build instructions](README.md#publishing-updates-to-github-pages) and run `FOREST_MESH_URL=http://localhost:3002/ python3 scripts/check_firmware.py`. The test checks both builds against the CSV and follows playback through its final timestamp.
