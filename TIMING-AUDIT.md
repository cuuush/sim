# How playback relates to radio time

**Use Timeline at 1× to inspect delays.** The replay clock starts at your request, including the initial channel wait. Playback cues to the first transmission so you see the wave immediately. Drag back to zero to watch that initial wait. A received message appears only after a complete copy decodes. A later retransmission or acknowledgment can keep the radio trace going after the last delivery. The decorative wave fills the packet’s airtime and can fade after the packet ends. It does not measure wave travel time.

## Do the packet and live tests agree?

[The current forecast audit](LIVE-REACH.md) checks the rolling clock with slider edits and live queue history. [Burst recovery](BURST-RECOVERY.md) compares one-second and five-second pulls at different playback speeds.

We compared three seeded EF27 Medium Turbo runs with ten camp beacons. We gave the packet test and Network Load the same layout, traffic history and request second. The transmitting radios and the starts and ends of all outgoing message copies matched within 0.00000001 s. The sender’s local meter, send attempts and recipient counts also agreed.

| Test | Handhelds | Request at | Initial wait | Exchange ends after request | Outgoing copies | Delivered |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Afternoon public broadcast | 500 | 130 s | 0.125 s | 19.88 s | 18 | 384 of 499 |
| Meet at the gate | 100 | 130 s | 0.053 s | 71.03 s | 107 | 4 of 4 |
| Ranch exit | 100 | 10 s | 0.041 s | 17.90 s | 53 | 1 of 1 |

Outgoing copies exclude replies. The exchange clock includes replies and queue removals. These runs verify agreement between two uses of one simulator. They cannot establish real festival delivery times.

- **Warm-up.** Network Load starts with 60 seconds of prior traffic. A map request at 130 seconds has 190 seconds of history, compared with 70 seconds for the early Ranch exit. The exit test also starts a departure wave. Returning to the map reuses the shared settings and rebuilds a seeded experiment. It does not preserve the live queue, learned routes or exact playhead.
- **Traceroute first.** A loaded single DM and the first live DM now start optional discovery at the request. Previously the packet test used a traceroute during warm-up. On one 30-handheld layout with two beacons, Auto began the DM at 29 ms in both views. With Trace, discovery took 182 ms, the DM began at 278 ms and delivery took 394 ms from the request in both views. The prior packet test reported 145 ms because it had a head start. Archived series and isolated path studies still use prior route evidence.
- **Steps and Auto.** Steps groups transmissions by hop, even if they overlap in real time. Each step has a 0.34-second sweep and a 0.26-second fade at 1×. Auto changes viewing speed by stretching or shortening activity and compressing long gaps. It showed the 71-second exchange in about 12.2 seconds. Timeline’s fixed rates from ¼× through 4× preserved the original timing.

## Does a radio normally trace before a DM?

[EF27 chooses a next hop](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L117-L137) using what it has already learned. [Traceroute is a separate request](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/TraceRouteModule.cpp#L536-L628). A [corroborated return](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/TraceRouteModule.cpp#L274-L338) may teach a route. The default Auto mode follows that distinction.

Choosing Trace is a simulator experiment. It submits a DM immediately after the reply decodes or on the next simulation second once discovery has no possible transmissions left. The [on-device screen](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/TraceRouteModule.cpp#L853-L867) can display a timeout after ten seconds without cancelling outstanding radio retries. Real user reaction times and phone-app behavior can differ. The simulator includes discovery in the delivery clock, but each DM’s retry timers begin at DM submission. Timeline shows the DM and replies. Network Load can also show the discovery transmissions.

## What happens when I change speed or traffic?

Network Load computes ahead to avoid stalling on a slow frame. A new request or edit takes effect at the next second the worker has yet to simulate. Pending actions now show the exact simulation time, including work already in progress. At 24× the buffer can reach 11 simulated seconds. In one test, slowing to ¼× with ten seconds buffered meant waiting about 40 wall seconds for a request scheduled at 0:10. The label marks the request time. Radio queueing and channel access can delay the first transmission further. Charts update on completed seconds. Playback stalls if it catches the worker.

Fast playback can skip over short transmissions between screen refreshes. We sampled the live transmission intervals at ideal display rates. Of 4,071 transmissions in the first 130 seconds, the median lasted 101 ms. A count below shows how many transmissions intersected at least one screen refresh.

| Speed | 60 frames/s | 30 frames/s | 15 frames/s |
| --- | ---: | ---: | ---: |
| ¼× | 4,071 | 4,071 | 4,071 |
| ½× | 4,071 | 4,071 | 4,071 |
| 1× | 4,071 | 4,071 | 4,067 |
| 2× | 4,071 | 4,067 | 2,984 |
| 4× | 4,067 | 2,984 | 1,508 |
| 12× | 1,957 | 1,004 | 515 |
| 24× | 1,004 | 515 | 264 |

The radio calculations include every transmission. Use the meter and counts when fast-forwarding, then slow down to see individual senders. Device load, overlap and zoom can hide more of the action. These are ideal display samples, independent of phone performance.

Run `node scripts/timing.mjs` from the repository root to reproduce the comparisons.
