# GPS traffic during sets and departures

**Walking does not generate one packet per walker.** A radio samples a position, compares it with its last accepted update, then decides whether to ask for airtime. A group update is one broadcast to the squad's channel, regardless of group size. Other radios can spend airtime relaying a packet they cannot read.

## Which settings are in use?

| Handheld setting | [EF27 draft](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L12-L41) | [Stock 2.8.4 α](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/mesh/Default.h#L17-L28) | [EF community setup guide](https://efmesh.com/docs/recommended-settings.html#position) |
|---|---:|---:|---:|
| GPS sampling target | 120 s | 120 s | 30 s |
| Base broadcast interval | 900 s | 3,600 s | 3,600 s |
| Smart distance | 200 m | 100 m | 100 m |
| Smart minimum | 300 s | 300 s | 30 s requested |
| Position flags | Default fields | Default fields | Off |

The guide describes manual settings. [EF27 event mode](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.h#L141-L150) still enforces 300 s. [Stock sharing starts off](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/mesh/Channels.cpp#L169-L181). EF27 blocks the everyone channel and sample squad key. The web scenario assumes each group configured its own key and enabled precise sharing. Membership alone cannot verify that choice. [EF27 precision policy](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/PositionPrecision.cpp#L22-L68)

## Why updates still appear on a busy channel

- **Scheduled** updates and **movement** detected on the five-second poll wait while the local radio meter is at least 25%. That threshold applies to ordinary CLIENT position scheduling. It is not a network failure threshold. [EF27 polling](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L678-L745)
- **Fresh** hardware fixes can trigger a smart send outside that gate, even when smart polling is switched off. Both time and displacement must qualify. Returning to the same spot after walking a loop may produce no smart send. Coordinates can be rounded to the last readable or allocated channel's precision before comparison. [EF27 callback](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L801-L877) · [Stock callback](https://github.com/meshtastic/firmware/blob/24904d026546b3cab49344010a1948474e725d2f/src/modules/PositionModule.cpp#L679-L755)
- **Secondary** EF27 forest-chat copies require a changed 19-bit cell and at least 900 s since the last copy, or a 1,800 s keepalive. They can follow a successful fresh send even while the scheduled path is blocked. Stock sends on one channel. [Secondary timer](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L377-L468)

## Which percentage controls the gate?

**Sender radio meter** in the map and scenario review samples the same counter as Live at the request, before queueing. Each radio credits its own transmissions and qualifying receptions in six rotating ten-second buckets. The newest bucket is usually partial. **Detectable airtime** instead counts the union of above-sensitivity signals and own transmissions over exactly 60 seconds, including overlaps the radio may never lock onto. A stage label samples another receiver. These three percentages can differ even in the same run. [Meter implementation](web/radio-time.mjs) · [Live and map checks](simtests/stream.test.mjs)

## Controlled ten-minute check

The [reproducible test](simtests/gps-dynamics.test.mjs) isolates 500 running EF27 radios with independent clock phases, seed 42, Medium Turbo and 120 online entries each. Walkers move 434 m in six minutes along a straight test line, then stop. Every queue accepts every request. No other radio updates their precision, and the meter is held fixed. These counts measure original **queue attempts** before interference, relays and delivery.

| Walkers | Local meter | Scheduled | Fresh | Movement on poll | Secondary | Total |
|---:|---:|---:|---:|---:|---:|---:|
| 0 | 0% | 75 | 0 | 0 | 166 | 241 |
| 25 | 0% | 73 | 23 | 3 | 176 | 275 |
| 250 | 0% | 55 | 228 | 33 | 292 | 608 |
| 500 | 0% | 37 | 459 | 61 | 423 | 980 |
| 0 | 25% | 0 | 0 | 0 | 0 | 0 |
| 25 | 25% | 0 | 30 | 0 | 17 | 47 |
| 250 | 25% | 0 | 296 | 0 | 178 | 474 |
| 500 | 25% | 0 | 584 | 0 | 333 | 917 |

When a scheduled update is withheld, displacement continues accumulating relative to the earlier accepted point. That can make **more fresh attempts** eligible in the busy test. A real radio may reject a request, which leaves it eligible to retry.

## What still needs field evidence

- The [periodic multiplier](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Default.h#L119-L156) stretches the 900 s base to 3,849 s at 120 online entries on Medium Turbo. The simulator estimates this count from initial inbound links. Radios use [two hours of recent NodeDB history](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NodeDB.cpp#L3899-L3912), including decoded origins reached through relays. An unchanged coarse first channel imposes a [6 h 6 min floor](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L575-L631). A full-precision squad first does not.
- The [frame model](web/frames.mjs) gives **59 bytes / 100.608 ms** on Medium Turbo for the example full fix and **42 bytes / 80.128 ms** with flags off. Both include the 16-byte radio header. Actual course, altitude, time availability and optional fields affect size. Do not multiply by squad size or equate summed transmit time with one listener's occupancy.
- The clock handles a reported lost fix. The festival runs assume successful, accurate samples. Actual [GPS search and recovery](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/gps/GPSUpdateScheduling.cpp#L79-L134) can alter timing. Check fix intervals, channel order, sharing opt-in, online counts and queue admissions on both card models during a set and a departure before interpreting the numbers as festival predictions.

Run `node --test --test-isolation=none simtests/gps-dynamics.test.mjs simtests/*position*.test.mjs simtests/frames.test.mjs`. With the pinned firmware checkout, `python3 -B scripts/check_ef_position.py /path/to/ef27` exercises the actual C++ callback and optional experimental gate with simulated inputs.
