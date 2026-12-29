# Why two nearby radios can disagree

A receiver can detect both transmissions, decode one, count a damaged packet on its channel meter, or finish without a single readout. At Sherwood Court a lower meter reading could even mean *more* packets failed before the header. Check delivery, header losses and payload errors alongside busy time.

## Which clock matters?

The simulator calculates LoRa airtime from the [modem settings](web/rf.mjs) and the serialized frame length. A 60-byte on-air frame includes protocol overhead. These examples use 16 programmed preamble symbols and an explicit header. All times are in milliseconds.

| Preset | Symbol | Earliest modeled lock | Header ends | Channel scan | Backoff slot | 60-byte frame |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Medium Turbo | 1.024 | 5.120 | 28.928 | 4.608 | 12 | 100.608 |
| Medium Fast | 2.048 | 10.240 | 57.856 | 9.216 | 16 | 201.216 |
| Long Fast | 8.192 | 40.960 | 231.424 | 36.864 | 44 | 681.984 |

EF27 calculates [slots](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L1596-L1618) separately from [packet airtime and retry deadlines](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L837-L945). Originators pick a random integer slot from a window that grows with local utilization. Ordinary client relays start with a 16-slot offset and use a wider random window for stronger receptions. The simulator estimates signal-to-noise ratio from received power and a common noise floor. It cannot reproduce an individual chip’s SNR report during interference. Draws can tie. A busy check triggers backoff and [receive interrupts can rearm the timer](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.cpp#L612-L708). A [retry deadline](web/reliability.mjs) makes another copy eligible. Queueing and carrier checks still apply.

## What happens during a collision?

The [decoder](web/reception.mjs) models one half-duplex receiver on one channel and spreading factor. It needs five complete usable preamble symbols. A radio cannot decode while transmitting. If it becomes available early enough, it can acquire a later part of a preamble. There is no measured switching delay in this rule.

The default requires a 6 dB margin over the **sum of simultaneous interfering powers**, even below receiver sensitivity. For example, a −80 dBm signal beats either −87 dBm interferer alone. Both together add to about −84 dBm, leaving only 4 dB. Non-overlapping signals never add. The simulator applies sensitivity separately and holds each link steady during its frame.

| A second, stronger signal arrives | Default result for two 60-byte frames, first −100 dBm and second −80 dBm |
| --- | --- |
| 4 symbols after the first starts | Second wins before the first locks. |
| 6 symbols | First loses its header. By release, the second has too little preamble left. Neither counts on the meter. |
| 20 symbols | First loses its header. Second can acquire after release and counts. |
| 30 symbols | First has a valid header and fails the payload CRC. It counts once. Second misses the locked receiver. |

The model releases a damaged header at symbol 28.25. This is a timing assumption. [EF27 allows polling grace](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.h#L410-L420). Its driver distinguishes [a failed header without RX_DONE](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.cpp#L919-L943) from [a completed read with an error](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.cpp#L959-L1025). Only a good decode can trigger packet forwarding.

## Where the hardware evidence ends

* **Channel activity detection (CAD).** EF27 uses four-symbol scans on [SX126x](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/SX126xInterface.cpp#L655-L688), [LR1110](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR11x0Interface.cpp#L711-L798) and [LR2021](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR20x0Interface.cpp#L763-L834). At SF9 the LR1110 peak codes are 62 for 500 kHz and 51 for 250 kHz, consistent with [Semtech's example](https://github.com/Lora-net/SWSD003/blob/08912a2324bfc931224d368984b58b4a853078ad/lr11xx/apps/cad/main_cad.c#L72-L104). LR2021 uses 56 for both. These are detector settings, **not dBm**. The simulator treats an above-sensitivity frame spanning a full 4.5-symbol scan as busy. A new arrival partway through can collide. Missed detections, false alarms and CAD-to-RX handoff timing need measurements.
* **Sensitivity.** [Receiver profiles](web/receivers.mjs) use interpolated [LR1110](https://www.semtech.com/products/wireless-rf/lora-edge/lr1110) endpoints and tabulated [LR2021](https://www.semtech.com/products/wireless-rf/lora-plus/lr2021) values. Medium Turbo with no added noise gives −126.2 dBm for the T1000-E and −127.5 dBm for the X1. These chip-level approximations do not establish CAD or capture performance. See [card power evidence](CARD-EVIDENCE.md).
* **Acquisition.** [Bor et al., Figure 3](https://www.link-labs.com/hubfs/DOCS.linklabs.com/2017/01/lora-scalability_r254.pdf#page=6) support a five-symbol acquisition model. [Haxhibeqiri et al., section 4](https://pmc.ncbi.nlm.nih.gov/articles/PMC5490692/) discuss six clean symbols. Neither measures the precise lock instant of these cards.
* **Payload survival.** In that second study, table 3, equal-power SF7 transmissions staggered by 40 ms left only 2.1% of first packets missing and 3.1% with bad CRC. The gateway used a different receiver, bandwidth and coding rate. [Pham and Ehsan, sections 2–3](https://pmc.ncbi.nlm.nih.gov/articles/PMC7865706/) found intermittent CAD in the field and much worse capture with many staggered senders. Our baseline can fail a payload for even a fraction of one symbol below margin. It omits error correction, relative clock offsets and chirp-level interference. This can overstate losses without a predictable change to airtime, since successful receptions can also prompt or cancel relays.

## How to check

Run `node --test simtests/reception.test.mjs` for boundary cases. To reproduce the example below, use [revision 0f2bf6c](https://github.com/cuuush/sim/tree/0f2bf6c822fc55b689bc6b3aac9b60fbd54bf6ae) and run `node scripts/sherwood_rf.mjs --extra 42` for [fixed-traffic replay](scripts/receiver_replay.mjs) on both passive cards. The [Giving Tree map revision](SHERWOOD-RF.md) changes which copies arrive. The six-symbol, 3 or 9 dB capture and 0 or 3 dB payload-only alternatives are sensitivity tests. Run without `--extra` to let changed receptions affect subsequent traffic.

The [radio meter](web/radio-time.mjs) credits whole milliseconds on completion across six ten-second buckets divided by 60 seconds. A partial current bucket gives 50–60 seconds of history. Detectable busy time counts overlapping intervals once over a full minute. Summed airtime counts each audible copy. Passive listeners never transmit. An active sender also counts its own transmissions.

**Example at Sherwood Court.** For seed 42 in the afternoon with 500 handhelds, 10 camp radios and Medium Turbo, replay the same incoming RF at the map listener. Count frames ending in the minute before the request at 130 seconds. CRC failures are a subset of collisions.

| Receiver and required margin | Decoded copies | Failed CRC | Radio meter |
| --- | ---: | ---: | ---: |
| T1000-E, 6 dB throughout | 230 | 21 | 36.09% |
| T1000-E, 3 dB after header | 234 | 17 | 36.09% |
| T1000-E, 3 dB throughout | 242 | 17 | 37.18% |
| X1, 6 dB throughout | 231 | 23 | 36.49% |

The payload-only change rescued four copies and left the meter identical. Those copies already counted as completed reads. The same T1000-E saw 46.90% detectable busy time and 58.34% summed airtime. This single simulated minute illustrates why a matching percentage alone cannot validate delivery.

The most useful next test is a shielded bench comparison of both cards and a camp receiver at SF9 and both bandwidths. Sweep onset through preamble, header and payload, vary relative power and add a third sender. Log CAD results, header interrupts, RX_DONE, CRC, actual TX starts and meter deltas with a shared clock. Compare those distributions before changing the defaults.
