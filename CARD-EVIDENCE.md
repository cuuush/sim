# Do the T1000-E and X1 transmit at the same power?

**The US lab tests show a large difference. Actual power with EF27 remains unknown.** The [Sherwood Court study](scripts/sherwood_rf.mjs) simulates both cards at 20 dBm to isolate receiver differences. It also tests 20 dBm for the T1000-E and 10 dBm for the X1, based on the US filings. In that comparison the X1 sends with one tenth the power and can hear stronger radios that miss its reply.

## What the lab measured

These are peak powers at the radio output, before the antenna. Both US reports tested LoRa at 902.5, 914.5 and 926.5 MHz, in that order.

| Card | Peak conducted power | Test conditions |
| --- | --- | --- |
| [T1000-E](https://wiki.seeedstudio.com/t1000_e_intro/) · LR1110 | 20.25, 20.15, 20.01 dBm | [US915_2, 500 kHz, pp. 6 and 29–30](https://fccid.io/Z4T-T1000-E/Test-Report/Test-Report-LoRa-7672572). Average power was 20.19, 20.11 and 19.99 dBm. |
| [MeshTracker X1](https://wiki.seeedstudio.com/meshtracker_x1_intro/) · LR2021 | 10.74, 10.87, 10.77 dBm | [Band III, pp. 8, 11 and 40](https://fccid.io/Z4T-TRACKER-X1/Test-Report/Test-Report-3-9867685). The lab calls this mode SideWalk and identifies LoRa modulation. Its test software used power setting 10. |

The [X1 exposure report, p. 9](https://fccid.io/Z4T-TRACKER-X1/RF-Exposure-Info/RF-Exposure-Info-9867682) specifies 10 ± 1 dBm for all five sub-GHz bands. The [earlier study](SHERWOOD-FIRMWARE.md) used 10.86 dBm from the 12.2 mW grant entry. That figure is close to the measured peak.

The lab tested an X1 Pro. [Seeed’s declaration](https://fccid.io/Z4T-TRACKER-X1/Letter/Model-Difference-9867641) includes the Meshtastic X1 and says the RF circuitry and radio settings match. The [US grant](https://fccid.io/Z4T-TRACKER-X1) dates to December 2026, after the festival. These documents cannot confirm the revision attendees carried, the exact EF27 waveform or compliance with third-party firmware. Seeed’s published 22 dBm maximum describes capability.

## What the firmware requests

With automatic power, [EF27](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L1525-L1536) takes the US region value of 30 dBm, then [limits the command](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L1623-L1669) to 22 dBm on [T1000-E](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR11x0Interface.cpp#L103-L107) and [X1](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR20x0Interface.cpp#L51-L55). We found no additional 10 dBm cap in this X1 build.

The [T1000-E switch](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/variants/nrf52840/tracker-t1000-e/rfswitch.h#L4-L13) routes requests above 14 dBm through the [high-power amplifier](https://github.com/jgromes/RadioLib/blob/5878f990bdb4c95c75494a21562c0c5a49659c6f/src/modules/LR11x0/LR1110.cpp#L106-L123). The [X1 build](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/variants/nrf52840/seeed_mesh_tracker_X1/variant.h#L107-L121) selects the LDO regulator and uses [RadioLib’s sub-GHz amplifier table](https://github.com/jgromes/RadioLib/blob/5878f990bdb4c95c75494a21562c0c5a49659c6f/src/modules/LR2021/LR2021_config.cpp#L144-L175) without a custom switch table.

## What antenna ratings leave out

At 924 and 926 MHz, bracketing [Medium Turbo’s US center frequency](EVIDENCE.md), the [T1000-E antenna, p. 3](https://fccid.io/Z4T-T1000-E/Test-Report/Antenna-Specification-LoRa-7672569) measured 44–45% efficiency and −0.61 to −0.55 dBi peak gain. The [X1 antenna, p. 4](https://fccid.io/Z4T-TRACKER-X1/Test-Report/ANT-Test-Report-2-9867645) measured about 51% and −0.18 to −0.16 dBi. Peak gain describes the strongest direction. Neither sheet predicts gain through a wearer. The [model](web/rf.mjs) assumes −2 dBi per card plus separate body loss. Adding antenna efficiency again would count part of the loss twice.

## What to test next

Both cards start with [boosted reception](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NodeDB.cpp#L1208-L1212). The [receiver estimates](SHERWOOD-FIRMWARE.md#receiver-thresholds) give X1 a 1.3 dB advantage on Medium Turbo. The [channel activity detection (CAD) settings](RECEIVER-EVIDENCE.md) differ between cards.

**Detecting a busy channel and reading a packet are separate decisions.** The X1’s [RadioLib driver](https://github.com/jgromes/RadioLib/blob/5878f990bdb4c95c75494a21562c0c5a49659c6f/src/modules/LR2021/LR2021.cpp#L869-L876) scans for any LoRa symbol. It can detect a packet midway through and still need a [fresh preamble](https://mesh101.com/LR2021-V1-datasheet.pdf#page=142) to decode one. A scan can also [miss a signal ordinary reception detects](https://mesh101.com/LR2021-V1-datasheet.pdf#page=102). Semtech’s [“within 3 dB” statement](https://mesh101.com/LR2021-V1-datasheet.pdf#page=143) applies to Fast CAD. [EF27 disables Fast CAD](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR20x0Interface.cpp#L803-L805), so a fixed 3 dB penalty remains unverified.

Measure both cards in both directions, first in the clear and then worn. In a shielded bench test, vary the arrival gap and relative strength of two packets. Record busy checks, missed headers, failed payloads and relay cancellations separately. That would test the [decoder’s five-symbol lock and 6 dB capture assumptions](web/reception.mjs) without fitting them to a single airtime percentage.
