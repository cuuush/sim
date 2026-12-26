# Why can airtime reach 80%?

A listener showing 80% detected signals for 48 of the previous 60 seconds. Signals that overlap count once. A collision can keep the channel occupied even if no radio can decode the packet. A rolling minute also keeps a surge in view long after the last new request.

## Three-zone crowds and carrying positions

The earlier five-seed study below used revision 73d3452. For a matched spot check run `node scripts/airtime_check.mjs 42` against each version of the model. Use the same script in the older checkout. This test holds settings fixed, including 100% handheld relay eligibility. Changes in crowd placement also change which paths packets take.

| Stationary test | Earlier occupancy | Updated occupancy | Detectable | Acquired estimate | Clean only |
|---|---:|---:|---:|---:|---:|
| Afternoon | 86.20% | 80.06% | 79.21% | 62.36% | 50.44% |
| Peak night | 88.00% | 85.40% | 85.55% | 72.39% | 67.91% |

The first two columns use four-minute median handheld occupancy. The last three replay the updated transmission log over minutes 2–4. Detectable counts overlapping signals once. Acquired counts TX, successful RF receptions and frames lost after modeled preamble lock. Clean excludes those failed frames. None reproduces a physical device counter exactly. Changing the observer leaves the simulated traffic and automatic traffic gates unchanged. Missing packets before the start of the replay and partial frames near the endpoints are sources of uncertainty.

## What drove the load

Five stationary afternoon simulations produced 26,746 transmission starts. Of those, 26,578 were relay copies, including 25,324 that the forwarding radio could not decrypt. These are counts, not shares of time on air. Transmissions have different durations and can overlap. The visible interval includes traffic still queued from warm-up.

The [draft EF27 router](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L1981-L1991) handles unreadable packets separately. [Its forwarding code](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L30-L96) checks eligibility and remaining hops and remembers recent packets. A duplicate can prevent another enqueue without canceling an already queued relay. Many radios outside a small group can therefore forward the same encrypted message. Only group members can read it.

The model assumes about 65% of handhelds actively use private squads, including precise position updates. The [draft configuration](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L11-L35) requires actual provisioning for that use. Squad adoption, relay eligibility, traffic rates and radio timing are major field uncertainties.

## Sensitivity tests

Each row averages five runs. The handheld column uses each run’s median of four-minute per-radio occupancy. Ranch uses the fixed Ranch Arena listener over the same four minutes. The dashboard shows a moving minute, so its readings can be higher or lower.

| Change from baseline | Handheld | Ranch | Mean relay starts | Mean queue drops |
|---|---:|---:|---:|---:|
| MediumFast, three relay hops | 77.30% | 74.48% | 5,316 | 1.4 |
| No forwarding | 3.04% | 2.51% | 0 | 0 |
| No routine texts | 54.07% | 50.68% | 3,251 | 0 |
| GPS off | 71.62% | 68.35% | 4,865 | 0.6 |
| Channel retries off | 77.05% | 73.40% | 5,249 | 0.2 |
| Restart waiting timer after clean reception | 67.53% | 61.31% | 4,241 | 4.4 |
| MediumTurbo | 59.66% | 55.15% | 8,037 | 0 |

Disabling forwarding diagnoses how strongly relay traffic affects the result. It also changes reach, retry behavior and how often automatic traffic is held. MediumTurbo reduced modeled airtime even as more transmissions started. Check delivery and queue delay with the same senders before choosing a preset. Lower occupancy alone cannot establish better delivery.

## Reproduce and check

Run `node scripts/occupancy_audit.mjs 42 43 44 45 46 > out/occupancy.csv` from the repository root. See [results by seed](out/occupancy.csv) and [audit code](scripts/occupancy_audit.mjs). The baseline uses 50,000 attendees, 500 handhelds, five camp beacons, Mixed traffic at 1×, phone broadcast retries, 60 seconds of warm-up and 240 seconds of observation without probe messages. Each seed fixes the layout across its seven runs. Traffic responds to congestion.

The audit recomputed the handheld median from the transmission intervals and independently integrated the union of signal intervals at nine listeners. Across 35 runs and 57,015 complete one-minute listener windows the largest difference from the chart was under 0.000004 percentage points. These checks use the same modeled sensitivity and path losses. They verify accounting only.

Real radios [log transmit and receive events](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioLibInterface.cpp#L952-L1064) and [aggregate utilization in buckets](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/airtime.cpp). Their counters can differ from the simulated union of all detectable signals. To calibrate this estimate, record channel use, packet IDs, transmission starts and queue drops at the same locations during matched public and private sends.
