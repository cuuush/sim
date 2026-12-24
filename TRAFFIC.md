# When 125 people press Send

**Try MediumTurbo alongside MediumFast in a coordinated field test.** During the seven-stage texting surge, MediumTurbo cut the average 95th-percentile wait from 58.7 s to 28.4 s. Its messages reached 59.6% of intended recipients on average, compared with 61.7% on MediumFast. ShortFast also merits a trial where range allows. Keep the [official EF Mesh settings](https://efmesh.com/docs/recommended-settings.html) on the public channel. Changing modem presets requires coordination.

[Open the simulator](https://cuuush.github.io/sim/) and select **Traffic → 25% texting**. The clock starts five seconds before the surge. Select a location and try **Compare presets**. The peak column uses the selected location.

## What happened on the opening layout

In the default seven-stage layout with MediumFast, three relay hops and seed 42, 125 different people requested a 60-byte broadcast at exactly 2:00. **10 radios started sending in the first second, 119 within a minute and all 125 by the end of the run.** Queues, random backoff and channel sensing spread out the starts. Those broadcasts reached an average of 62.0% of the other 499 handhelds. This is a deliberately synchronized stress test. There are no local measurements establishing how frequently that happens.

Each entry below is the busiest trailing minute recorded by a passive, backpack-height receiver. The receivers neither transmit nor appear on the map. Overlapping detectable signals count once at each location, including collisions.

| Location | Stationary | Walking | Walking and sending |
|---|---:|---:|---:|
| Ranch Arena | 30.4% | 70.6% | 88.3% |
| Sherwood Court | 38.8% | 46.8% | 87.9% |
| Tripolee | 30.6% | 71.2% | 83.2% |
| The Observatory | 44.4% | 67.5% | 96.7% |
| Honeycomb | 29.2% | 50.9% | 83.7% |
| Carousel Club | 36.2% | 50.5% | 83.3% |
| Grand Artique | 40.3% | 66.0% | 94.2% |
| Entrance | 37.4% | 66.1% | 79.7% |
| GA camping | 27.9% | 45.1% | 56.0% |

The median handheld was busy for 26.0% of the four minutes when stationary, 46.6% when walking, and 55.5% when walking and texting. Under the surge, local load gates held 540 of 629 position updates. A quiet corner of camp can coexist with a saturated stage.

## Seven-stage comparison

Each preset faced 375 extra broadcasts across seeds 42–44. Within a seed, the same people sent messages at the same requested times. The opening layout uses 500 handhelds, 50,000 attendees, five elevated camp clients, three relay hops and 20 dBm on handhelds. Each run has one minute of warm-up followed by four scored minutes. An additional minute allows the queues to drain. No diagnostic probes enter this measurement.

| Preset | Started in 60 s | Started by cutoff | Mean P95 wait | Surge reach | Positions held |
|---|---:|---:|---:|---:|---:|
| ShortFast | 375 | 375 | 17.6 s | 59.8% | 36.2% |
| MediumTurbo | 373 | 375 | 28.4 s | 59.6% | 56.0% |
| MediumFast | 350 | 375 | 58.7 s | 61.7% | 82.5% |
| LongTurbo | 227 | 348 | 151.3 s | 57.2% | 95.8% |
| LongFast | 161 | 281 | 152.5 s | 44.2% | 98.8% |

Reach counts successful decodes across 375 × 499 intended handheld recipients, including zero deliveries for requests that never started. Wait averages the three run-level 95th percentiles of queue time to first transmission among surge requests that started. Position holds cover all updates due in the four scored minutes. Shorter airtime generally reduces delay. MediumTurbo sacrifices about 3 dB of modelled sensitivity relative to MediumFast, so test the farthest campground routes in both directions. Three layouts give little certainty about small differences.

## Three-headliner stress case

For comparison, the earlier layout concentrates all stagegoers at Ranch Arena, Sherwood Court and Tripolee in a 43/30/27 split. It retains the earlier spatial sampler and five listening points. Both studies use the same corrected queue timing. Differences reflect both the layout and the position of individual radios.

| Preset | Started in 60 s | Started by cutoff | Mean P95 wait | Surge reach | Positions held |
|---|---:|---:|---:|---:|---:|
| ShortFast | 375 | 375 | 16.5 s | 57.8% | 36.3% |
| MediumTurbo | 375 | 375 | 25.3 s | 58.9% | 53.8% |
| MediumFast | 346 | 375 | 65.5 s | 64.7% | 83.1% |
| LongTurbo | 228 | 335 | 139.6 s | 56.0% | 93.6% |
| LongFast | 174 | 285 | 155.5 s | 43.4% | 95.4% |

## Reproduce the 90 runs

Run these commands from the repository root with Node 20 or later.

```sh
node scripts/local_study.mjs --festival > out/venues.csv
node scripts/local_study.mjs > out/local.csv
```

The [seven-stage data](out/venues.csv) and [three-headliner data](out/local.csv) include peak times, text delivery, position holds, waits and estimated battery hours. The `text_*` columns cover all public broadcasts. The `surge_*` columns cover the simultaneous requests alone. Crowd movement, attenuation and device scheduling use [model assumptions](SIMULATION.md). The 1× rate assumes an average of 0.66 messages per person per hour. Adjust that rate in Traffic settings. A four-minute stress test cannot establish weekend battery life.
