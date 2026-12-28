# What 40% at Sherwood Court means

**There is no 40% cutoff for sending or forwarding a chat.** A particular radio can be transmitting, locked onto another packet, out of range or waiting through repeated channel checks. Several radios near the stage can fail for different reasons in the same second. The stage label is a passive listener, separate from the friend's radio and the sender. Use a transmission trace to diagnose a specific miss.

The biggest question to resolve with the festival team is **how many attendees set up a private channel and enable precise location sharing**. It changes how many packets are sent, how many radios can read them, and which duplicates suppress an already queued relay.

## What the model predicts

These are controlled tests of the [simulator at 57c7725](https://github.com/cuuush/sim/tree/57c7725), before subsequent map or default changes. They test network load with no injected foreground messages. They do not measure the probability that a particular broadcast reaches its destination.

Each row summarizes five seeded runs at the passive listener at Sherwood Court. Each run has a 60-second warmup and five measured minutes. The meter estimates what an on-site radio would display. Detectable airtime is the union of above-threshold transmissions over a trailing minute, counting overlaps once. The threshold column counts how many of the 1,500 one-second readings reached 40% on that meter. Adjacent readings share most of a window.

| Case | Handhelds | Meter | Detectable | Seconds ≥40% | Queued copies nearby |
| --- | ---: | ---: | ---: | ---: | ---: |
| All squad members share precise GPS | 250 | 32.68% | 40.61% | 5 | 85 |
| Half of squad members share precise GPS | 250 | 29.84% | 36.69% | 0 | 39 |
| Only forest-chat GPS | 250 | 12.45% | 15.12% | 0 | 6 |
| No GPS sent over the mesh | 250 | 12.75% | 15.49% | 0 | 9 |
| Full squad GPS, aligned clocks | 250 | 32.44% | 40.23% | 5 | 63 |
| Full squad GPS, X1 at 10.86 dBm | 250 | 32.07% | 40.26% | 19 | 66 |
| All squad members share precise GPS | 500 | 37.60% | 48.54% | 347 | 312 |
| Half of squad members share precise GPS | 500 | 37.06% | 48.25% | 236 | 239 |
| Only forest-chat GPS | 500 | 32.90% | 41.81% | 106 | 133 |
| No GPS sent over the mesh | 500 | 31.69% | 40.00% | 51 | 99 |
| Full squad GPS, aligned clocks | 500 | 36.55% | 47.57% | 235 | 255 |
| Full squad GPS, X1 at 10.86 dBm | 500 | 37.03% | 48.82% | 233 | 290 |

The active case assumes 65% of attendees **with radios** have a squad, and all those members enable precise sharing. Half uptake means half of those members. The no-private case still includes forest-chat. The no-mesh case disables both types of position sharing. All cases retain the same per-second text request counts by type within each seed and population. Placements, crew assignments and offered traffic vary between seeds. Both fleets include ten additional camp radios. The 250-handheld fleet is generated separately from the 500-handheld fleet.

With 500 handhelds plus ten camp radios, the baseline fleet requested **5.88 texts per minute** on average. It started **1,781 transmissions per minute** across the site including all message types, of which 1,767 were relays. Many of these overlap or are too far away to hear. At Sherwood the baseline meter averaged **37.60%**. Relays that the forwarding device could not read accounted for 34.74 percentage points, private location reports for 16.28 points and failed payload checks for 4.17 points. These classifications overlap. Real radios cannot identify the contents of unreadable frames.

Removing private sharing cut the 500-handheld meter by **4.70 percentage points** despite the larger amount of airtime tagged as private location. Other transmissions competed for the freed capacity. At 250 handhelds the reduction was **20.23 points**. Turning off forest-chat as well did not always produce an additional reduction. Five short runs cannot establish that such a small difference is repeatable. All of these comparisons change the radio workload, including retries and the times when other reports become eligible.

**Clock sensitivity.** Aligning the uptime windows of the active fleet and passive listeners changed the mean 500-handheld meter from 37.60% to 36.55%. This deliberately unrealistic control changes bucket rotation for the radios making decisions. It retains independent random backoff and message requests. Under the normal staggered clocks the five seed means ranged from 36.3% to 38.7%, and the average across seeds moved from 38.2% in the first minute to 39.0% in the fifth. These are short windows into an evolving network. The queue column averages pending copies near Sherwood at each minute boundary. It includes relays, so a high count does not imply that many people are waiting to send.

## Where firmware actually makes a decision

The [EF27 draft](https://github.com/efmesh/firmware/tree/5741a58a2dc2ce1524216333269a92b35c20f146) and [Meshtastic 2.8.4 Alpha](https://github.com/meshtastic/firmware/tree/24904d026546b3cab49344010a1948474e725d2f) have byte-identical source for RadioInterface.cpp, MeshPacketQueue.cpp, Router.cpp, NextHopRouter.cpp, Default.h and RepeatScalingModule.cpp. Compile-time options and configuration still differ.

| Decision | Source and simulator behavior |
| --- | --- |
| Measure local use | [AirTime](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/airtime.cpp#L112-L206) sums six ten-second buckets and divides by 60,000 ms. The current bucket is partial. A 24,000 ms total reads 40%. Each card uses its own clock. The [passive listeners](web/stream-meter.mjs) model radio readouts separately from detectable RF. EF27's remote meter override is used by Portduino's TransparentRadio, outside this fleet. |
| Start a local message | [RadioInterface](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L872-L893) converts local utilization to an integer contention window. At 39.99% the random delay spans 0–15 slots. At 40% it spans 0–31. Medium Turbo uses 12 ms slots, so these ranges end at 180 and 372 ms before channel assessment. Further deferrals are possible. |
| Forward a packet | [CLIENT delay](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L930-L947) uses received SNR and a random draw after a 16-slot offset. Weak decodable copies tend to go earlier. Independent radios can tie. The [radio timer](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.cpp#L613-L795) can be rescheduled after reception or a busy check. |
| Suppress redundant copies | For [readable chat](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/RepeatScalingModule.cpp#L18-L83), the usual cancellation threshold falls from two duplicates to one above 10% local meter, above 4% own TX or above ten active direct neighbors when that feature is built. For [unreadable traffic](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L30-L100), a 32-entry history rejects another relay copy while leaving an existing queued copy intact. A genuine origin retry can qualify again. This matters for private groups and their GPS traffic, even if everyone is standing still. |
| Share a queue | The [16-slot priority queue](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/MeshPacketQueue.cpp#L17-L91) lets higher-priority traffic displace lower priority work. An unreadable relay lacks the inner app priority. See [queue tests](QUEUE-AUDIT.md). |
| Postpone routine updates | The [utilization gate](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/airtime.cpp#L334-L347) requires less than 25% for ordinary CLIENT [position polls](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L678-L745) and less than 40% for [NodeInfo](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/NodeInfoModule.cpp#L154-L175). [Fresh-fix smart movement](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L837-L876) takes a different path. EF27 does not apply the periodic check to every fix. |

In [the frozen network implementation](https://github.com/cuuush/sim/blob/57c7725/web/network.mjs), see lines 759–815 for timers, 1350–1428 for relay handling and 1474–1595 for position and NodeInfo clocks. The timer estimates SNR from link power and a noise floor and clips it to the nominal −20 to +10 dB mapping range. Firmware reads the chip's reported SNR. The model approximates channel detection, radio capture and interrupt timing. Real chip readouts, external interference and individual obstructions could all change the result.

## Which settings need field confirmation

1. **Provisioning.** The [EF27 configuration](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L8-L41) selects US, Medium Fast, event mode and three hops. Public channel 0 suppresses positions. The sample squad on channel 1 starts at zero precision and [cannot use the sample key for positions](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/PositionPrecision.cpp#L25-L56). Setup must provision a real private key and enable sharing to reach the 32-bit case. The [public guide](https://efmesh.com/docs/recommended-settings.html) recommends precise squad sharing. Actual uptake is unknown. Forest-chat on channel 2 has a 19-bit ceiling. This experiment uses the simulator's Medium Turbo what-if preset throughout. All participants would need matching RF settings.
2. **Local history.** EF event scaling depends on [more than 40 online nodes](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Default.h#L119-L158), a count distinct from 40% airtime. At 120 online the multiplier for Medium Turbo is 4.2768, stretching a 900-second primary interval to about 64 minutes before other gates. A coarse first channel can impose a stationary floor of 6 h 06 min. [Firmware](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NodeDB.cpp#L3899-L3912) uses two hours of recently heard NodeDB entries. The [simulator](web/firmware.mjs) estimates this count from viable inbound links capped at the nRF52840's 120 hot entries. A potential direct link need not have carried traffic and recently heard peers can be relayed. A minute of warmup cannot supply this history.
3. **Power at the antenna.** The [US region](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L123) permits a higher firmware request than either card driver accepts. [LR1110](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR11x0Interface.cpp#L103-L109) and [LR2021](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR20x0Interface.cpp#L51-L55) use a 22 dBm sub-GHz maximum. A command is insufficient evidence of output. The 20 dBm planning value remains an assumption.

| Device | Evidence for the US sub-GHz band | Interpretation |
| --- | --- | --- |
| T1000-E | [FCC ID Z4T-T1000-E](https://fccid.io/Z4TT1000E), model T1000-E for Meshtastic. Part 15C digital 902.5–926.5 MHz lists 120 mW conducted and spread spectrum 902.2–927.8 MHz lists 110 mW. | About 20.8 and 20.4 dBm respectively, near the planning value. |
| MeshTracker X1 | [Seeed's specification](https://wiki.seeedstudio.com/meshtracker_x1_intro/) gives 22 dBm maximum. A [grant listing for FCC ID Z4T-TRACKER-X1](https://fccid.io/Z4T-TRACKER-X1), model TRACKER-X1, dated December 3, 2026, lists Part 15C digital 902.5–926.5 MHz at 12.2 mW conducted and spread spectrum 902.2–927.8 MHz at 12 mW. The separate Bluetooth row is irrelevant. | The digital row gives 10.86 dBm. The emission designator is blank. The listing postdates the festival and does not establish the same hardware revision or a specific LoRa bandwidth, spreading factor, channel or firmware setting. |

As a sensitivity test only, assigning 10.86 dBm to the X1 half while keeping T1000-E at 20 dBm moved the 500-handheld mean from 37.60% to 37.03%. Fleet transmission starts rose from 1,781 to 1,977 per minute. Changing TX power also changes who detects other transmitters, defers, decodes duplicates and forwards. A similar meter reading does not imply similar reach. This test does not establish that any deployed unit uses 10.86 dBm.

### Receiver thresholds

A [fresh EF27 configuration](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NodeDB.cpp#L1208-L1212) enables boosted reception. The [LR1110 driver](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR11x0Interface.cpp#L348-L355) reads that flag. The [LR2021 driver](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR20x0Interface.cpp#L244-L250) requests boost level seven by default. Previously configured units may differ.

| Assumed sensitivity | Medium Turbo, SF9 at 500 kHz | Medium Fast, SF9 at 250 kHz | Basis |
| --- | ---: | ---: | --- |
| T1000-E | −126.2 dBm | −129.6 dBm | [LR1110 table 3-12](https://download.mikroe.com/documents/datasheets/LR1110_datasheet.pdf#page=16) lists boosted SF7 and SF12. Linear interpolation in dB between those endpoints estimates SF9. |
| X1 | −127.5 dBm | −130 dBm | [LR2021 table 3-17](https://mesh101.com/LR2021-V1-datasheet.pdf#page=55) gives these typical values directly at coding rate 4/5, boosted, for 1% packet error under test conditions. |
| Camp | −123.51 dBm | −126.52 dBm | Generic noise figure and minimum SNR. The chosen camp hardware still needs a measured profile. |

These are inputs to [receiver selection](web/receivers.mjs) with no extra noise. A hard eligibility threshold and a separate collision test approximate reception. Real packet error changes continuously with signal, interference, payload length and installation. The mixed-fleet stage listener uses the T1000-E threshold. The model separately assumes −2 dBi per handheld antenna and adds wearer and crowd loss. Avoid folding all of those effects into a single conducted TX number.

For both units, verify the actual label, configuration and antenna orientation, then measure paired hops at a range of distances with each card transmitting in turn. Include failures. A connector power rating alone cannot tell us the radiated signal from a worn tracker. Keep the assumed 50/50 card mix separate from GPS adoption and from how many radios are inside packs.

## Cross-checks and remaining gaps

- [Firmware queue and timing replay](scripts/check_ef27_queue.py) passed for both pinned builds. Each covered 36 readable-duplicate cases, unreadable relay admission and history rollover, ten presets and slot lengths, 50 interval multipliers, 2,400 frame durations and 800 retry timers. The adapter supplies admission and scheduling inputs. It cannot validate how frequently real radios get service.
- [Firmware meter replay](scripts/check_ef_meter.mjs) fed simulated credits into the original EF27 C++ window logic. Across the separate day and night reference fixtures, 61,414 credits and 16,870 reads agreed within 0.000005 percentage points. The same simulated frame readouts enter both calculations. Agreement validates arithmetic while leaving the physical rate of those readouts uncertain.
- The original EF Mesh [zone model](efsim/sim.py) estimates relay traffic near zone centers. It cannot independently validate per-radio suppression. Meshtasticator's [discrete-event simulator](https://github.com/meshtastic/Meshtasticator/blob/master/DISCRETE_EVENT_SIM.md) separates offered traffic from completion. Its [interactive simulator](https://github.com/meshtastic/Meshtasticator/blob/master/INTERACTIVE_SIM.md) can run multiple native firmware instances. These are useful references for controlled topology checks. Neither provides independent measurements from Sherwood Court.
- The next field comparison should record local channel utilization, original sends by type, queued and canceled relays, actual forwards, failed radio reads, queue age and successful deliveries on the **same radios over the same windows**. Compare a stage edge, the middle of the crowd and a camp site. One historical observer's roughly 20% cannot determine the festival-wide utilization. [Remote reports](OCCUPANCY.md) can also underrepresent busy radios.

## Reproduce

[Minute-level CSV](out/sherwood-airtime.csv) · [Scenario script](scripts/sherwood_airtime.mjs)

Use Node 24, seeds 42–46, the stationary afternoon crowd of 50,000, ten CLIENT camp radios and default text rates. The expected fleet request rates are 165 and 330 per hour. The CSV reports local percentage points in columns ending in `_pp`, fleet totals for requests and transmissions, and pending queue entries summed over radios within 150 m at the end of each minute. It samples a live load run. The final queue depth is work still pending.

Run in a temporary checkout to keep the hypothetical X1 split out of the production model. The script checks that only the X1 transmitters receive the lower diagnostic power. It also verifies text counts by second and type, meter composition and transmission counts. Omit the substitution and TEST_X1 to run the other cases alone.

```sh
fixture=$(mktemp -d)
git archive 57c7725 web scripts | tar -x -C "$fixture"
cp scripts/sherwood_airtime.mjs "$fixture/scripts/"
sed -i 's/node.beacon ? c.beaconPower : c.power/node.beacon ? c.beaconPower : (node.testPower ?? c.power)/' "$fixture/web/rf.mjs"
TEST_X1=1 node "$fixture/scripts/sherwood_airtime.mjs" > "$fixture/results.csv"
diff -u out/sherwood-airtime.csv "$fixture/results.csv"
```

For the C++ checks use firmware repositories containing the two pinned commits. The meter adapter's default fixtures are independent of the Sherwood study.

```sh
python3 scripts/check_ef27_queue.py ../firmware --stock ../scratch/stock-284
node scripts/check_ef_meter.mjs ../firmware
```
