# Forest Mesh

**[Open the live Electric Forest simulator →](https://cuuush.github.io/sim/)**

Test Meshtastic radio settings on your phone or desktop with no installation. Tap a radio to preview its reach, then use **Transmit** to replay one message. Open **Traffic** to watch moving crowds and compare local airtime across seven stages, the entrance and GA camping.

The starting scenario puts 500 backpack radios among 50,000 people and five elevated camp clients in Rothbury. It uses a hand-aligned 2025 festival layout, measured terrain and an estimated tree canopy.

- [What happens when 125 people text together](TRAFFIC.md) · [Seven-stage runs](out/venues.csv)
- [Results and radio model](FIELD.md) · [Methods, data and hardware](SIMULATION.md) · [Code review of efmesh/sim](REVIEW.md)
- [Preset sweep](out/festival.csv) · [Traffic sweep](out/load.csv) · [Camp obstruction study](out/camp.csv)

[![Open Forest Mesh during a stage change with nine local channel readings](charts/forest-mesh.png)](https://cuuush.github.io/sim/)

## Run locally

Serve the static files from the repository root.

```sh
python3 -m http.server 3000 --directory web
```

Open [localhost on port 3000](http://localhost:3000/) in a current browser, or use the computer’s LAN address on a phone on the same network. A static host can serve the contents of `web/` directly. No npm install, firmware, broker, radio, or external map token is needed. Simulation runs in a Web Worker on your device. The optional aerial layer loads on demand.

## Publishing updates to GitHub Pages

GitHub Pages serves the root of the [`gh-pages` branch](https://github.com/cuuush/sim/tree/gh-pages). After committing changes to `festival-radio`, publish the contents of `web/` at the root of `gh-pages`. Each push to that branch triggers a [Pages deployment](https://github.com/cuuush/sim/actions). Changes on the source branch alone do not update the live site.

## Trace a broadcast

1. **Tap a sender** on the Signal layer. The [quiet broadcast preview](charts/reach-mobile.png) colors each radio by the number of relays needed for its first copy. Choose **Inspect hops** and tap a distant radio to see the route. One relay means two radio links. A missed packet has no successful path.
2. **Transmit** to everyone, to one radio, or to a group. Five people means the sender and four other handhelds. Shuffle the group or tap a member to replace them on the map. A group uses one broadcast, with no individual acknowledgments. Other radios can still relay it. **Reply to group** starts a fresh test from a member who received the message.
3. **Propagation only** silences other traffic. Turn it off to include competing broadcasts, DMs and automatic updates. A direct message can arrive even if its acknowledgment fails.
4. **Pause or scrub the replay** to follow each send and decode. Step through transmissions, tap a radio, or open **Details** for the actual forwarding order, first decoded route and reasons for misses. The eight test times expose different contention outcomes. Auto stretches short events for visibility. Choose 1× to keep the simulation clock at real time.
5. **Scenarios** starts a new layout. Try Lone camper or Opposite corners. Close the replay to keep editing that layout. Pinch to zoom, drag radios or use the 5 ft shortcut. **Inspect link** plots terrain, vehicles, foliage and the Fresnel zone.

## Test a stage change

**Traffic** offers stationary activity, moving stage crowds and a 25% texting surge. By default 125 different radios request a text simultaneously at 2:00 during a stage change. The live chart compares channel occupancy over the previous minute at one site and the median across handhelds. [Settings](charts/load-mobile.png) adjusts the modem, frame size, relays, movement thresholds, text rate, burst size and spread. **Compare presets** reruns the same demand across ten modems.

**Crowd & radios** controls population, stage shares, parking, camp clients and hop limit. Open the network and battery report for fleet statistics. The model guide exports JSON.

All results are simulated. The map uses physical path estimates and packet events. Its animated signal contours show strength during airtime. They cannot resolve individual reflections or predict delivery without field measurements.

## Reproduce the comparisons

Run from the repository root with Node 20 or later. The [current traffic study](TRAFFIC.md) compares 90 runs with and without stage changes. Supply a list of seeds after the optional flag to run a subset.

```sh
node --test simtests/*.test.mjs
node scripts/local_study.mjs --festival > out/venues.csv
node scripts/local_study.mjs > out/local.csv
node scripts/camp_study.mjs > out/camp.csv
```

The original preset and rate sweeps used [this earlier scheduler and layout](https://github.com/cuuush/sim/tree/716d3e1). Use that revision with `scripts/study.mjs` and `scripts/load_study.mjs` to reproduce the archived values in FIELD.md.

After changing geometry or radio paths, run `node scripts/build_paths.mjs` to regenerate the five optional path caches. They store physical losses and received power. Every packet run uses the current settings. With the local server running, [the browser test](scripts/check_ui.py) uses Python Playwright and Chromium to exercise touch input and desktop controls.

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
