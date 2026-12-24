# Mobile performance and result equivalence

[Open Forest Mesh](https://cuuush.github.io/sim/) · [Read the raw timings](out/festival-mobile.csv) · [See the radio study](FESTIVAL.md)

## What changed

- **Start and select.** The browser preloads site grids and compiles the worker while the map loads. In propagation-only mode, the worker runs the eight packet trials immediately and defers the four-minute background and battery calculation until the report opens. The export includes those loaded results only once calculated.
- **Radio paths.** Unchanged card-to-card paths use cached symmetric rows. Moving a camp radio recomputes the affected links. The terrain pass skips intermediate calculations that would be discarded behind an obstructing ridge. Reflection, body, vegetation and vehicle terms stay available in the path report. Detailed attribution arrays are created when a sensitivity study needs them.
- **Traffic.** Per-waypoint receiver lists avoid decoding thousands of sub-threshold copies. All simultaneous signals still participate in the interference calculation. Traced probes retain evidence for below-threshold receivers. A rolling window replaces the four-minute matrix of one-second occupancy counters. The nine passive receivers resample moving paths every 15 seconds and reuse exact changes to crowd density on subsequent modem tests.
- **Phone display.** Traffic borrows movement snapshots from the worker, eliminating a duplicate 50,000-person walk on the main thread. Margin arrays transfer to the UI. The worker releases its copy of the completed traffic report. The UI retains two recent results during Traffic, skipping oversized runs and checking exact settings, radio positions and every attendee coordinate before reuse. Leaving Traffic clears that history. A replay can skip an idle map redraw without skipping a transmission, playhead update or seek.
- **Memory.** Reusing a 2,520 × 2,520 overview avoids allocating another roughly 25 MB canvas on every mast or fleet change. The 800-user occupancy test allocated about 414 kB of numeric buffers, down from 1,955 kB. This is one subsystem, excluding object overhead, map textures and the rest of the browser. Traffic can still use substantial memory.

## Browser comparison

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

## Checks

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
