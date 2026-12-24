# Forest Mesh

**[Open the live Electric Forest simulator →](https://cuuush.github.io/sim/)** · [Play Back 40 to GA](https://cuuush.github.io/sim/?scenario=back40)

Simulate 10 to 1,000 backpack radios among 50,000 festivalgoers on your phone or desktop. Tap a radio to see its estimated direct range. Tap the pie chart to find missed areas and compare modem and hop settings. Select one person, a group or everyone, then tap **Transmit** to watch delivery.

Open **Traffic → Chat** to watch stage crowds move while a quarter of radio users text over a minute. Use the slider to grow from 500 to 800 radios. Tap **5 camp · 10 ft** to change beacon count and height. **Results** compares runs and lets you jump to the busiest local minute. Try **25% rush** and **All send** to stress the channel.

- [Test the Back 40 to GA route](https://github.com/cuuush/sim/blob/festival-radio/BACK40.md) with a canopy-height camp beacon. Check both deliveries and acknowledgments.
- [Review the traffic model](https://github.com/cuuush/sim/blob/festival-radio/TRAFFIC-AUDIT.md) and [tree coverage](https://github.com/cuuush/sim/blob/festival-radio/TREES.md).
- [Compare 500 and 800 users](https://github.com/cuuush/sim/blob/festival-radio/GROWTH.md) across 160 simulated runs.
- [Check camp hardware, battery and Higher Love coverage](https://github.com/cuuush/sim/blob/festival-radio/BEACONS.md) in both directions.
- [Compare modem presets during a surge](https://github.com/cuuush/sim/blob/festival-radio/TRAFFIC.md). These are planning estimates that need field testing.

[Web simulator and instructions](https://github.com/cuuush/sim/tree/festival-radio) · [Simulation results](https://github.com/cuuush/sim/blob/festival-radio/FIELD.md) · [Model and assumptions](https://github.com/cuuush/sim/blob/festival-radio/SIMULATION.md)

[![Open the simulator during an Electric Forest stage change](https://raw.githubusercontent.com/cuuush/sim/festival-radio/charts/forest-mesh.png)](https://cuuush.github.io/sim/)

## Original Python simulator

Synthetic Electric Forest simulation for EF Mesh 2027. Results and recommendations: **REPORT.md**.
It is the evidence behind the firmware position settings and the broker's per-IP limits. GPL-3.0-or-later, Copyright (C) 2026 EF Mesh contributors (`LICENSE`;
it runs the GPL efmesh-ingest code in-process). Overview of all EF Mesh repos: `docs/HANDOVER.md` in efmesh-deploy.

Everything is synthetic: the stage polygons, camps and gateway sites are FAKE (invented near
Rothbury, MI) and every packet is generated. Nothing here touches a network, a broker or a radio:
the ingest is the real `efmesh_ingest` code from `~/code/efmesh-ingest`, called in-process.

- `efsim/geo.py`       FAKE layout: 6 stage areas, 2 wander areas, 30 camps, 30 trusted gateways
- `efsim/schedule.py`  FAKE 4-day set times with nightly headliners
- `efsim/crowd.py`     1,200 node carriers: camp/stage/wander choices, walking, batteries, dropouts
- `efsim/firmware.py`  per-node firmware behaviour (PLAN F1/F6/F10/F13/F15 + firmware master 7e9e4b7
                       congestion scaling, channel-util gates, 2.8 stationary floor)
- `efsim/radio.py`     LoRa airtime formula (MediumFast) + managed-flood hop model
- `efsim/sim.py`       main loop: crowd -> packets -> airtime + envelopes -> real Ingestor -> public JSON
- `efsim/analysis.py`  accuracy, lag, suppression and airtime metrics
- `efsim/abuse.py`     spoofing public gateway + floods, alerts through the real `MqttIngest._count`
- `efsim/cgnat.py`     per-IP nftables limits (broker deploy/nftables-efmesh.nft) vs gateways sharing one IP
- `simtests/`          model unit tests;  `bugs/` failing test cases for efmesh-ingest issues (expected to FAIL)

Run (uses the efmesh-ingest venv; waits for 1-min load < 12, runs under `nice -n 10`):

    ./sim.sh -m pytest -q simtests        # 19 model tests
    ./sim.sh -m pytest -q bugs            # 4 ingest bug cases, all FAIL on efmesh-ingest a0ebf34
    ./runs.sh                             # every scenario in REPORT.md (~1 h on an idle Mac), out/*.json
    ./sim.sh run_cgnat.py                 # CGNAT / Starlink study, out/cgnat.json
    /usr/bin/python3 plots.py             # charts/*.png + out/summary.json (matplotlib, system Python)

Single run: `./sim.sh run_sim.py --fw efcell --bits 18 --name x [--no-pipeline] [--variants]`
EF27 as decided 12-22 (REPORT section 8): `--bits 19 --sec-own --sec-keepalive 1800 --smart-min-s 300
--smart-min-m 200`; `--small-stages --xstage` adds two FAKE small stages and records where counted nodes stood.
(`--help` lists the sensitivity knobs: hop limit, smart interval, range, gates, event mode).
Seeds are fixed, so a rerun gives the same numbers. Docker is not used.
