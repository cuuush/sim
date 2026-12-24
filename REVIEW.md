# Review of the Python festival simulator

Reviewed [efmesh/sim at eddd302](https://github.com/efmesh/sim/tree/eddd302d2421116821b6be3673c7b1b5576fc779) against its [published report](REPORT.md). The [airtime calculation](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/efsim/radio.py#L37-L43) is a useful baseline. A 48-byte MediumFast position takes 170.496 ms and a 60-byte text takes 201.216 ms. Replaying the original Saturday EF27 run reproduced all 118,669 original packets and every recorded metric. Only the run name and wall time differed.

Use the Python model for offered airtime and ingest experiments. For a particular sender, recipient or beacon placement, use the [site model](FIELD.md) and verify the links on the ground. Both models generate synthetic traffic.

## High priority

### 1. The grid can reverse which links work

[Relay selection](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/efsim/radio.py#L74-L96) follows occupied squares sharing an edge. With only two radios and the default 500 m grid, points (499, 499) and (501, 501) are **2.8 m apart** but cannot relay to each other. Moving them to (1, 1) and (999, 499) puts them **1,115 m apart** and the code grants a relay. Terrain, trees, crowd density and radio sensitivity never enter this decision.

[Gateway reception](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/efsim/sim.py#L238-L275) uses zone centres and the previous 15-minute load. It assigns RSSI after deciding delivery, using distance from the original sender even for a relayed packet. The [report](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/REPORT.md#L85-L92) reverses the probability label. The code uses `1 − (1 − exp(−2U))^k` for **success**. At zero load with at least one candidate, it always delivers.

The [airtime accumulator](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/efsim/radio.py#L111-L128) adds overlapping transmissions. **A 208% peak means 2.08 seconds of demand per second.** It cannot establish the fraction of packets lost. The fork preserves this grid for comparison and uses separate per-link reception and interference calculations in the browser.

### 2. A Saturday start resets the festival

The original [run loop](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/efsim/sim.py#L130-L141) jumps to Saturday with [fresh batteries and everyone placed in camp](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/efsim/crowd.py#L90-L108). The [battery model](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/efsim/crowd.py#L186-L206) spends one hour of capacity per powered hour regardless of transmission time, so it cannot rank presets by battery life. The same 1,200-radio EF27 configuration and seed give markedly different Saturday results.

| Run | Mean powered radios at stages | S1 mean demand | S1 peak demand |
|---|---:|---:|---:|
| [Original Saturday start](out/air_ef27_19.json) | 656.4 | 53.0% | 208.2% |
| Fork with crowd replay | 442.0 | 43.5% | 149.3% |
| [Continuous from Thursday](out/air4d_ef27_19.json) | 442.0 | 43.6% | 96.2% |

Counts average the six stages combined over 24 five-minute samples from 10:01 to 11:56 PM Saturday. Demand covers the same 96 quarter-hour bins from Saturday noon to Sunday noon EDT in all three runs.

The fork now [replays crowd and battery history](efsim/crowd.py#L157-L162) by default. The patched run produced 91,588 original packets and matched the continuous run’s stage counts at every sampled time. Firmware timers and channel history still start at the requested time. For comparisons sensitive to these, take matching slices from continuous runs. `--cold-start` retains the historical crowd reset.

### 3. Retry counts and acknowledgments can mislead

- The [position gate](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/efsim/firmware.py#L199-L208) counts each blocked tick. One due fix held for ten minutes can add ten skips. The [180,902 skips](out/efcell18.json) cannot support the [claim that one in three fixes was held](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/REPORT.md#L193-L194). Track unique updates, delay and successful reception separately.
- The [message generator](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/efsim/firmware.py#L240-L249) creates squad traffic even for nonmembers. It schedules an ACK from the sender at an independent time for every DM. All 8,775 DMs in that same run generated ACKs regardless of reception. The [browser packet engine](web/network.mjs) restricts squad demand to members and requires delivery before the recipient can reply.
- [Congestion scaling](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/efsim/sim.py#L190-L215) counts all powered radios site-wide before applying each database cap. An isolated camper can therefore throttle just like someone at a stage. The browser estimates direct neighbours. Neither reconstructs the actual two-hour peer history.

## Additional corrections in the fork

| Upstream issue | Change in [05b72a2](https://github.com/cuuush/sim/commit/05b72a26bb245978b003f6826d34f2a9c9b1afdf) |
|---|---|
| [Later arrivals published early](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/efsim/sim.py#L292-L316) | Queue copies that cross a tick boundary and process them in arrival order. |
| [Stage lookup used an obsolete column](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/efsim/sim.py#L106-L127) | Match synthetic devices to rotating pseudonyms in memory and reuse the stage assignment function from [public ingest](https://github.com/efmesh/ingest/tree/3995fa0eac86b6f5790997865507354628756476). |
| [Firmware flags changed global state](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/run_sim.py#L48-L67) | Save per-run firmware settings, propagate the initial hop limit and clear state when radios turn off. |
| [Silent bins disappeared](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/efsim/sim.py#L333-L342) | Preserve silent bins, normalize partial intervals and support fully idle scenarios. |

## Recheck the Saturday case

Run from the repository root with the Python dependencies installed. The pipeline test also requires the ingest checkout on `PYTHONPATH`.

```sh
python3 -m pytest -q simtests
python3 run_sim.py --name saturday_review --no-pipeline --start-h 48 --days 1 \
  --fw efcell --bits 19 --sec-own --sec-keepalive 1800 \
  --smart-min-s 300 --smart-min-m 200 --hop-limit 3
```

The second command saves `out/saturday_review.json`. The archived files above remain unchanged.
