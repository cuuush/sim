# How big is a squad at Electric Forest?

**Try 100% squad participation and a mix of sizes.** This is the starting point for new simulations. One private text goes out as a single encrypted broadcast, regardless of the number of friends. Extra transmissions come from forwarding and retries. Radios outside a squad can still forward its packets.

[Afternoon at Sherwood](https://cuuush.github.io/sim/?scene=day&source=71) · [Peak night](https://cuuush.github.io/sim/?source=234) · [Broadcast results](out/squad-broadcasts.csv) · [Direct links](out/carry-links.csv)

## What the evidence tells us

[EF Mesh’s setup guide](https://efmesh.com/docs/how-to-connect.html) describes sharing a private key with a crew. [Electric Forest’s prep guide](https://www.electricforest.com/forest-prep-guide/) covers camping together in groups of 20 or more. Neither gives a distribution of people using one private channel. Someone might camp with twenty friends and share a radio channel with three.

The best detailed comparison we found was the [2023 Radio 1 Big Weekend survey in Dundee, question 3a, page 18](https://www.dundeecity.gov.uk/sites/default/files/publications/evaluation_of_dundees_hosting_of_radio_1s_big_weekend_2023.pdf#page=18). It asked 3,819 attendees about their immediate party including themselves. The mean was 4.3 people. This was a UK music festival, and the question concerned companions. The transfer to US camping festival radio users is an assumption.

| Party size including the sender | Survey respondents | Squads in the 500-radio example | Handhelds |
| --- | ---: | ---: | ---: |
| 1 | 2% | 0 | 0 |
| 2 | 34% | 91 | 182 |
| 3 | 13% | 21 | 63 |
| 4 | 20% | 18 | 72 |
| 5 | 7% | 6 | 30 |
| 6 | 8% | 7 | 42 |
| 7 | 3% | 2 | 14 |
| 8 | 4% | 4 | 32 |
| 9 | 1% | 0 | 0 |
| 10 or more | 7% | 5 | 65 |

Survey percentages sum to 99% due to rounding. We exclude solo attendees from this scenario. We represent the open-ended last category with 13 members because it reproduces the published mean to one decimal place when all survey categories are included. Larger squads remain possible in manual tests.

The [sampler](web/forwarding.mjs) divides each attendee percentage by party size before drawing whole squads. A party of eight already accounts for eight people. Using attendee percentages directly to draw groups would overpopulate large squads. The last draws only accept sizes that leave zero or at least two people. The seeded example gives **154 squads**, averaging 3.25 radios per squad. A randomly selected radio belongs to a squad averaging 4.88 members, because it is more likely to be in a larger squad.

## Try it on the map

- **Group** starts with the selected handheld’s assigned squad. Change its size, replace members or shuffle it to test another group. A custom group shares its new key during mixed traffic. Predefined stories still use their designated friends. Camp clients stay outside the background squads.
- **Crowd & radios → Advanced settings** separates active participation from precise GPS consent. Turn off **Vary squad sizes** for the earlier groups-of-five control. **Network load** also lets you choose a fixed audience. A fixed size can vary at the end of the roster to keep a final user from being stranded.
- **Mixed** traffic uses the same roster for private texts, automatic squad positions, and in-squad DMs. Every member starts active. EF27 assumes all members have replaced the placeholder key and enabled precise GPS, a high-traffic case. Stock starts with GPS sharing off. You can keep all squads active while reducing GPS participation.
- The baseline offers **400 new texts per hour** at 500 handhelds, an average of one per wearer every 75 minutes. It comprises 125 public texts, 200 group texts and 75 DMs in expectation. These are the existing per-person traffic assumptions at full participation. GPS, retries and relays are additional. A manually set hourly total stays fixed.

## What changed at Sherwood Court?

Each row summarizes a public broadcast from the same front-of-stage wearer at twelve instants in the same layout, on Medium Turbo with three hops and ten camp clients. Reach counts all other handhelds that received the message. The meter is the stage listener's channel use just before each request.

| Afternoon test | Mean reach | Mean meter |
| --- | ---: | ---: |
| 500 handhelds, varied squads | 63.4% | 40.4% |
| 500 handhelds, fixed groups of five | 54.8% | 39.1% |
| 500 handhelds, varied squads, no precise private GPS | 55.0% | 38.4% |
| 250 handhelds, varied squads | 74.2% | 35.9% |

The first two rows have identical text rates, location settings and radio positions. Which packets each radio can read and which peers receive DMs changes. The smaller fleet preserves the sender’s location but can reassign devices and squad membership. At 250 the baseline also scales to 200 texts per hour. Treat these as examples for a single seeded crowd. They do not establish a generally superior squad size or a threshold for failure.

We also replayed 92,605 meter credits through the [EF27 C++ counter](scripts/check_ef_meter.mjs). The 19,280 readings agreed within 0.000005 percentage points. In these separate, uninterrupted four-minute runs the Sherwood listener averaged 40.82% in the afternoon and 39.36% at peak night. This checks the arithmetic given the simulated receptions. It cannot establish the actual number of packets heard at a festival.

## How to stress-test backpack placement

[EF Mesh](https://efmesh.com/) describes using a pack clip. Its [troubleshooting advice](https://efmesh.com/docs/troubleshooting.html) highlights height and attenuation by bags and bodies. We could not find measured carry percentages. For an informed crowd, start at **80% outside, 20% inside, no clothing pockets**. For a more obstructed test, try **60% outside and 40% inside** under **Crowd & radios → Outside pack**. An exposed bottle holder counts as outside. Water, packed contents, antenna tilt and precise separation from the body remain unmeasured.

We moved just the sender between an exterior clip at 1.22 m and an interior placement at 1.05 m. We kept all receivers stationary. The [direct link test](scripts/carry_links.mjs) counts other handhelds above modeled receiver sensitivity before competing traffic, one sender at a time.

| Sherwood senders | Fewer direct links inside | Mean direct links to handhelds outside Sherwood, clip → inside |
| --- | ---: | ---: |
| Afternoon · 42 | 41 | 70.2 → 62.1 |
| Peak night · 117 | 110 | 36.9 → 32.5 |

That loss is a more consistent signal than the final delivery count. In the following peak-night tests, changing carry positions also changes who can hear interference and which relay wins a race.

| Peak night · 500 handhelds | Mean reach | Mean meter |
| --- | ---: | ---: |
| 80% outside | 61.4% | 39.1% |
| Same roster, only Node 234 moved inside | 63.4% | 38.9% |
| 60% outside | 66.5% | 37.8% |
| 100% outside | 63.5% | 38.7% |

These percentages describe the carry probabilities. The draw stays with each wearer. In the 60% case the sender also moves inside. No single carrying mix consistently produced the worst end-to-end delivery. Compare both direct links and completed floods.

## Reproduce

All 108 sends matched the independently advanced live engine at the same time. The two paths share the same simulated radio model. These are internal consistency checks. A short anonymous count of radios per private channel, GPS opt-in and carrying position at the festival would be stronger evidence for the inputs.

```sh
python3 scripts/check_sherwood.py --squads --verify
python3 scripts/check_sherwood.py --squads > /tmp/squads.csv
diff -u out/squad-broadcasts.csv /tmp/squads.csv
node scripts/carry_links.mjs > /tmp/links.csv
diff -u out/carry-links.csv /tmp/links.csv
```

For the counter check, run `node scripts/check_ef_meter.mjs ../firmware --current` with a host C++17 compiler and a local copy of [EF27](https://github.com/efmesh/firmware/tree/5741a58a2dc2ce1524216333269a92b35c20f146).

The [earlier Sherwood study](SHERWOOD.md) keeps its 65% participation, groups of five and previous carrying comparisons for reproduction.
