# Who moves when a set ends?

At Electric Forest, the stages rarely empty together. On Friday, June 26, 2026, the 9 pm Sherwood Court set ended at 10:15 pm. Tripolee ran to 10:45 pm and Ranch ran to 11 pm. See the [official timetable](https://electricforest.com/set-times/) and [text schedule](https://plursky.com/past/electric-forest-2026/).

## Choose a question

- **During sets** spreads departures across ten minutes. At 5%, one in twenty people in each stage audience starts walking during that window. Some reach another stage before others leave.
- **One set ends** replaces the departure rate at the selected stage. By default 40% leave over five minutes, with the most departures around 90 seconds. The other 60% stay. Other stages keep their usual rate.
- **All sets end** applies the five-minute departure share to each stage on the 2026 map. Set it to 100% to stress the network. **Gradual** spreads 20% of each audience over 15 minutes. A ten-minute run shows only part of that window.

The 5% and 40% defaults are **test assumptions**. No Electric Forest counts establish either rate. Change one slider at a time while keeping the fleet and text demand fixed. A slider applies to the people at a stage, including those without radios. A small sample of handhelds can move at a very different rate.

## A ten-minute example

This example uses 50,000 people, 500 handhelds, the mapped 2026 venue, crowd seed 2025 and radio seed 42. The last column measures straight-line displacement from the starting point at minute ten. A Smart Position request also depends on fix timing, the last reported location, channel settings and firmware checks.

| Crowd | Movement | People who left a stage | Handhelds that moved | Handhelds at least 200 m away |
| --- | --- | ---: | ---: | ---: |
| Afternoon | During sets | 1,052 | 9 | 5 |
| Afternoon | Sherwood Court ends | 2,522 | 28 | 24 |
| Peak night | During sets | 2,250 | 17 | 10 |
| Peak night | Sherwood Court ends | 6,345 | 55 | 48 |

In the afternoon, Sherwood starts with 4,200 people. Changing its departure rate from 5% to 40% adds 1,470 walkers. At night its audience is 11,700 and the same change adds 4,095 walkers. People leaving early may already be at another stage by minute ten.

## Is 5% walking at once?

The slider controls how many **start** a trip. How many are still going depends on distance and speed. We held the 50,000 people and their routes fixed, then tried 20 samples of 500 radio wearers. We counted the radios on the way each second. The mean covers the first ten minutes. Peak counts give the range of each layout's busiest second.

| Crowd | Movement | Mean walking at once | Share of 500 | Peak counts |
| --- | --- | ---: | ---: | ---: |
| Afternoon | During sets | 5.3 | 1.1% | 5–16 |
| Afternoon | Sherwood Court ends | 16.3 | 3.3% | 15–32 |
| Peak night | During sets | 12.2 | 2.4% | 16–32 |
| Peak night | Sherwood Court ends | 44.2 | 8.8% | 48–68 |

With radio seed 42 at night, 55 handhelds left a stage when Sherwood ended. As many as 51 were walking at once and 44 were still in transit at minute ten. People near the front must cross a dense floor before covering much distance. The [GPS trigger](GPS-DYNAMICS.md) is displacement from the last accepted position, so someone can spend minutes walking without sending.

Run [the walker count](scripts/set_walkers.mjs) with `node scripts/set_walkers.mjs` to reproduce the [80 rows](out/set-walkers.csv) for radio seeds 42–61. This checks variation in who has a radio. It does not estimate uncertainty in the actual departure rates, paths or pace.

## How the model works

1. The simulator ranks people separately on each floor, then selects the nearest whole number for the chosen percentage. Increasing the share adds walkers without changing existing routes. People at camp and on paths, fixed beacons and manually placed radios stay put. The [gate audit](SITE-AUDIT.md#crowd-bottlenecks) explains what this means for congestion studies.
2. Half the people use choices shared within a 10 m square on the same floor. The other half choose individually. Nearby friends can leave together or split up. Group membership never forces a distant friend to move. Other stages attract walkers in proportion to their initial audience weights. A custom layout with only one stage populated sends walkers to the next stage in the list.
3. Walkers approach a nearby entrance, follow connected paths and reach different points on the next dance floor. The simulator checks routes against stage barriers and [estimated vendor, truck and building footprints](STRUCTURES.md). It leaves a person in place if no safe route exists. Each route has its own offset within the trail.
4. Free walking speed ranges from 1.09 to 1.59 m/s. The starting density in a 12 m square reduces speed using the [Weidmann relation](https://transp-or.epfl.ch/documents/technicalReports/PedCTM_2013.pdf#page=8). The slowdown decays with a two-minute time constant. The spread of speeds and recovery time are assumptions.
5. GPS fixes and live radio dots follow the route at the requested time. Moving links use the nearest five-second pose, within about four metres of travel at maximum speed. Crowd density uses the nearest minute and passive receiver paths use 15-second samples. Departures stop after ten minutes. People already walking finish their route. Radios, queues and position timers continue after the last person arrives.

The badge and the wave stay at the radio position used when that packet went on air. A walking dot can move ahead of its badge. Between radio samples, the colored field interpolates estimated signal strengths. The speed of the expanding wave is an illustration. To keep the map responsive, the background figures and density display interpolate between minute positions. A figure can cut a corner that its radio follows on the path.

## What evidence is missing?

[Dance-event tracking in Amsterdam](https://doi.org/10.1140/epjds/s13688-021-00292-9) showed bursts of activity and changes in behavior around external events. [Roskilde Bluetooth observations](https://arxiv.org/pdf/1306.3133) found recurring nearby groups at roughly 10 m detection range. Neither study establishes departure percentages, group coordination, or the five-minute pulse shape at Electric Forest.

This model omits bathroom and vendor trips, late arrivals, individual collision avoidance, changing bottlenecks and the day’s actual artist schedule. Overhead canopy coverage alone does not identify walkable ground. Estimated path widths, entry points and floor geometry need field checks. To calibrate the largest uncertainties, count people leaving a stage through each exit in 30-second bins before and after a set. Compare with aggregate radio fix and transmission counts over the same window.

Verify movement with `node --test --test-isolation=none simtests/set-motion.test.mjs`. Run `node scripts/set_dynamics.mjs day 0` or `node scripts/set_dynamics.mjs night 0` to compare the matched network runs.
