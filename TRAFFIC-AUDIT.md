# Checking live traffic

For a field trial, start with **MediumFast and three relay hops**. Keep the fleet on compatible settings. Hold the layout, crowd, traffic profile and seed fixed while changing one control. Compare the busiest stage, share of messages started within 60 seconds and mean reach. An unsent message counts as zero reach and contributes no sample to the wait percentile. Review the dropped and queued counts before trusting a short wait.

## What the controls mean

- Changing the **modem** or **traffic profile** starts a new run at 0:00. The one-minute warm-up can already show a busy channel. The selected listening point and playback speed carry over. Airtime follows the [firmware LoRa equation](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L834-L852). Random channel access, queues and relays add delay.
- **Relay hops** count forwards after the initial transmission. Zero tests direct reception. Three allows up to four links. The [draft EF27 profile](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L8-L11) caps [outgoing packets](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Default.cpp#L92-L99) and [relays](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Default.h#L97-L104) on every preset. Values 4–7 fit the [three-bit header](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/MeshTypes.h#L32-L41) and simulate a network-wide change to that firmware cap.
- **Card TX** sets the modeled conducted power. The [LR11x0](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR11x0Interface.cpp#L100-L107) and [LR20x0](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR20x0Interface.cpp#L49-L55) drivers default to a 22 dBm sub-GHz ceiling. Board limits, antenna efficiency and body obstruction affect actual radiated power. Camp radios have separate settings.

## What the graphs count

Each passive listener measures the union of detectable on-air intervals in the last 60 seconds. Overlapping signals count once, even when both fail to decode. Charts advance only on completed seconds. The fleet line uses the median handheld reading. Each radio separately uses [six ten-second buckets](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/airtime.cpp#L190-L205) for automatic traffic decisions, so a graph crossing a threshold need not coincide with a held update.

The chart covers four minutes of transmissions. Results follow requests from those four minutes through 5:00 to allow queues to drain. Position starts are now split at 4:00. The study columns `position_starts` and `positions_started` still include the drain. Late transmissions do not extend the chart or the battery calculation.

## Limits and verification

This is a packet model. It approximates channel sensing and same-channel capture, assumes warm radios and omits retries. Moving links use the nearest minute's path calculation. Position checks model the [periodic traffic gate](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L678-L741) and [300-second smart minimum](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.h#L141-L149). Fresh [GPS callbacks](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L837-L877) and fix jitter can change real traffic. See [simulation assumptions](SIMULATION.md) and [field checks](FIELD.md).

Run `node --test --test-isolation=none simtests/traffic-audit.test.mjs` to check the relay range, queue drain and chart timing. The audit independently reconstructs local occupancy from actual simulated transmission intervals for MediumFast and MediumTurbo at all nine listeners.
