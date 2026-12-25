# How much should we trust the Electric Forest radio map?

> Historical snapshot. Use [the festival-wide study](FESTIVAL.md) for current results, including private groups, route discovery and automatic retries. Reproduce this report with [revision cfa54c6](https://github.com/cuuush/sim/tree/cfa54c6).


**Test a camp radio near the Back 40 sender at canopy height first.** Keep the network's agreed preset and hop limit for that test. A 5 m mount gave the radio a much stronger direct path to GA, yet the simulator sometimes prevented it from transmitting. One of those failures exposed a specific mismatch with the EF27 draft firmware. That changes how much weight to give the original height comparison.

**Plan on testing the return trip.** In 30 fresh layouts the published model delivered 210 of 240 messages through the mesh with the 3 m site, but only 100 acknowledgments came back. Changing how encrypted duplicates are handled produced 240 deliveries, 73 acknowledgments and 9.6 times as much total transmitter time. Neither model supplies a field success rate.

This is a review of [Forest Mesh d39fe16](https://github.com/cuuush/sim/tree/d39fe169145440d8a2b83e81e2b86a6f4b35fbcd) against [EF firmware 5741a58](https://github.com/efmesh/firmware/tree/5741a58a2dc2ce1524216333269a92b35c20f146). Every result below is simulated. No on-site radio measurements were available. All changes to radio and forwarding rules ran offline. The [live site](https://cuuush.github.io/sim/) retains its published model.

## What changes the deployment decision?

The test was an afternoon direct message from Back 40 to Kilowatt in GA, roughly 1 km. Each placement used the same 30 new layouts and eight send times per layout. The five original camp radios stayed put within each comparison. “Heard” means the intended friend decoded a message. “ACK” means the sender also decoded the friend's acknowledgment. A missing ACK can leave both people with different impressions of whether a message arrived.

<!-- AUDIT_CHART -->

### The published simulator on fresh layouts

| Additional camp client | Preset | Hops | Heard / 240 | ACK / 240 | TX seconds per request |
|:--|:--|--:|--:|--:|--:|
| None | MediumFast | 3 | 166 | 63 | 6.04 |
| Back 40 at 2.4 m | MediumFast | 3 | 208 | 93 | 7.70 |
| Back 40 at 3 m | MediumFast | 3 | **210** | **100** | 7.64 |
| Back 40 at 5 m | MediumFast | 3 | 193 | 91 | 7.58 |
| Kilowatt at 3 m | MediumFast | 3 | 171 | 68 | 6.37 |
| Back 40 at 3 m | MediumFast | 2 | 180 | 60 | 5.02 |
| Back 40 at 3 m | MediumTurbo | 3 | 212 | 86 | 4.11 |

TX seconds sum every radio's transmissions for the request and its reply, including relays that overlap in time. They measure fleet expenditure on one exchange. A listener sees only some of these frames. Local busy time and delivery delay are separate quantities.

- **Location mattered more than the last 60 cm.** Adding the 3 m Back 40 client improved delivery in 19 layouts, tied in eight and hurt in three. The average gain was 18.3 percentage points, with a paired 95% bootstrap interval of +11.3 to +25.8. The difference between 2.4 and 3 m in this simulation was +0.8 points, with an interval of −2.9 to +5.0. A Kilowatt client improved delivery by 2.1 points relative to no addition, with an interval of −5.8 to +10.0.
- **Count the return path.** The 3 m Back 40 mast was above threshold directly at the far card in 10 of 30 layouts. The card reached the mast in only three. At 5 m those counts rose to 24 and 16. The modeled transmit power difference alone costs the return path 4.5 dB. Average direct downlink coverage among 500 people increased from 243 to 322 cards. Even a very good downlink cannot establish two-way service.
- **Distinguish use from benefit.** The 3 m extra client appeared on the first successful forward route in 47 of 210 deliveries and the return route in 43 of 100 ACKs. It also changes contention and which other radios relay. Route counts cannot tell us how many messages it saved. The matched control estimates that difference.
- **Use the network preset.** MediumTurbo saved 46% of aggregate transmission time at 3 m in this run. Its delivery advantage was two messages, with an interval of −4.2 to +5.8 points. Its ACK difference was −14 messages, with an interval of −12.9 to +1.7 points. Dropping MediumFast to two hops lost 30 deliveries and 40 confirmations in the published model. The [EF27 draft profile](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L8-L11) specifies MediumFast and a three-hop event ceiling. Confirm the [organizer's settings](https://efmesh.com/docs/recommended-settings.html) before the event. Changing one radio alone can disconnect it.

### A stronger link that never transmitted

On layout 74, send six at 160 seconds, node 276 wanted to reach 270. The radio sensitivity in this run was −126.52 dBm. This is a selected example explaining a failure, with a [machine-readable event record](out/radio-failure.json).

| Experiment | What the logs show | Result |
|:--|:--|:--|
| Back 40 at 3 m | 276 → 506 → 349 → 270. The mast by itself would have reached the friend at −129.06 dBm. | Received after 4.09 s |
| Back 40 at 5 m | The projected mast link improved to −121.34 dBm. Radio 506 heard the sender at +0.289 s. A duplicate from 263 arrived at +2.963 s and canceled 506's queued transmission. | Missed. The strongest copy actually sent toward 270 was −141.54 dBm. |
| Same 5 m run, retain that one queued copy | Identical events until cancellation. 506 forwarded to 270 at −121.34 dBm. | Received after 11.30 s |

All three failed sends at 5 m on this layout had the same combination of a suppressed camp relay and insufficient power at the friend. The one-event intervention proves causation for send six only. The changed radio height can also reorder unrelated queue timers because scheduling draws come from a shared stream.

**This is a routing discrepancy.** The simulator adds the encrypted DM overhead, then [cancels queued copies on a decoded duplicate](https://github.com/cuuush/sim/blob/d39fe16/web/network.mjs#L414-L418). In the inspected firmware, an ordinary client that cannot read a third party's encrypted DM [takes a separate path](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Router.cpp#L1981-L1996). It [ignores a duplicate relay](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L30-L81) while keeping an already queued transmission. A readable, matching [destination reply can remove it](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/NextHopRouter.cpp#L412-L428). Ordinary channel broadcasts follow other rules.

### What happens when encrypted relay copies stay queued?

The [alternative forwarding experiment](scripts/radio_opaque.mjs) repeated all 315 layout and configuration combinations. All radio margins and placement fields matched the published controls exactly. On layout 74 the 5 m case went from five deliveries and two confirmations to eight deliveries and four confirmations. The change affects ordinary background DMs as well as the test DM, so the queue has already changed before send six.

| Additional camp client | Preset | Hops | Heard / 240 | ACK / 240 | TX seconds per request |
|:--|:--|--:|--:|--:|--:|
| None | MediumFast | 3 | 154 | 42 | 38.22 |
| Back 40 at 2.4 m | MediumFast | 3 | 238 | 74 | 70.35 |
| Back 40 at 3 m | MediumFast | 3 | **240** | **73** | 73.35 |
| Back 40 at 5 m | MediumFast | 3 | 237 | 96 | 73.25 |
| Kilowatt at 3 m | MediumFast | 3 | 150 | 34 | 39.19 |
| Back 40 at 3 m | MediumFast | 2 | 235 | 36 | 44.03 |
| Back 40 at 3 m | MediumTurbo | 3 | 240 | 75 | 39.78 |

**The source-side placement survived the change. The expected cost changed dramatically.** At 3 m the additional client improved delivery in 29 layouts and tied in one. The delivery difference was +35.8 points, with a paired interval of +27.5 to +44.6. Confirmations increased by 12.9 points, with an interval of +5.0 to +20.8. Versus the published 3 m case, aggregate transmit time increased about 9.6×. Hundreds of radios can transmit overlapping copies. The 73 seconds reflect work across the entire fleet. A phone can receive its first copy much sooner.

A perfect simulated one-way count provides little reassurance when 167 of 240 acknowledgments failed to return. Raising the mast from 3 to 5 m now gained 23 ACKs. The paired interval for that gain spans −0.8 to +20.0 points. The other model favored 3 m for ACKs. The choice of height is unresolved. The 2.4 m site is a practical starting point. Test 5 m if authorized and safe, and use two-way outcomes to decide.

**Scope of this experiment.** It assumes a first encrypted unicast to a known compatible peer, ordinary relaying clients, no chosen next hop and a readable matching reply. A third party ignores exhausted-hop copies before marking a request seen, ignores later duplicate relays and can cancel a pending request on the first matching reply. The model keeps the published queue priorities, channel broadcast rules and private position treatment. It omits route learning, eviction from the 32-entry opaque history, retry behavior and further ACK exchanges. These are targeted changes to the packet model. A full device implementation could give different results. Use only the destination and return scores here, since some final-hop third-party receptions never enter the experimental relay history. See the [matched rows](out/radio-opaque.csv) and [paired intervals](out/radio-opaque-paired.csv).

### How stable is the height ranking?

All 35 rows of the [original Back 40 study](out/back40.csv) reproduced, including the recorded airtime at four decimals. In the original five layouts the 3 m client took delivery from 30/40 to 39/40. One layout contributed seven of those nine additional deliveries. Leaving the extra node in the matrix but switching it off exactly reproduced the original five controls. The separate matched experiments below each changed one source of variation.

| What changed | No extra radio | Back 40 at 3 m | Back 40 at 5 m |
|:--|--:|--:|--:|
| Original layouts, 40 requests | 30 / 13 | 39 / 16 | 39 / 17 |
| Six new shadow draws per original layout, 240 requests | 178 / 51 | 222 / 99 | 231 / 90 |
| Six new traffic and contention seeds per original layout, 240 requests | 168 / 36 | 226 / 90 | 224 / 95 |
| Thirty entirely new layouts, 240 requests | 166 / 63 | 210 / 100 | 193 / 91 |

Each cell shows heard / ACK. Within a row, both heights use identical shadow draws and start from the same packet seed. The original layout experiments reuse just five physical arrangements. They show why a favorable run cannot establish the best height. The 5 m penalty in the fresh-layout published simulation was −7.1 points, with a paired interval of −12.5 to −2.1. That interval addresses layout sampling only. The routing discrepancy above is outside it.

## What the radio calculations get right

At 915 MHz the wavelength is 0.32764 m. For a 1 km unobstructed path, the free-space loss is 91.676 dB, the travel time is 3.336 microseconds and the midpoint first Fresnel radius is 9.05 m. A 1.22 m backpack radio can have line of sight with much of that zone cut by the ground. The 1,999 audited paths agreed in forward and reverse loss within 0.000000001 dB. Power and decoding thresholds must still be considered in each direction.

The Back 40 message is 75 bytes over LoRa. MediumFast takes 231.936 ms per frame and 150.016 ms per 39-byte ACK. MediumTurbo takes 115.968 and 75.008 ms. Those durations agree with the symbol equation using the configured 16-symbol preamble, explicit header, CRC and coding rate. One message takes about 70,000 times longer to put on air than to propagate 1 km. A replay should separate the slowed wavefront, the packet finishing and the later relay decision.

### Where the ground model is most vulnerable

An independent complex two-ray calculation reproduced the simulator's ideal vertical-polarization, lossless-ground equation to within 0.000000021 dB on 14,400 flat examples. In the night layout, replacing the fixed relative permittivity of 15 with illustrative sandy loam at 10% or 30% water content changed the 95th percentile absolute link loss difference by less than 0.30 dB. Higher Love moved from 263 down / 180 up to 262 / 178 and 262 / 179. The [complex calculation](scripts/radio_ground.mjs) uses elements of [ITU-R P.527-6](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.527-6-202109-I!!PDF-E.pdf#page=21) and [P.530-19](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.530-19-202509-I!!PDF-E.pdf#page=47). Soil moisture, polarization and local reflecting surfaces have not been measured.

**The existence of a suitable reflecting surface is the larger issue.** The [radio model](https://github.com/cuuush/sim/blob/d39fe16/web/rf.mjs#L208-L237) applies the smooth-plane term on every path. Its 1 km contribution is +24.47 dB for two backpacks, +16.96 dB with a 3 m mast and +12.66 dB with a 5 m mast. Of 636,300 undirected links in the five original layouts, 448,798 crossed ground or roofs and 518,704 failed the display's clear-bounce heuristic. A smooth-plane reference can be useful without representing a real coherent reflection on those paths. Halving its positive loss on obstructed paths changed 87,715 of 1,272,600 directed threshold calls and raised the 3 m ACK count from 16 to 30 of 40. This diagnostic does not determine the correct correction. Simply switching off the term when blocked could make adding an obstacle improve a link.

The [gold reflected ray](https://github.com/cuuush/sim/blob/d39fe16/web/app.mjs#L1214-L1289) can visibly float. Of 37 Higher Love paths that passed the existing clearance test, 32 put the theoretical bounce more than a metre above local ground. At the 3 m Back 40 client, 204 of 216 did. A terrain clearance test detects obstacles above the theoretical ray. It also needs a local ground contact test. Suppress unsupported bounce animations or label them as an ideal reference. A ground contact alone cannot establish reflection strength.

### Trees, vehicles and people

**Trees.** A coverage and height audit found zero inconsistent occupancy pixels among 2,822,400 cells, with 28,224 inspection plots checked. The fine 1.5 m mask uses September 2022 imagery and April 2017 height support on a 3 m grid. The 878,196 occupied cells include 76,494 cells assigned height from a neighboring support cell. The [data provenance](TREES.md) matters here. A crown mask tells us where trees likely stand. It cannot establish trunk density, wetness or the amount of leaf material at backpack height.

Two fixed mast-to-handheld sets, Higher Love at night and Back 40 in the afternoon, gave 1,000 direct links. Exact cell crossing lengths with fixed terrain horizons changed zero threshold calls, with at most 0.29 dB difference. Shifting the mask by 1.5 m in four directions changed 19 distinct calls in at least one direction. Removing the added edge cells gained 32 links. The critical modeling choice is how to combine separate woods.

- Both ends were outside crowns with multiple patches separated by at least 15 m on 746 of 1,000 paths. The model combines all wooded length before applying a saturating curve, adapted from [ITU-R P.833-10 Table 1 and sections 2.1 and 3.1](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.833-10-202109-I!!PDF-E.pdf#page=5). The 949 MHz example concerns a terminal in woodland. The recommendation discusses isolated obstructions separately.
- The current curve allowed 509 direct links. Keeping only the longest patch allowed 652. Adding the full loss of each separate stand allowed 312. With vegetation removed 970 passed. These tests vary the assumed treatment of the same data. Neither extreme is a validated bound.
- The seed 42 Back 40 3 m mast path to Kilowatt crosses 271.5 m of mapped cover in three patches. The model assigns 21.86 dB. Its margin is −0.85 dB before random shadowing, −8.39 dB after the fixed draw, and +13.46 dB if forest loss is removed. The other assumptions remain fixed.

**Parked vehicles.** The seed 42 backpack-to-backpack route crosses 31 obstructing roof runs in 1,011 m. Its loss includes 91.77 dB free space, 24.56 ground, 1.04 terrain, 21.91 vehicles, 21.94 trees, 9.42 crowd, 11.64 wearers and 4 dB of net antenna loss. The predicted median is −166.28 dBm. Roof runs are contiguous profile samples, so they cannot count individual cars. The equivalent obstruction rises 31.1 m above the direct ray because the two horizon slopes may come from different nearby cars. The strongest sampled roof alone gives 6.11 dB.

Across the five layouts, the modeled roof term exceeded the single-roof comparison by at least 6 dB on 67,082 paths. In 41,456 cases the equivalent horizon angle exceeded 0.2 radians. That is a diagnostic tied to the single knife-edge approximation in [P.526-16 section 4.1](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.526-16-202511-I!!PDF-E.pdf#page=20). [Section 4.5](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.526-16-202511-I!!PDF-E.pdf#page=29) warns about near-terminal clutter inflating horizon angles. It gives no such hard cutoff for the equivalent Bullington edge. Finite vehicle width, passage around the sides, parked orientation and real roof heights need independent validation.

**People.** Among 1,000 random nighttime handheld pairs the median additional crowd loss was 23.38 dB, plus 10.43 dB from the two wearers. On 583 links crowd loss was within 1 dB of the assumed 24 dB cap. The model therefore loses much of its sensitivity to differences between very dense crowds. A [Tomorrowland study](https://www.mdpi.com/1424-8220/20/9/2624) measured peak network averages around 19–20 dB at 868 MHz. Those averages cannot justify a link-specific ceiling at Rothbury. A [915 MHz wearable study](https://uvadoc.uva.es/handle/10324/62166) used chest placement. Backpack orientation, separation from the body and the two penalties together need measurement.

### How sensitive are the packet results?

The original five layouts, MediumFast and three hops, with 40 requests per column. Each cell shows heard / ACK. These are one-at-a-time diagnostic changes to the published model. Recomputing queues can increase collisions even as an individual link improves.

| Assumption changed | No extra client | Back 40 at 3 m |
|:--|--:|--:|
| Published settings | 30 / 13 | 39 / 16 |
| Ambient noise +6 dB | 22 / 4 | 36 / 13 |
| Forest loss ×0.75 | 36 / 17 | 39 / 19 |
| Forest loss ×1.25 | 21 / 6 | 35 / 17 |
| Wearer reference 3 dB in place of 5.5 dB | 33 / 14 | 38 / 17 |
| Crowd cap 20 dB | 29 / 9 | 38 / 16 |
| Crowd cap 30 dB | 32 / 12 | 38 / 14 |
| Half positive smooth-ground loss when blocked | 35 / 21 | 39 / 30 |
| Strongest sampled roof alone over terrain | 27 / 7 | 37 / 15 |
| Shared-endpoint shadow correlation 0.25 | 31 / 13 | 39 / 17 |
| Isolate each request and reply from other traffic | 40 / 11 | 40 / 18 |

The shadow stress preserves the 5 dB marginal standard deviation and shares one random component per terminal. It does not simulate continuous movement through a correlated fading field. The model otherwise fixes one independent shadow draw per pair. The same layout's eight sends reuse that draw.

## Reception, saturation and hardware

### Overlapping transmitters

The current [reception rule](https://github.com/cuuush/sim/blob/d39fe16/web/network.mjs#L368-L412) asks whether the wanted packet clears sensitivity, the listener is free to receive, and every competing transmission is at least 6 dB weaker. A test receiver heard −80 dBm against two simultaneous −87 dBm copies. It passed each 7 dB check on eight of eight sends. Those two signals together are −83.99 dBm. Counting their full power against the same threshold changed that to zero of eight.

A LoRa receiver can separate interferers into different demodulator bins. The total-power calculation is a stress case. [Receiver measurements](https://www.mdpi.com/1424-8220/17/6/1193) show that timing matters, and [Garlisi et al.](https://doi.org/10.1109/ACCESS.2021.3108021) explain why signal components can separate. Neither simple rule captures preamble timing, coding or chipset-specific acquisition.

A frozen trace of the 25% moving rush flagged 1,669 of 152,942 MediumFast receiver opportunities and 2,751 of 263,420 MediumTurbo opportunities for summed interference in seconds 120–240. The timing check found 7,781 and 13,445 where an earlier signal had survived the pairwise comparisons up to the next arrival and had at least 28.25 symbols to acquire. These opportunities include duplicates and copies back at the sender. Some flags overlap. They are not message loss counts.

**Full packet resimulation.** The 96 follow-up runs recomputed queues, collisions, relays and ACKs. The alternate lock rule holds a receiver through the first frame's end if the preamble and first eight coded symbols were clear. It prevents reacquisition during that interval. “Sum” combines only rivals on air at the same instant. These tests use the original duplicate rules so that the receiver change can be examined on its own.

| Radio and client placement | Current heard / ACK | Sum | Lock | Sum and lock |
|:--|--:|--:|--:|--:|
| MediumFast, baseline | 30 / 13 | 28 / 8 | 27 / 10 | 26 / 4 |
| MediumFast, Back 40 at 3 m | 39 / 16 | 39 / 20 | 37 / 24 | 36 / 19 |
| MediumTurbo, baseline | 26 / 11 | 25 / 7 | 25 / 8 | 29 / 8 |
| MediumTurbo, Back 40 at 3 m | 40 / 18 | 39 / 19 | 37 / 15 | 34 / 16 |

In all eight comparisons adding the 3 m client improved both totals over 40 sends. The modem ranking changed. MediumFast at 3 m delivered 39 messages under both current and sum rules, but 18 individual ACK outcomes changed, seven lost and eleven gained. This is why subtracting an estimated collision percentage from a completed run is unreliable.

### Rush at the stages

One night layout, 500 users moving, 125 simultaneous broadcast requests, five camp radios and four receiver rules. Mean reach includes requests that never start. The 95th-percentile wait measures time until the sender starts on air for requests that start. This wait excludes onward forwarding and the return trip.

| Preset | Mean fraction of other handhelds reached | 95th-percentile wait |
|:--|--:|--:|
| MediumFast | 58.7–62.4% | 62.6–73.6 s |
| MediumTurbo | 53.5–55.2% | 25.9–37.5 s |

Use these as a throughput and coverage trade-off on one surge. The simulator measures local detectable airtime as the union of transmissions above threshold. EF27 [accounts for radio events](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/airtime.cpp#L35-L53) such as completed transmissions and valid or malformed receptions. Some damaged headers and empty detections never become completed receives. Local chart percentages and the firmware's automatic traffic gate can therefore diverge under load. The simulator also approximates carrier sensing and uses 60-second movement snapshots.

### A comparison bug when the fleet grows

Moving the user slider from 500 to 800 changes the array indices of all five camp radios. The [pair random stream](https://github.com/cuuush/sim/blob/d39fe16/web/rf.mjs#L250-L283) then rerolls the fixed obstruction uncertainty for **all 2,500 retained mast-to-card pairs**. With no movement the median absolute difference was 4.80 dB. It changed 494 downlink and 492 uplink threshold calls. Higher Love changed from 263 to 252 cards, hiding 115 individual changes behind a net loss of eleven.

The [matched alternative](scripts/radio_growth.mjs) permutes existing random draws so every retained pair has exactly its previous loss across all five moving snapshots. It introduces no duplicate draws. Three timing seeds on one moving crowd gave the following averages using MediumFast, three hops and a simultaneous 25% text rush.

| Users and shadow assignment | Mean reach | Mean of 95th-percentile waits | Started / requested |
|:--|--:|--:|--:|
| 500, reference | 63.1% | 70.8 s | 375 / 375 |
| 800, current | 65.8% | 131.2 s | 599 / 600 |
| 800, retained pairs | 64.2% | 131.6 s | 594 / 600 |

The growth comparison changes both offered demand and relay count, with 125 versus 200 senders. It cannot isolate the benefit of idle relay radios. For production, assign persistent identities to physical radios and derive the pair variation from an unordered identity pair and the layout seed. Check retained links across growth, shrink, reordering and manual edits. Rebuild the cached path bundles if the random convention changes.

### A second display issue

The Higher Love signal layer samples one virtual backpack receiver every 12 m. In the camp polygons, 416 of 4,879 sample centers were inside cars. Moving those virtual receivers by at most 1.5 m to clear ground within the same camp changed 136 by at least 3 dB. Forty became usable and one became unusable. The placed physical radios already avoid parked cars.

Off the grid, a bilinear interpolation check at 2,048 deterministic legal points gave a median 0.99 dB and 95th-percentile 9.67 dB absolute error versus an exact call to the same model. It disagreed on 90 direct threshold decisions, 32 optimistic and 58 pessimistic. Clear-ground sampling reduced disagreements to 80. The check tests spatial interpolation in dBm independently of browser color blending. Recompute the exact profile on tap, indicate a transition zone at the edge and use finer sampling near that zone.

### Card hardware

The energy model distinguishes the older T1000-E and the [MeshTracker X1](https://wiki.seeedstudio.com/meshtracker_x1_intro/). The current receive threshold treats all radios alike. A thermal noise calculation with assumed noise figure and SNR gives −126.52 dBm on MediumFast and −123.51 dBm on MediumTurbo. For the [LR2021, revision 1.1, table 3-17](https://www.unitronic.de/wp-content/uploads/2026/04/30952_DB_LR2021.pdf#page=55), typical SF9, CR 4/5, boosted G13 sub-GHz values are −130 and −127.5 dBm respectively. The [EF driver](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR20x0Interface.cpp#L76-L81) maps the enabled boost flag to level seven by default.

Applying those bench values to the seeded X1 half of the fleet changed direct Higher Love downlinks from 263 to 290 on MediumFast and 209 to 252 on MediumTurbo. The mast still heard only 180 and 133 respectively. These are chip-level sensitivity tests with the same body, antenna and shadow terms. Installed receiver performance, local interference and board settings remain unmeasured. The default camp transmitter is 24.5 dBm with +2 dBi modeled gain and the card 20 dBm with −2 dBi. The [camp hardware notes](BEACONS.md) document those choices. Adding transmit power cannot repair a weak return receiver.

## What to fix and what to measure

1. **Separate encrypted DMs, readable channel messages and replies.** Check a small bench network running the pinned firmware. Record first arrival, duplicate arrival, queue removal, actual transmission and matching ACK. Test a weak third-party relay, a zero-hop copy followed by an eligible copy, and a delayed ACK. Repeat with a known destination route and with fresh route state. Add forwarding, retry and priority tests before using simulated ACK rates for deployment.
2. **Fix paired comparisons and map claims.** Keep link variation stable for unchanged physical radios. Check ground contact for a drawn reflection, exclude parked-car interiors from the map samples and display median power separately from a sampled decode. When testing a beacon, report both directions and whether it actually transmitted.
3. **Measure path loss independently of routing.** On an approved test channel and with permission, use two known cards and a camp client with surveyed antenna heights. Start with a quiet open line, then a parked row, multiple rows across and along the roads, a single tree stand, separated stands and a busy stage edge. Use the same paths in both directions. Record 1.22 m, 2.4 m and 3 m, and 5 m only where mounting is safe and authorized. Rotate the wearer and repeat with the radio detached. Hold one factor fixed at a time.
4. **Keep every attempted packet.** Start with this [blank field log](out/radio-field-log.csv). Log sequence number, time, location, device, firmware, preset, actual center frequency, power, orientation, antenna height, crowd and vehicle conditions, RSSI, SNR, success, first relay, ACK, queue delay and local busy time. Preserve missed sends with empty RSSI so a fit to successful receptions alone does not favor easy links. Check interference on the actual configured slots for both presets. Do not create a 125-sender test on a shared festival channel.
5. **Validate on separate routes and days.** Fit receiver sensitivity curves and geometry-dependent median loss on one subset. Evaluate held-out RSSI residuals, delivery probability by predicted margin, false coverage, separate ACK rate and queue-time percentiles. Resample whole route and time blocks. Publish the errors beside the settings recommendation. More synthetic seeds cannot substitute for those measurements.

## Reproduction and scope

The afternoon study uses 50,000 modeled attendees, 500 backpack radios at 1.22 m, five camp clients at 3 m, full inner parking with modeled perimeter vacancies, and a fixed moment in each layout. The test client is added only inside an allowed camp polygon, at map coordinates (1455, 1230) for Back 40 or (786, 1143) for Kilowatt, snapped to clear ground. The message goes from a camper near (1434, 1233) to one near (765, 1146). The [2025 festival artwork, terrain and canopy](SIMULATION.md) are registered estimates. Parking, stage audiences, orientations and device assignments are synthetic.

Seeds 42–46 reproduce the five existing layouts with crowd seed 2025. Seeds 47–76 use new crowds and parking mixes 2026–2055, radio ownership and orientation, original camp placements, shadow draws and traffic. Each configuration uses the same endpoints, movement state and radio losses within a layout except for the changes being tested. The scheduled sends are 10 through 220 seconds in 30-second steps. The simulation includes one minute of warm-up, 240 seconds of observation and up to 60 seconds of drain. Background traffic and contention share a channel with probes except in the isolation test. No automatic message retries are added.

The 95% intervals use 20,000 paired resamples of 30 entire layouts with replacement. All eight sends stay together. They quantify variation in these simulated layouts under the specified rules. They exclude errors in the map, model, hardware, unknown actual traffic, and selection of this one route. The sensitivity runs are exploratory, with no multiple-comparison correction. The example of a suppressed transmission was selected after reviewing the layout results.

[Run the audit and inspect the datasets](scripts/RADIO-AUDIT.md). Key outputs include [paired layout results](out/radio-holdout.csv), [intervals](out/radio-paired.csv), [radio sensitivities](out/radio-audit.csv), [receiver reruns](out/radio-feedback.csv), [forest diagnostics](out/radio-forest.json), [ground diagnostics](out/radio-ground.json) and [the growth comparison](out/radio-growth.csv).
