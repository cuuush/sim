# When 125 people press Send

**Try MediumTurbo alongside MediumFast in a coordinated field test.** During the seven-stage texting surge, MediumTurbo cut the average 95th-percentile wait from 69.1 s to 31.0 s. Its messages reached 54.8% of intended recipients on average, compared with 64.5% on MediumFast. ShortFast also merits a trial where range allows. Keep the [official EF Mesh settings](https://efmesh.com/docs/recommended-settings.html) on the public channel. Changing modem presets requires coordination.

[Open the simulator](https://cuuush.github.io/sim/) and select **Traffic → 25% rush**. Select a listening point and tap **2:00 surge**. Open **Settings** to change the modem and compare the saved **Results**. Switching modem or traffic profile restarts the clock at 0:00. See the [live traffic audit](TRAFFIC-AUDIT.md) for the distinction between peak local occupancy and the fleet median.

See the [500 and 800 radio comparison](GROWTH.md) for the slower group chat, worst-case demand and different numbers and heights of camp clients.

## What happened on the opening layout

In the default seven-stage layout with MediumFast, three relay hops and seed 42, 125 different people requested a 60-byte broadcast at exactly 2:00. **13 radios started sending in the first second, 113 within a minute and all 125 by the end of the run.** Queues, random backoff and channel sensing spread out the starts. Those broadcasts reached an average of 62.4% of the other 499 handhelds. This is a deliberately synchronized stress test. There are no local measurements establishing how frequently that happens.

Each entry below is the busiest trailing minute recorded by a passive, backpack-height receiver. The receivers neither transmit nor appear on the map. Overlapping detectable signals count once at each location, including collisions.

| Location | Stationary | Walking | Walking and sending |
|---|---:|---:|---:|
| Ranch Arena | 28.7% | 57.7% | 89.3% |
| Sherwood Court | 38.1% | 58.5% | 88.5% |
| Tripolee | 31.2% | 52.6% | 84.4% |
| The Observatory | 41.2% | 74.5% | 97.0% |
| Honeycomb | 27.3% | 54.2% | 78.6% |
| Carousel Club | 37.2% | 57.5% | 83.0% |
| Grand Artique | 41.9% | 72.4% | 94.9% |
| Entrance | 39.7% | 58.1% | 84.0% |
| GA camping | 28.7% | 43.7% | 60.9% |

The median handheld was busy for 28.0% of the four minutes when stationary, 43.3% when walking, and 54.1% when walking and texting. Under the surge, local load gates held 560 of 620 position updates. A quiet corner of camp can coexist with a saturated stage.

## Seven-stage comparison

Each preset faced 375 extra broadcasts across seeds 42–44. Within a seed, the same people sent messages at the same requested times. The opening layout uses 500 handhelds, 50,000 attendees, five 3 m camp clients at 24.5 dBm, 59-byte GPS frames, 39-byte proof ACKs, three relay hops and 20 dBm on handhelds. Each run has one minute of warm-up followed by four scored minutes. An additional minute allows the queues to drain. No diagnostic probes enter this measurement.

| Preset | Started in 60 s | Started by cutoff | Mean P95 wait | Surge reach | Positions held |
|---|---:|---:|---:|---:|---:|
| ShortFast | 375 | 375 | 16.7 s | 56.6% | 30.9% |
| MediumTurbo | 374 | 375 | 31.0 s | 54.8% | 55.3% |
| MediumFast | 340 | 375 | 69.1 s | 64.5% | 85.8% |
| LongTurbo | 226 | 342 | 151.6 s | 58.7% | 95.4% |
| LongFast | 170 | 281 | 161.1 s | 43.4% | 98.6% |

Reach counts successful decodes across 375 × 499 intended handheld recipients, including zero deliveries for requests that never started. Wait averages the three run-level 95th percentiles of queue time to first transmission among surge requests that started. Position holds cover all updates due in the four scored minutes. Shorter airtime generally reduces delay. MediumTurbo sacrifices about 3 dB of modelled sensitivity relative to MediumFast, so test the farthest campground routes in both directions. Three layouts give little certainty about small differences.

## Three-headliner stress case

For comparison, the earlier layout concentrates all stagegoers at Ranch Arena, Sherwood Court and Tripolee in a 43/30/27 split. It retains the earlier spatial sampler and five listening points. Both studies use the same corrected queue timing. Differences reflect both the layout and the position of individual radios.

| Preset | Started in 60 s | Started by cutoff | Mean P95 wait | Surge reach | Positions held |
|---|---:|---:|---:|---:|---:|
| ShortFast | 375 | 375 | 17.4 s | 59.3% | 37.0% |
| MediumTurbo | 375 | 375 | 27.6 s | 59.1% | 57.0% |
| MediumFast | 345 | 375 | 70.5 s | 63.7% | 85.8% |
| LongTurbo | 230 | 322 | 143.9 s | 53.4% | 92.6% |
| LongFast | 180 | 279 | 150.8 s | 44.2% | 97.0% |

## Reproduce the 90 runs

Run these commands from the repository root with Node 20 or later.

```sh
node scripts/local_study.mjs --festival > out/venues.csv
node scripts/local_study.mjs > out/local.csv
```

The [seven-stage data](out/venues.csv) and [three-headliner data](out/local.csv) include peak times, text delivery, position holds, waits and estimated battery hours. The `text_*` columns cover all public broadcasts. The `surge_*` columns cover the simultaneous requests alone. Crowd movement, attenuation and device scheduling use [model assumptions](SIMULATION.md). The 1× rate assumes an average of 0.66 messages per person per hour. Adjust that rate in Traffic settings. A four-minute stress test cannot establish weekend battery life.
