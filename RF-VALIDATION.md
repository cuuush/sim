# What ten camp radios can hear

**Check the handheld-to-camp link first.** In one simulated peak-night layout, 474 of 500 cards could hear at least one camp radio, but only 386 had a direct link both ways with the same camp radio. The other 88 could hear a camp transmission without being able to answer any camp radio directly. A relay might still connect them.

The [test](simtests/rf-crosscheck.test.mjs) uses the 2026 structures, seed 42, 50,000 attendees, 500 cards and ten randomly placed camp clients. It holds locations, carrying positions and pair shadowing fixed within each scene. Each cell counts cards over the quiet-link sensitivity threshold. These are synthetic link budgets before collisions, queueing or forwarding. They do not predict how many messages will arrive.

| Change from MediumFast, 3 m, 24.5 dBm camp, 20 dBm card | Afternoon, both ways | Peak night, both ways | Peak night, hears camp |
|---|---:|---:|---:|
| Reference | 462 | 386 | 474 |
| 2.4 m camp antenna | 454 | 351 | 458 |
| 5 m camp antenna | 485 | 446 | 493 |
| 20 dBm camp | 462 | 386 | 431 |
| 22 dBm card | 468 | 415 | 474 |
| MediumTurbo | 448 | 340 | 447 |
| 6 dB higher noise floor | 427 | 305 | 412 |

At night, 533 of 5,000 card-to-camp paths fall within 3 dB of the camp receive threshold. The [receiver model](web/receivers.mjs) uses a generic camp sensitivity of −126.5 dBm on MediumFast. Card sensitivities are −129.6 and −130 dBm. Measure the installed camp antenna, coax and receiver together. A 6 dB noise increase here is steady and uniform. Intermittent interference can have a different effect.

The power rows test uncertainty. EF27's [LR1110](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR11x0Interface.cpp#L103-L107) and [LR2021](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR20x0Interface.cpp#L51-L55) drivers default to a 22 dBm chip limit when permitted. Board output, antenna gain and body loss still need measurement. The [camp power assumption](BEACONS.md#settings-to-take-into-the-field) uses the US RAK kit planning ceiling. EF27 [accounts for amplifier gain](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L1623-L1669) when issuing the chip command.

## Timing checks

- [EF27's presets](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/MeshRadio.h#L216-L300) and RadioLib's [card](https://github.com/jgromes/RadioLib/blob/5878f990bdb4c95c75494a21562c0c5a49659c6f/src/modules/LR11x0/LR_common.cpp#L90-L119) and [camp](https://github.com/jgromes/RadioLib/blob/5878f990bdb4c95c75494a21562c0c5a49659c6f/src/modules/SX126x/SX126x.cpp#L739-L769) calculations agree with the [2,400 airtime cases](simtests/device-airtime.test.mjs). A 60-byte frame including its mesh header occupies 201.216 ms on MediumFast and 100.608 ms on MediumTurbo. A radio logs whole milliseconds per completed read or send.
- The [driver](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.cpp#L612-L708) checks ongoing reception before channel activity detection (CAD). A locked packet ending inside the nominal scan window used to allow a transmission too soon. The current model rearms on completion, including a bad payload CRC. The [slot calculation](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L1601-L1615) budgets 4.5 symbols for CAD, or 9.216 ms on MediumFast. A fresh arrival during a scan can still collide.
- [Firmware forwarding delay](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L872-L945) uses measured packet SNR. The simulator estimates SNR from received power and a fixed noise floor. Its five-symbol acquisition and 6 dB aggregate capture rules approximate [receiver behavior](SIMULATION.md). Brief interference, coding recovery, CAD detection near sensitivity and board turnaround need paired hardware tests.

## Does the meter explain high channel utilization?

The [replay check](scripts/check_ef_meter.mjs) ran the simulated packet credits through EF27's [C++ airtime counter](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/airtime.cpp#L35-L149), substituting a clock and lock token. All **16,870** readings matched to the millisecond. The same nine passive meters matched at every second of Live and Timed, including time zero. This tests accounting. It cannot tell us whether real radios would have captured all those packets.

| Mean over four minutes | Ranch detectable | Ranch radio meter | Sampled card meters | Good repeats as share of card airtime | Bad reads | Own TX |
|---|---:|---:|---:|---:|---:|---:|
| Afternoon | 54.51% | 40.78% | 41.42% | 80.56% | 13.19% | 1.39% |
| Peak night | 46.56% | 37.28% | 38.20% | 85.00% | 8.75% | 1.09% |

These stationary runs use the reference layouts above and independent backoff draws. They offer 330 short texts per hour across the fleet with a 10% public, 60% group and 30% DM mix. The replay covers 16 fixed handheld IDs, ten camp clients and nine listeners per scene. Across the two runs including 60 seconds of warm-up each, it replayed 61,414 credits, including 9,391 bad reads and 513 local transmissions. The last three columns divide the corresponding card milliseconds by all sampled card milliseconds after warm-up. First good reads account for the remainder.

The [driver](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.cpp#L945-L1066) credits successful reads before duplicate filtering. Canceling a waiting relay can prevent its future transmission. It cannot erase airtime already logged. A lost header can leave no completed read. The meter counts six rotating ten-second buckets divided by 60 seconds, so up to ten seconds of the trailing minute may already have aged out. Detectable airtime instead counts the union of above-threshold signals in the full trailing minute.

Identify whether a field reading came from a local serial log or remote device telemetry. [EF27](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/Telemetry/DeviceTelemetry.cpp#L24-L51) can hold periodic client reports when utilization reaches 25%. Remote samples can therefore underrepresent congestion. A continuous local trace avoids that selection effect.

## First bench comparison

Keep the [community settings](https://efmesh.com/docs/recommended-settings.html) for interoperability. Compare unchanged EF27 with the [experimental handheld rule](scripts/ef_airtime.mjs) requiring **two distinct relay bytes**. Include the variant requiring two queued packets. Leave camp clients unchanged. Try the one-witness fallback separately, because even two neighboring forwards cannot establish delivery across an obstructed link.

Use the same message schedule for each run. Include a weak bridge through camp, mixed versions and a simultaneous burst. Compare intended recipients reached within 30 seconds, DM acknowledgments, fresh positions, queue drops and local radio meters. Log radio type, antenna height, RSSI, SNR, scan outcomes and packet start/end times. Sweep overlap timing and power near the threshold, then repeat with a packed audience, parked rows and forest cover. Keep the observer at a known location. A single airtime percentage cannot establish reception elsewhere.

Run the checks from the repository root with Node 24.

```sh
node --test --test-isolation=none simtests/rf-crosscheck.test.mjs simtests/device-airtime.test.mjs simtests/reception.test.mjs
```

For the meter replay, also install Git and a C++17 compiler. Supply a local EF27 checkout containing commit `5741a58`. The script reads that commit directly and compiles in a temporary directory.

```sh
node scripts/check_ef_meter.mjs ../firmware
```
