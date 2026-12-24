# Reproduce the historical radio audit

Run these commands in a separate checkout of [cfa54c6](https://github.com/cuuush/sim/tree/cfa54c6). Some tests in this study instrument the exact earlier packet engine. New forwarding rules and radio identity slots changed those assumptions. For current runs see the [festival-wide study](../FESTIVAL.md).

Use the repository root, Node 24 and Python 3.10 or newer. The numerical runs use only standard libraries. They read the packaged site, canopy and path grids and write CSV or JSON. An entire sequential rerun can take tens of minutes. The report and archived numerical results are ready to inspect without rerunning anything.

The reference implementation is [cuuush/sim at d39fe16](https://github.com/cuuush/sim/tree/d39fe169145440d8a2b83e81e2b86a6f4b35fbcd). The separate [EF27 firmware source at 5741a58](https://github.com/efmesh/firmware/tree/5741a58a2dc2ce1524216333269a92b35c20f146) was reviewed for behavior. These scripts do not execute embedded firmware. The web code and its precomputed path bundles remain unmodified.

## Quick checks

```sh
node --test --test-isolation=none simtests/radio-audit.test.mjs
python3 scripts/radio_summary.py
node scripts/radio_failure.mjs
```

The Python check reads the supplied CSVs. It verifies 35 archived Back 40 control rows, the extra radio switched off, 315 matched radio configurations under two forwarding policies, 20 capture controls and 15 repeat controls. It rewrites the two summaries and paired intervals. The last command prints the specific sixth-send intervention on layout 74.

## Full experiment

The commands below regenerate the datasets in place. Use a fresh copy to preserve a separate reference for comparison. The two layout sweeps, the model and repeat runs, and the receiver reruns support optional numerical seed arguments. For example, run `node scripts/radio_holdout.mjs --opaque 74` to print one layout. Keep the complete 35 layouts for the Python checks.

```sh
node scripts/radio_holdout.mjs > out/radio-holdout.csv
node scripts/radio_holdout.mjs --opaque > out/radio-opaque.csv
node scripts/radio_audit.mjs > out/radio-audit.csv
node scripts/radio_repeats.mjs > out/radio-repeats.csv
node scripts/radio_failure.mjs > out/radio-failure.json
node scripts/radio_feedback.mjs > out/radio-feedback.csv
node scripts/radio_capture.mjs > out/radio-capture.csv
node scripts/radio_growth.mjs > out/radio-growth.csv
node scripts/radio_hardware.mjs > out/radio-hardware.csv
node scripts/radio_geometry.mjs > out/radio-geometry.json
node scripts/radio_raster.mjs > out/radio-raster.json
node scripts/radio_forest.mjs > out/radio-forest.json
node scripts/radio_ground.mjs > out/radio-ground.json
python3 scripts/radio_summary.py
```

To rebuild the optional offline HTML with its chart and embedded data downloads, install Pandoc and run `python3 scripts/radio_report.py`. The generated file is `out/radio-report.html`.

## Reading the evidence

- **Holdout and opaque** contain the same nine configurations in each of 35 layouts. The summary and paired results exclude the original five layouts. The field `via_extra` counts first decoded forward routes that include the added radio. The field `ack_via_extra` counts first successful replies using it. The far endpoint is the Kilowatt friend when the extra radio sits in Back 40, and the Back 40 sender when it sits in Kilowatt. The margin in dB equals received dBm minus the assumed threshold. Positive means above threshold, before contention. TX seconds sum entire recorded probe and reply events, even simultaneous transmissions.
- **Audit** includes 11 paired assumptions plus the switched-off control and two-hop Turbo control for each original layout. Geometry counts refer to unordered pairs. Direct threshold changes count both directions relative to the same published placement. The muted candidate's radio matrix still contains the last row. Only the packet engine disables the candidate. Its direct threshold counts therefore represent potential links if powered.
- **Repeats** hold positions, people and vehicle grids fixed. The traffic axis reseeds the scheduler, demand and associated role draws with a fixed 100% relay fraction. The shadow axis changes only the pair field. The cases are correlated within each of five layouts.
- **Failure and opaque** apply narrowly scoped experiments to a copy of the packet engine in memory. The first bypasses one specific cancellation. The second changes how third parties treat opaque unicast duplicates and exhausted hops and how the first matching decoded ACK removes a queued request. Endpoint scores remain comparable. Opaque last-hop overhearing by a third party is omitted, so this experiment must not be used to estimate network-wide physical decodes. The scripts check that source insertion points remain unique.
- **Capture** scans a frozen event trace for potentially different decodes. **Feedback** runs the queue again with the corresponding alternative rule. `probe_outcomes` uses A for received and confirmed, H for heard only and a dash for missed. The lock stress case imposes full-frame occupancy after a clean 28.25-symbol acquisition. The sum case tests actual simultaneous overlaps in linear power. The default frequency and timing assumptions remain fixed.
- **Growth** verifies that every original pair has the same matrix loss at every matching waypoint before comparing the fleet sizes. The reindexing is a controlled diagnostic for this specific growth step.
- **Hardware** substitutes typical silicon thresholds on the receiving side of the five camp downlinks. **Geometry** includes direct paths, theoretical ground contact, density saturation and growth. **Ground** evaluates independent complex two-ray fields. **Forest** holds all other losses fixed. **Raster** compares the 12 m signal samples against off-grid calls to the same model.
- **Field log** is a blank worksheet. Use a row for every attempted message, including failed sends. Keep local test IDs unrelated to real participant identities.

The archive contains numerical source files, tests, relevant data grids, license, source notes and the report. The interactive simulator and unrelated historical studies are available in the full repository.
