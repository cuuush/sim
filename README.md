# Forest Mesh

**[Open the live Electric Forest simulator →](https://cuuush.github.io/sim/)**

Test Meshtastic radio settings on your phone or desktop with no installation. Try **Scenarios** to send a message across the campground or **Load test** to see how the network handles a burst of traffic.

The starting scenario puts 500 backpack radios among 50,000 people and five elevated camp clients in Rothbury. It uses a hand-aligned 2025 festival layout, measured terrain and an estimated tree canopy.

- [Results and radio model](FIELD.md) · [Methods, data and hardware](SIMULATION.md) · [Code review of efmesh/sim](REVIEW.md)
- [Preset sweep](out/festival.csv) · [Traffic sweep](out/load.csv) · [Camp obstruction study](out/camp.csv)

[![Open Forest Mesh at peak night with the selected radio at Ranch Arena](charts/forest-mesh.png)](https://cuuush.github.io/sim/)

## Run locally

Serve the static files from the repository root.

```sh
python3 -m http.server 3000 --directory web
```

Open [localhost on port 3000](http://localhost:3000/) in a current browser, or use the computer’s LAN address on a phone on the same network. A static host can serve the contents of `web/` directly. No npm install, firmware, broker, radio, or external map token is needed. Simulation runs in a Web Worker on your device. The optional aerial layer loads on demand.

## Publishing updates to GitHub Pages

GitHub Pages serves the root of the [`gh-pages` branch](https://github.com/cuuush/sim/tree/gh-pages). After committing changes to `festival-radio`, publish the contents of `web/` at the root of `gh-pages`. Each push to that branch triggers a [Pages deployment](https://github.com/cuuush/sim/actions). Changes on the source branch alone do not update the live site.

## Try a scenario

1. **Scenarios** puts the radios in place and replays one of eight messages. Try the lone camper, a return DM, opposite corners, or a stage change. Try the two 108 m camp paths to see the effect of vehicle roofs.
2. **Tap the sender or Everyone** to choose radios, change message type or move either endpoint. Use the swap arrows to reverse direction. Tap the delivery count to inspect any hit or miss. A recipient can receive a DM even when its ACK fails.
3. **Inspect link** shows the elevation profile, Fresnel zone, receiver margin and attenuation by cause. Pinch to zoom, drag a radio when zoomed in, or use the 5 ft shortcut. The fit button restores the overview.
4. **[Load test](charts/load-mobile.png)** changes the traffic rate, burst size, relay share, packet length and modem. Scrub the four-minute trace to see busy time and transmissions per second. Compare presets on the same layout.
5. **Open the bottom sheet** on a phone for the crowd split, parking, camp clients and hop limit. Advanced settings include card mix, antenna heights, body loss, position intervals and external noise. The results bar opens the battery and packet details. The model guide exports JSON.

The simulation is for comparing settings and designing walk tests. The crowd, vehicle layout and radios are synthetic. Exact placement and propagation require field checks.

## Reproduce the comparisons

With Node 20 or newer, run from the repository root. All three studies use the same RF code as the browser. The full sweep takes several minutes. A space-separated list of seeds after the script name restricts either festival study.

```sh
node --test simtests/*.test.mjs
node scripts/study.mjs > out/festival.csv
node scripts/load_study.mjs > out/load.csv
node scripts/camp_study.mjs > out/camp.csv
```

After editing radio paths or rebuilding the terrain, run `node scripts/build_paths.mjs` to regenerate the optional starting path cache. The tests compare its values with a fresh calculation.

With the local web server still running, [the optional browser test](scripts/check_ui.py) uses Python Playwright and Chromium to exercise touch input and the simulator.

## Original Python simulator

The following section describes the original grid model, which remains available for historical comparisons. The JavaScript site simulation is separate. See [the review](REVIEW.md) for fixes and remaining limits.

For local Python runs without the ingest pipeline, install `meshtastic==2.7.11` and `pytest` in a virtual environment and run `python3 -m pytest -q simtests`. For pipeline runs, point `INGEST_DIR` to a checkout of [efmesh/ingest](https://github.com/efmesh/ingest/tree/3995fa0eac86b6f5790997865507354628756476) with its test fixtures. Set `PYTHON` to the environment’s Python interpreter when using `sim.sh`. The default late start now replays crowd history. Use `--cold-start` for the historical reset.

The original EF Mesh 2027 study appears in [REPORT.md](REPORT.md).
It is the evidence behind the firmware position settings and the broker's per-IP limits. GPL-3.0-or-later, Copyright (C) 2026 EF Mesh contributors (`LICENSE`;
it runs the GPL efmesh-ingest code in-process). Overview of all EF Mesh repos: `docs/HANDOVER.md` in efmesh-deploy.

In the Python study, the stage polygons, camps and gateway sites are synthetic (invented near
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

    ./sim.sh -m pytest -q simtests        # model tests, including optional pipeline check
    ./sim.sh -m pytest -q bugs            # 4 ingest bug cases, all FAIL on efmesh-ingest a0ebf34
    ./runs.sh                             # every scenario in REPORT.md (~1 h on an idle Mac), out/*.json
    ./sim.sh run_cgnat.py                 # CGNAT / Starlink study, out/cgnat.json
    /usr/bin/python3 plots.py             # charts/*.png + out/summary.json (matplotlib, system Python)

Single run: `./sim.sh run_sim.py --fw efcell --bits 18 --name x [--no-pipeline] [--variants]`
EF27 as decided 12-22 (REPORT section 8): `--bits 19 --sec-own --sec-keepalive 1800 --smart-min-s 300
--smart-min-m 200`; `--small-stages --xstage` adds two FAKE small stages and records where counted nodes stood.
(`--help` lists the sensitivity knobs: hop limit, smart interval, range, gates, event mode).
Seeds are fixed, so a rerun gives the same numbers. Docker is not used.
