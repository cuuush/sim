# Forest Mesh

**[Open the live Electric Forest simulator →](https://cuuush.github.io/sim/)**

Simulate 500 backpack radios among 50,000 festivalgoers on your phone or desktop. No installation required. Tap a radio for a color-coded reach preview and select **Inspect hops** to trace a route. **Transmit** replays a message to one person, a group or everyone.

Try **Traffic → 25% texting** to watch 125 devices request a text at once during a stage change. Track local airtime at seven stages, the entrance and GA camping. Compare ten modem presets on the same layout.

[Read the traffic study](https://github.com/cuuush/sim/blob/festival-radio/TRAFFIC.md) for the settings worth field testing. All predictions use simulated traffic and estimated propagation.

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
