# How much traffic can 800 radios handle?

[Open Forest Mesh](https://cuuush.github.io/sim/) and choose **Traffic → Chat**. The starting network has 500 handhelds and five camp clients. Use the radio slider or choose **5 camp · 10 ft → 800**. **Results** keeps the last 12 completed runs while Traffic is open. **View peak** pauses the graph at the busiest measured location and time. Select **Settings** to change the burst, ordinary message rate, GPS rules and modem.

**Try five distributed camp clients at measured heights, with 2.4–3 m as a starting range.** Test both directions from weak locations before adding poles. Extra receivers can close coverage gaps, but all the radios share the same channel. At 800 users the long wait for a clear channel was the main warning. Raising all five poles to 5 m or doubling the number of camp clients did little to shorten that wait on this layout.

## Ten traffic patterns on one night layout

The two fleet sizes share the same starting crowd of 50,000, the same terrain, cars and original 500 wearers. It adds 300 radios to people already in that crowd. All stage audiences walk at once. The model uses MediumFast, three relay hops, 60-byte group messages, backpack cards at 1.22 m and five 24.5 dBm camp clients on 3 m supports. The [radio settings and battery study](BEACONS.md) explains the US kit assumption.

| Handhelds | Scenario | Mean reach | Started / offered | Mean P95 wait | Median busy | Positions held |
|---:|---|---:|---:|---:|---:|---:|
| 500 | Walking | 86.6% | 164 / 164 | 2.4 s | 48.0% | 74.2% |
| 500 | Chat | 71.5% | 1,250 / 1,250 | 45.8 s | 57.8% | 85.5% |
| 500 | 25% rush | 63.7% | 1,250 / 1,250 | 67.1 s | 55.1% | 86.0% |
| 500 | All send | 38.4% | 3,733 / 5,000 | 156.6 s | 64.5% | 86.1% |
| 800 | Walking | 87.0% | 275 / 275 | 4.0 s | 51.8% | 84.9% |
| 800 | Chat | 67.8% | 1,966 / 2,000 | 106.8 s | 66.3% | 92.8% |
| 800 | 25% rush | 64.6% | 1,991 / 2,000 | 132.9 s | 66.9% | 92.8% |
| 800 | All send | 24.8% | 4,373 / 8,000 | 164.5 s | 69.9% | 93.2% |

- **Walking** measures the ordinary channel broadcasts during movement. The other three rows measure only the extra broadcasts. Normal traffic continues in every run.
- **Chat** adds one group broadcast from a quarter of the handhelds over a minute starting at 2:00. **25% rush** has those same senders request a message at exactly 2:00. **All send** is an extreme case where every handheld submits one request then. The radios still sense the channel, queue and contend for airtime.
- **Reach** is the mean fraction of other handhelds decoding a message over all hops. A broadcast that never starts scores zero. Receiving a packet at the radio does not imply that the owner belongs to the chat or read the message. Delivery to every member of a group is a different measure.
- **Started** counts first transmissions by 5:00, including one minute of queue draining after the four-minute live window. **Mean P95 wait** averages the ten run-level 95th percentiles of time from request to first transmission among those that started. It excludes the airtime and travel through relays.
- **Median busy** averages the median handheld’s local channel occupancy during the four live minutes. Receivers at individual stages can see much higher utilization. **Positions held** counts the fraction of due automatic position requests still held by local traffic gates. One held update can survive several checks.

At the Chat rate, increasing the fleet from 500 to 800 increased P95 wait in all ten comparisons. The mean increase was about 61 seconds. Reach fell in nine of ten. With all 800 requesting a message at once, nearly half the requests never got on air before the cutoff. Radios waiting that long would be easy to mistake for coverage failures.

## Does adding more camp clients help?

The table uses **Chat** in every row. Each height is above local ground. The original five camp sites stay put when five more are added. The last column counts distinct wearers from whom any camp client decoded a public position, out of those who queued at least one, summed over ten runs. This denominator can shrink when traffic holds more automatic updates.

| Handhelds | Camp clients | Height | Mean reach | Run range | Mean P95 wait | Position senders heard / queued |
|---:|---:|---:|---:|---:|---:|---:|
| 500 | 0 | — | 68.1% | 64.7–71.4% | 40.0 s | 0 / 946 |
| 500 | 5 | 2.4 m | 69.2% | 64.4–75.1% | 51.6 s | 900 / 932 |
| 500 | 5 | 3 m | 71.5% | 67.9–74.9% | 45.8 s | 818 / 850 |
| 500 | 5 | 5 m | 70.9% | 66.1–77.2% | 45.1 s | 913 / 943 |
| 500 | 10 | 3 m | 71.8% | 68.7–75.5% | 47.1 s | 786 / 809 |
| 800 | 0 | — | 66.9% | 62.3–70.6% | 109.5 s | 0 / 828 |
| 800 | 5 | 2.4 m | 68.3% | 64.5–70.5% | 106.5 s | 700 / 726 |
| 800 | 5 | 3 m | 67.8% | 65.0–71.0% | 106.8 s | 656 / 686 |
| 800 | 5 | 5 m | 68.1% | 64.5–71.6% | 107.0 s | 670 / 689 |
| 800 | 10 | 3 m | 67.8% | 62.5–71.5% | 108.5 s | 642 / 652 |

Compare the differences with the run ranges. Five clients improved mean reach over zero, particularly at 500 users. The differences between five and ten clients were small relative to variation across runs. Check the [Higher Love outage results](BEACONS.md) before assuming a pole that can reach most of the network is essential. A direct uplink from a low radio may remain weak even if the beacon’s outgoing broadcast reaches the entire mesh.

## Reproduce the results

The [160 runs](out/growth.csv) use layout seed 42 and traffic seeds 42–51. The default simulator uses 42 for both. Its **Chat** results are 70.4% mean reach with a 29.8 s P95 wait at 500 users, and 68.3% with a 115.0 s wait at 800. Start at the default layout and change directly to 800 to match the additional wearers.

Run the study from the repository root with Node 20 or later. Pass a single seed such as 42 for just the 16 interactive examples.

```sh
node scripts/growth_study.mjs > out/growth.csv
```

Traffic seeds vary the ordinary message schedule, squad allocation, starting position phases, group senders and contention. Within a fleet size and traffic seed, the study checks that the offered background messages match across conditions. Position updates respond to the resulting congestion. The [draft EF27 model](SIMULATION.md) enforces a five-minute minimum between movement-triggered sends in event mode. Devices begin at different points in their update cycles. A stage change can trigger a surge when enough time has elapsed since the devices last sent their positions.

These are planning scenarios. The arrival of 300 users is modeled by replaying with a larger fleet from the start. It does not simulate devices booting and joining mid-run. The larger fleet changes both demand and connectivity. Pair shadowing is fixed among the first 500 radios, while camp radio IDs and their shadow samples change when the fleet expands. The trials test demand variability on one physical layout. Different sites, antennas, crowds, traffic rates, noise and firmware behavior need separate validation. The 25% messaging rate and simultaneous movement have no measured festival frequency.
