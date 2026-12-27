# Review of the Python festival simulator

Reviewed [efmesh/sim at eddd302](https://github.com/efmesh/sim/tree/eddd302d2421116821b6be3673c7b1b5576fc779) against its [published report](REPORT.md). The [airtime calculation](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/efsim/radio.py#L37-L43) is a useful baseline. A 48-byte MediumFast position takes 170.496 ms and a 60-byte text takes 201.216 ms. Replaying the original Saturday EF27 run reproduced all 118,669 original packets and every recorded metric. Only the run name and wall time differed.

Use the Python model for offered airtime and ingest experiments. For a particular sender, recipient or beacon placement, use the [site model](FIELD.md) and verify the links on the ground. Both models generate synthetic traffic.

## What we brought into the web simulator

**Use Gradual for a set in progress and Sets end for a coordinated departure.** Both use the same packet engine. In the [live simulator](https://cuuush.github.io/sim/), open **Network load**. On a phone, tap the radio count to see the presets. Tap the area status next to **Drops** to see what occupied the channel.

The upstream [crowd model](https://github.com/efmesh/sim/blob/eddd302d2421116821b6be3673c7b1b5576fc779/efsim/crowd.py#L137-L178) gives people staggered decisions every 15 minutes. During a regular set 80% stay, or 92% for a headliner. Others can still choose their original stage. **Gradual** tests a busy interpretation. Each stagegoer has a 20% chance to start toward another stage at a uniformly chosen time during one 15-minute window. About 13% leave by minute ten. Peak night changes concentration and keeps this same departure rule. These probabilities are assumptions. We have no festival count of people leaving mid-set.

The [movement model](web/scene.mjs) assigns decisions to people before selecting radio owners. People without radios move too, so bodies, terrain, paths to receivers and GPS triggers all matter. The model holds camps, pre-existing path crowds and manually placed radios still. Walking follows approximate corridors. Routes can cross estimated structure footprints. The map and GPS interpolate between minute snapshots, radio links use the nearest minute and area listeners update every 15 seconds. Live holds the final layout after the modeled walk.

### Does moving less fix congestion?

Five paired Peak night tests used the original EF27 model, 500 handhelds, five camp clients, MediumFast, three hops and a fleet rate of 330 short texts per hour. We held the 50,000-person layout fixed and varied radio assignments and traffic between seeds. Within each seed every movement variant received the same requests, senders and recipients. We allowed a minute of warm-up, ten minutes of traffic even for Still, then a minute for late copies. The live browser simulation continues beyond this measurement window.

| Movement | Handhelds that left a stage | GPS starts | Radio meter | Detectable busy | Copies waiting at 10 min | Group recipients within 30 s |
|---|---:|---:|---:|---:|---:|---:|
| Still | 0 | 17.4 | 41.50% | 52.13% | 6,773 | 353/684 (51.6%) |
| Gradual | 58.4 | 18.8 | 42.15% | 53.37% | 7,013 | 349/684 (51.0%) |
| Sets end | 450 | 29.6 | 44.91% | 60.22% | 7,423 | 363/684 (53.1%) |

All 283 text requests started at least once in each variant. The first five numeric columns are means of five runs. The meter takes the median sampled reading per handheld, then the fleet median. Busy uses each handset’s fraction of the ten minutes covered by detectable signals or its own transmissions and reports the lower median. The last column pools 171 private texts with four intended recipients each. All four received the message in time on 27, 21 and 27 occasions respectively.

**Staggering departures reduced busy time and queue depth relative to Sets end in all five runs.** It beat Sets end on timely group delivery in only two. Even in Still the fleet started over 10,000 relays per run on average. The model’s high occupancy persists without a walking surge. Check relay behavior and delivery before attributing a high reading to moving GPS units. These five runs cannot establish field rates.

[Matched results](out/turnover.csv) · [Study script](scripts/turnover_study.mjs) · [EF27 firmware experiments](EF27-TRIAL.md). Reproduce with Node 24 from the repository root.

```sh
node scripts/turnover_study.mjs > out/turnover.csv
```

### What if EF27 changes while the same people walk?

We repeated Gradual with the two [experimental policies](EF27-TRIAL.md#the-two-decisions) enabled together on every handheld. Camp clients stayed on the reference model. Each pair starts fresh, with identical movement, per-minute path losses, user text requests and text recipients. Each control matched every shared column of the earlier Gradual runs.

| Five gradual runs | Current EF27 model | Both changes |
|---|---:|---:|
| Group recipients by 30 s | 349/684 (51.0%) | 628/684 (91.8%) |
| Messages reaching all four by 30 s | 21/171 (12.3%) | 137/171 (80.1%) |
| DMs delivered by 30 s | 72/77 | 77/77 |
| DMs acknowledged by observation end | 50/77 | 52/77 |
| Radio meter | 42.15% | 33.01% |
| Detectable busy | 53.37% | 40.79% |
| Relay transmissions per run | 10,735 | 7,138 |
| Original GPS transmissions per run | 18.8 | 80.6 |
| Waiting copies at minute ten | 7,013 | 307 |

Timely group delivery improved in every pair. More position packets made it onto the air despite the new GPS check. The network had fewer queued relays competing for transmission. The ACK count went down in two layouts and up in two. A separate [sparse test](EF27-TRIAL.md#where-it-fails) lost its only path when a needed relay stood down. This combined test uses a one-job minimum and full handheld adoption. It cannot tell us the impact of either policy by itself, or whether a real deployment would improve. Both changes are offline experiments. The web presets still model the reference firmware.

The [paired results](out/turnover-ef27.csv) also report distinct sender and recipient pairs with at least one private position delivered within 30 seconds (`fixPairs30`). That count does not measure how fresh a friend's last known position is.

```sh
node scripts/turnover_study.mjs --ef27 > out/turnover-ef27.csv
```

### How to compare airtime

Upstream adds modeled airtime around grid cells in 15-minute bins. The browser can now add up the lengths of **detectable transmissions that actually started in the simulation** at one listener in the trailing 60 seconds. It counts the portion of each frame inside the window, including warm-up. Waiting jobs contribute zero. Relay share is the percentage of that sum spent forwarding. Origin retries remain origin traffic.

If three radios transmit together for one second, the listener detects one busy second and three signal-seconds. The two extra seconds quantify overlap. They cannot identify lost packets. **Channel busy** counts each instant once. **Channel use** uses the simulated receiver’s completed packet accounting, which can miss overlapping signals. Compare each measure only with data collected the same way. The [airtime audit](OCCUPANCY.md) covers the field comparison.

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
