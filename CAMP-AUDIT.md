# Ten camp radios at Electric Forest

**Keep the shared MediumFast preset, three hops and ordinary Client forwarding for the field comparison.** Start with ten camp clients at about 3 m. Test potential changes with known senders and receivers on both sides of the forest. The strongest simulated gains came from changing when a handheld withdraws a queued relay, but the same rule cost deliveries in sparse coverage.

<!-- compare -->

## What to watch

The first comparison uses 500 handhelds, 10 camp clients, 50,000 attendees and five peak-night layouts. People gradually change stages. Handhelds request 330 short texts per hour across the festival, about one per person every 91 minutes. The model expects 10% public, 60% group and 30% DM. The actual windows included **274 new texts** over 50 simulated minutes. No patch was active in the reference runs.

| Local measure | Ranch Arena | GA camping |
|---|---:|---:|
| Detectable airtime | 49.36% | 38.13% |
| Estimated radio counter | 38.67% | 29.89% |

Across the whole site, the radios started **998 transmissions a minute**, including **986 relay copies** of all message classes. These rates include traffic generated earlier. At Ranch, 98.56% of the sum of detectable frame durations came from relays. That sum double-counts overlaps. The [channel audit](CHANNEL-USE.md) explains how the radio counter handles them.

Even with 60 routine texts per hour the night meter averaged 41.01% in a smaller three-layout test. More original position updates got on air, 3.73 per minute compared with 1.77 at 330 texts per hour on the same three layouts. Total relay transmissions fell from 970 to 807 per minute. At 330 per hour, removing private location sharing cut the three-layout Ranch estimate from 38.40% to 36.64%. It had a substantially larger effect in a [quieter afternoon study](DEMAND-VALIDATION.md). Turning off GPS cannot explain every busy period.

## What the experimental firmware changes

The [review patches](experiments/README.md) are off by default. **GPS gate** applies the existing client load check to smart updates triggered by a fresh fix. **Two repeats** lets an enrolled handheld withdraw a still-queued unreadable broadcast after hearing two qualifying forwards with distinct relay hints and enough hops left. Neither change introduces extra control packets or group acknowledgments. Camp clients retain the reference build.

A **depth** is the number of jobs waiting on the forwarding radio when the qualifying copy arrives, including that packet itself. Depth 1 can affect a lone relay job. Depth 2 protects it when it is the only job. Depth 2/8 tries one qualifying repeat when eight or more jobs are waiting. No criterion can prove that a hidden receiver heard the message.

| Night change | Ranch meter | Friends reached | All four reached | DM received | Mean full radios |
|---|---:|---:|---:|---:|---:|
| Unmodified EF27 | 38.67% | 330/600 | 33/150 | 96/99 | 79.94 |
| GPS gate alone | 38.49% | 341/600 | 42/150 | 98/99 | 79.43 |
| Two repeats alone | 34.23% | 522/600 | 102/150 | 96/99 | 2.34 |
| Both, depth 1 | 32.30% | 545/600 | 118/150 | 98/99 | 1.78 |
| Both, depth 2 | 37.80% | 519/600 | 105/150 | 95/99 | 2.55 |
| Both, depth 4 | 37.72% | 419/600 | 62/150 | 95/99 | 7.79 |
| Both, depth 2/8 | 37.77% | 519/600 | 105/150 | 95/99 | 2.42 |
| Both, depth 2 on half the cards | 38.43% | 445/600 | 70/150 | 95/99 | 45.99 |

**Depth 1 deserves a controlled test.** The Ranch counter fell by 3.68–8.81 percentage points across the five matched layouts. All five delivered more group copies within 30 seconds. Relay queue drops fell from 557 to 18 per minute across the fleet. The resulting spare capacity also allowed 7.54 original position starts per minute, up from 1.64. DMs received and replies confirmed differ. The original confirmed 73 of 99 DMs within 30 seconds and depth 1 confirmed 77.

**The new one-repeat option adds risk for little clear benefit.** Against depth 2, the 2/8 rule allowed 967 single-repeat withdrawals across the five night windows yet reached the same total of 519 friends. At 800 users it reached 312 instead of 301 out of 548, but DM confirmations fell from 61 to 59 of 87. A radio forwarding to an isolated friend may have a full queue too. Keep this option disabled.

## Where the result breaks

| Workload | Group targets | EF27 received | Both, depth 1 | Both, depth 2 |
|---|---:|---:|---:|---:|
| 100 afternoon, no camps | 124 | 110 | 103 | 99 |
| 100 afternoon, ten camps | 124 | 116 | 124 | 112 |
| 400 night, gradual | 284 | 196 | 264 | 275 |
| 500 night, stage crowds change | 344 | 172 | 318 | 298 |
| 500 night, 125 extra group texts in 60 s | 2,500 | 757 | 874 | 829 |
| 800 night, gradual | 548 | 188 | 276 | 301 |

