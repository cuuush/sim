# Mobile performance and result equivalence

[Open Forest Mesh](https://cuuush.github.io/sim/) · [Read the raw timings](out/festival-mobile.csv) · [See the radio study](FESTIVAL.md)

## Panning and pinching during Live traffic

[Frame timings](out/mobile-gestures.csv) · [Benchmark](scripts/profile_gestures.py) · [Earlier build](https://github.com/cuuush/sim/tree/ada6385)

Each cell is a median across three runs at 393 × 852, device pixel ratio 2, in headless Chromium 156. Each path has 48 animation frames with touch input sent through the map’s pointer handlers. The last column gives the median of the three 95th-percentile frame intervals. Lower intervals are better.

| Camera path | Map fps before → after | Live fps before → after | Live p95 before → after |
|---|---:|---:|---:|
| Festival overview | 11.7 → 54.3 | 11.7 → 54.3 | 116.7 → 33.3 ms |
| Pan over parking | 13.6 → 58.8 | 13.6 → 58.8 | 100.0 → 16.8 ms |
| Stage pinch | 18.5 → 56.5 | 18.5 → 58.8 | 100.0 → 16.7 ms |
| Close pinch | 16.8 → 56.5 | 17.1 → 60.0 | 100.0 → 16.7 ms |

The benchmark checks that the actual worker and Live clock keep advancing. Frames over 34 ms in Live fell from 522 of 576 to 6 of 576. The slowest updated Live interval was 83.4 ms. Different frame rates span different amounts of simulated time and encounter different on-air packets. The CSV includes the time and transmission counts. No canvas readbacks are forced. These measurements cover the active gesture only. The earlier 122 ms result below measured a different workload. Compositor speed, memory pressure, initial loading and the cost of restoring full detail on a physical phone can differ.

During a gesture, the app uses a lower resolution for the map and effects, a temporary background capped at 3 MiB and cached parking artwork up to 6 MiB. It redraws fine detail when input stops. The moving crowd and radio overlays use the current camera. The map batches arriving RF grids into one refresh per frame. These rendering changes leave packet times, receiver thresholds, vehicle geometry and propagation calculations intact.

The worker checks actual radios first. It then sends real field samples in increasing distance from the sender. The first batch contains 256 cells. The rest appear as they finish. Sorting and progress messages add some work. The completed field matched all 44,100 values of the original scan in [the equivalence test](simtests/coverage-progress.test.mjs). The signal preview and packet replay use different clocks.

Run in a checkout with Chromium and Python Playwright. The benchmark uses the source modules so it can observe the same private map object on both revisions.

```sh
mkdir -p out/raw/gesture-base
git archive ada6385 web | tar -x -C out/raw/gesture-base
python3 scripts/profile_gestures.py --frames 48 --runs 3 --root out/raw/gesture-base/web
python3 scripts/profile_gestures.py --frames 48 --runs 3
```

## Pinch zoom at Ranch Arena

<img src="charts/crowd-stage.png" width="285" alt="Ranch Arena crowd with radio 001 selected on a 20 ft scale"> <img src="charts/crowd-close.png" width="285" alt="The same radio with its wearer on the 5 ft scale">

The map used to draw each new outfit in the middle of a zoom, resize the artwork at several thresholds, then draw vector shapes for each person at close range. The new renderer downloads two static WebP sheets after the first map paint. The overview fades into small figures. In dense areas the renderer copies the visible figures into one image per frame. It reuses a padded image for stationary crowds. Walkers still move between the same simulated positions. Close-ups use the detailed sheet with walking and dancing poses. The 50,000 attendees, positions, propagation loss and packet schedule are unchanged.

[Per-frame measurements](out/festival-zoom.csv) · [Run the comparison](scripts/profile_zoom.py) · [Baseline](https://github.com/cuuush/sim/tree/c865671)

| Camera test | Earlier | Updated |
|---|---:|---:|
| Full zoom in and out, total for 84 redraws | 8,981 ms | 3,861 ms |
| Slowest redraw on that sweep | 1,115 ms | 122 ms |
| Reversing across detail thresholds, total for 32 redraws | 3,500 ms | 1,394 ms |
| Slowest redraw during reversals | 882 ms | 66 ms |
| Walking crowd, 60 overlay redraws at six scales | 4,202 ms | 744 ms |

Each row is the median of three paired trials in headless Chromium 156 at 393 × 852 and device pixel ratio 2. The trials alternate the order of the two builds. Both render the same peak-night layout at the front of Ranch Arena with 500 handhelds and five camp radios. The walking test interpolates two snapshots and excludes packet effects. Each draw forces canvas rasterization by reading one pixel. Timings exclude downloading and preparing the sheets, app startup, RF calculations and display latency. They measure work on this host. Actual phone frame rates and memory pressure can differ.

**Tradeoffs.** The two downloads total 739,374 bytes, about 9.2 MiB decoded to RGBA. Pre-scaled small figures use another 2.9 MiB. The temporary dense-crowd buffer is limited to one megapixel plus a canvas of the same size. The mobile map keeps the 1,260 px crowd and 840 px parking overviews between zooms, about 8.75 MiB together. At extreme magnification the 64 px artwork softens. Dense crowds use simplified shapes, with positions rounded to the nearest display pixel before scaling. If both images fail, small marks still show each visible person. Layers can be switched off without losing the simulation.

Run from the repository root with Chromium and Python Playwright. Regenerate the committed sheets with `python3 scripts/build_people.py` only after changing the original [artwork](web/attendee-art.mjs).

```sh
mkdir -p out/raw/zoom-base
git archive c865671 web | tar -x -C out/raw/zoom-base
python3 scripts/profile_zoom.py --reference out/raw/zoom-base/web --runs 3 --raw
```

The measurements below describe earlier revisions.

## Live map and Traffic audit

The reference for this pass is [f9c360e](https://github.com/cuuush/sim/tree/f9c360e). The site stays in JavaScript and a Web Worker. The [WebAssembly SIMD experiment](scripts/wasm/README.md) matched all 342,720 tested path losses before rounding. It produced about 1.13× combined throughput on this x64 host, slowed daytime pair tracing slightly and added 19.9 MB of linear memory. That tradeoff did not justify shipping the sampler on phones.

### Render and memory checks

Three paired Chromium runs at 393 × 852, DPR 2, with 50,000 people, 800 radios and 120 synthetic transmissions. The following times are **medians for 50 draw calls**. They measure rendering on a shared host and exclude radio simulation, event timing and downloads. [Raw pairs](out/festival-render.jsonl) · [Renderer harness](scripts/profile_render.py)

| Component | Reference | Updated |
| --- | ---: | ---: |
| Crowd and parking overview, RGBA backings | 36.69 MB | 9.17 MB |
| Those two backings during close inspection | 36.69 MB | Released |
| Replay overview | 763 ms | 466 ms |
| Replay at close zoom | 277 ms | 137 ms |
| Moving crowd | 302 ms | 219 ms |
| Silent, stationary Traffic after first paint | 284 ms | 0.4 ms |
| Retained replay tiles in this fixture | 2.51 MB | 0.91 MB |

These byte counts cover the named buffers only. The overview scales the crowd and parking rasters to the phone display. Mean absolute difference was 0.086 per RGBA channel on a 0–255 scale, with a largest individual difference of 89. Compared frames at zoom 1.75, 4 and 65 and sampled replay and traffic frames matched pixel for pixel. The full-resolution terrain and vehicle grids used by the radio solver are unchanged. The traffic map still renders active waves. It skips idle frames, rejects offscreen crowd batches and defers hidden station graphs until they are visible.

### End-to-end browser runs

Fresh local Chromium 156 pages, 393 × 852 at DPR 2, without CPU throttling. In each sequence the order was reference, updated, updated, reference. The first four pages ran the full benchmark. The next four stopped after stationary traffic to check the spread in that timing. The table shows means. [Raw data](out/festival-browser.csv) · [Browser harness](scripts/profile_mobile.py)

| Operation | Pages per build | f9c360e | Updated |
| --- | ---: | ---: | ---: |
| Open to ready | 4 | 3.66 s | 3.00 s |
| Send to replay controls | 4 | 178 ms | 124 ms |
| Change sender | 4 | 218 ms | 249 ms |
| Stationary traffic, 500 | 4 | 1.39 s | 1.91 s |
| Moving chat, 500 | 2 | 4.04 s | 4.92 s |
| Moving chat, 800 | 2 | 5.73 s | 5.27 s |
| Return to 500 | 2 | 45 ms | 53 ms |
| Longest main-thread task per full run | 2 | 538 ms | 370 ms |

The 500-radio results warrant follow-up. Stationary traffic took longer on the first pair of updated pages and less time on the second pair. Moving chat at 500 took longer on both updated pages. Average long-task count rose from 31.5 to 37 per full run. Host scheduling, JIT compilation and software rendering affect these measurements. The sample is too small to establish a general speedup. Check memory pressure, responsiveness and timing on target devices before making a fleet-wide performance claim.

### One thousand radios

The [stress run](out/festival-stress.json) moved from 500 to 800 to 1,000 radios. The 800 to 1,000 step took **6.85 seconds** on a local server. With groups of five, the run delivered 11.9% of intended copies when 25% texted over a minute, then 8.3% when everyone texted at once. One layout and one timing policy make these stress examples. Both percentages agreed with the earlier uncached test. Four rapid preset changes dispatched only the already running request and the last edit. Returning to the original 500-radio result took 41 ms.

The page isolate after garbage collection had 40.5 MB of backing storage and 9.0 MB of used JS heap at 1,000 radios. These measurements exclude the worker, native allocations and GPU memory. They cannot establish a safe upper bound for a particular device. The longest observed main-thread task was 705 ms. Test sustained use, low-memory tab eviction, heat and battery on actual phones.

- **Fleet growth** reuses a packed triangle of links. All five 800-user files share their heat maps and numeric data in the original buffers, which transfer to the worker. This avoids expanding and retaining five additional 800² Float32 matrices (12.8 MB). The live signal matrices still include every pair and both directions.
- **Optional downloads** for standard growth to 1,000 contain only additional rows. The moving 800-to-1,000 set costs 3.10 MB compressed. The separate 500-to-1,000 set costs 6.45 MB. A stationary jump requests one file. Changing the order of slider stops can select different owners. The solver checks geometry, radio settings, owner IDs and crowd before reuse. Missing or unmatched assets fall back to tracing and a custom 1,000-radio movement can take a minute or longer. No packet outcome is stored in a path file.
- **Edits** reuse the unchanged part of the link matrix. Moving one person invalidates both their incident links and any other rays that could cross either altered crowd footprint. A broad edit falls back to a full trace. The worker also schedules just the next GPS poll per radio, retaining event tie order. A download writes numeric margins in blocks of 16,384 and preserves the JSON fields.
- **Equivalence** compares each full response for preview, 500 and 800 chat, 800 simultaneous senders and the MediumTurbo switch. It checks routes, poses, events, delivery masks, area statistics and all nine local airtime series. The complete 505-radio matrix after moving one wearer and the 405-radio matrix after resizing also matched. In [one shared-host CPU run](out/festival-worker.csv), retracing a move fell from 5.12 to 1.57 seconds and shrinking the fleet from 4.70 to 0.24 seconds. The 500-radio chat CPU sample was slower. Prefer repeated browser timings for overall performance.

### Reproduce the audit

Use Node 24, Python Playwright and Chromium. Compare builds serially on an otherwise idle machine. The optional Zig experiment is documented separately. The field timing check is described in the [receiver audit](RECEIVER.md).

```sh
mkdir -p out/raw/reference
git archive f9c360e web | tar -x -C out/raw/reference
node --single-threaded scripts/profile_worker.mjs out/raw/reference/web
python3 scripts/profile_render.py --reference out/raw/reference/web --runs 3
python3 scripts/profile_mobile.py --stress
python3 scripts/profile_mobile.py --root out/raw/reference/web
python3 scripts/profile_mobile.py --runs 2
python3 scripts/profile_mobile.py --root out/raw/reference/web
python3 scripts/profile_mobile.py --stationary-only --root out/raw/reference/web
python3 scripts/profile_mobile.py --stationary-only --runs 2
python3 scripts/profile_mobile.py --stationary-only --root out/raw/reference/web
```

## Earlier performance pass at f9c360e

### What changed

- **Start and select.** The browser preloads site grids and compiles the worker while the map loads. In propagation-only mode, the worker runs the eight packet trials immediately and defers the four-minute background and battery calculation until the report opens. The export includes those loaded results only once calculated.
- **Radio paths.** Unchanged card-to-card paths use cached symmetric rows. Moving a camp radio recomputes the affected links. The terrain pass skips intermediate calculations that would be discarded behind an obstructing ridge. Reflection, body, vegetation and vehicle terms stay available in the path report. Detailed attribution arrays are created when a sensitivity study needs them.
- **Traffic.** Per-waypoint receiver lists avoid decoding thousands of sub-threshold copies. All simultaneous signals still participate in the interference calculation. Traced probes retain evidence for below-threshold receivers. A rolling window replaces the four-minute matrix of one-second occupancy counters. The passive receivers (nine in the original study and 14 on the live festival map) resample moving paths every 15 seconds and reuse exact changes to crowd density on subsequent modem tests.
- **Phone display.** Traffic borrows movement snapshots from the worker, eliminating a duplicate 50,000-person walk on the main thread. Margin arrays transfer to the UI. The worker releases its copy of the completed traffic report. The UI retains two recent results during Traffic, skipping oversized runs and checking exact settings, radio positions and every attendee coordinate before reuse. Leaving Traffic clears that history. A replay can skip an idle map redraw without skipping a transmission, playhead update or seek.
- **Memory.** Reusing a 2,520 × 2,520 overview avoids allocating another roughly 25 MB canvas on every mast or fleet change. The 800-user occupancy test allocated about 414 kB of numeric buffers, down from 1,955 kB. This is one subsystem, excluding object overhead, map textures and the rest of the browser. Traffic can still use substantial memory.

### Browser comparison

Two runs per build in reference, updated, updated, reference order. Each used a new local server and a fresh headless Chromium 156 session with a 393 × 852 touch viewport, device pixel ratio 2, no artificial CPU throttle. Measurements include local host scheduling and software rendering. They do not include a cellular download or a phone's heat and power limits.

The reference was a working copy prior to the performance pass with the updated packet rules and retry timing applied. It already deferred background reports. The previous public build uses different radio rules, so it would confound a speed test. The reference snapshot is not a published release. The checked-in benchmark measures the current checkout and can also take a separate web directory via `--root`.

| Browser task | Reference mean | Updated mean |
| --- | ---: | ---: |
| Page navigation to simulation ready | 6.23 s | 2.94 s |
| Send to replay controls available | 200 ms | 97 ms |
| Change sender to node 216 | 227 ms | 285 ms |
| Stationary traffic, 500 | 2.04 s | 1.94 s |
| Moving chat, 500 | 5.74 s | 4.54 s |
| Moving chat, 800 | 7.17 s | 5.87 s |
| Return to exactly the same 500-user run | 3.35 s | 35 ms |
| Longest main-thread task per run | 1.39 s | 566 ms |

Changing sender was about 58 ms slower on average in this small sample. Traffic animation frame intervals also varied. Initial setup and a new crowd layout remain the largest delays. The 35 ms return benefits from exact reuse. An edited antenna, person, traffic setting or radio invalidates that match. Treat the two repetitions as timing observations, not stable speed guarantees.

### Checks

- The complete 505 × 505 default day and night loss matrices and 210 × 210 signal rasters matched their pre-optimization caches. Comparing 1,010 raw loss records and 202 sampled profiles also produced identical values.
- The matched 500- and 800-radio chat comparisons checked the full simulation result, including recipient masks, airtime bins, event times and all nine receivers. Both browser builds displayed 23.8% and 17.3% for these two private chat runs.
- A separate replay fixture with 800 radios and brief sends needed 53 map paints for 240 updates. Every sampled active animation frame still rendered.
- The automated browser suite exercises selection, moving a camp beacon, zooming to 5 ft, public and private traffic, routing, scrubbing, comparison history, the narrow scenario link and the desktop report.

Run from the repository root with Python Playwright and Chromium installed.

```sh
python3 scripts/profile_mobile.py --runs 3
python3 scripts/profile_mobile.py --runs 3 --slowdown 4
```

The profiler starts and stops its own temporary loopback server. For the functional browser checks, serve `web/` on port 3000 and run `python3 scripts/check_ui.py`. For deployment decisions, repeat on the actual phones and network using the same scenario seed.