With 100 radios and no camps, depth 1 cut the Ranch estimate from 22.35% to 9.87%, but four of five layouts delivered fewer copies. The [five-radio regression](simtests/ef-airtime.test.mjs) demonstrates a specific failure where the withdrawing relay was the sole bridge. Depth 2 protects that particular case but still loses deliveries in the wider sparse study. With 800 users depth 1 increased the mean Ranch estimate slightly, from 39.95% to 40.14%, while delivering more. The 125-text surge still reached only 35% of group targets by 30 seconds under the depth 1 rule.

**Before release**, compare unmodified, disabled-patch and enabled builds on actual T1000-E and X1 cards. Include a hidden receiver behind a busy bridge, split deployments and simultaneous stage changes. Keep a camp client stock in each test. Require repeatable gains in both delivery and queue behavior without worse edge coverage, DM confirmation or location freshness. Host fixtures and ARM object compilation do not establish that result.

## What can change without firmware?

- **Camp placement.** The first five sites gave 326/600 group targets and 96/99 DMs in the night test. Adding five sites for a total of ten gave 330/600 and 96/99. The extra sites also raised the GA meter from 28.05% to 29.89%. Some additional sites were in Good Life. None of these five random layouts placed a camp radio in Back 40. Check individual weak uplinks before choosing sites.
- **Height.** Raising every mast from 3 to 5 m improved [direct links](RF-VALIDATION.md) in the separate quiet check but reduced group delivery to 283/600 in these loaded trials. At 2.4 m it was 330/600. Taller antennas change who competes for airtime as well as who can hear.
- **Modem and hops.** Switching the entire fleet to MediumTurbo reduced the Ranch estimate from 38.67% to 30.30% and increased group delivery to 65.5%. Mean full queues rose from 79.94 to 88.09 radios. A lone radio changing modem would lose the shared network. Two hops gave 59.33% group delivery and cut DM delivery to 82.83%.
- **Sensitivity.** Adding a hypothetical 6 dB noise penalty reduced group delivery from 55% to 50.83%. The depth 2 change still reached 81%. This is a sensitivity test, without local noise measurements.

## Method

[Per-run data](out/camp-audit.csv) · [Summary table](out/camp-summary.csv) · [Engine harness](scripts/camp_audit.mjs) · [Aggregation](scripts/camp_summary.py) · [Source checks](experiments/README.md)

There are 286 runs across 40 workload and seed combinations. The 500-user gradual, afternoon, surge and two 100-user tests use five layouts each. The other workloads use three. The GPS sensitivity study repeats three gradual controls exactly. Reusing these layouts allows pairing and adds no independent field samples. The test seeds vary attendees, vehicle layout, radio placement, shadowing, demand and backoff. Each arm within a workload checks identical request times, senders, recipients, classes and bytes. Routine device jobs, queues and channel competition evolve independently after settings change.

- The pinned EF27 model uses MediumFast and three relay hops. Most trials assume 3 m camp clients, an approximately even T1000-E/X1 mix and full precise GPS participation among active group users. The reference is a short check-in workload, distinct from the app’s longer default text mix.
- The engine runs one minute of warm-up and then ten measured minutes, or four for the surge. A further 30 seconds of ongoing traffic gives every measured request a full delivery window. Later arrivals still exist. The score asks who received a first copy **within 30 seconds of requesting**. Unsent requests stay in the denominator. Group success requires four of four friends. The surge group column counts only the 125 extra requests per run. Its load, public and DM metrics cover the whole measured interval.
- Meters are means of once-per-second readings, with overlapping histories. Counts are pooled across requests, including multiple recipients of the same text. Mean full radios counts transmit queues at capacity across all radios. Pending counts are jobs across the fleet. Relay drops count copies, not end-to-end message failures. The fix-pair count measures directed pairs with at least one prompt precise update, without claiming a delivery probability.
- Gradual moves a portion of stage attendees. Sets end moves all modeled stage crowds toward other stages. The [movement audit](DEMAND-VALIDATION.md) documents path and site limits. The half-deployment arm chooses a seeded half in expectation. The compact GPS variant disables forest-chat copies, omits optional position fields and sets a 3,600 s base interval. Smart movement can still trigger updates.
- These short runs do not reach a guaranteed steady state. Check longer sessions, different positions, real radio history and the [limitations of remote telemetry](OCCUPANCY.md#why-a-remote-report-can-look-quieter). Small DM samples and shared relay paths limit inference. No percentage here is a forecast for the next festival.

From the repository root with Node 24 and Python 3, run the following commands. The optional 3 sets parallel workers.

```sh
python3 scripts/run_camp_audit.py 3
python3 scripts/camp_summary.py
npm ci
npm run build
```
