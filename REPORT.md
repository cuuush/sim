# EF Mesh 2027: synthetic festival simulation

Local only. Everything is synthetic: stage areas, camps and gateway sites are FAKE (invented near
Rothbury, MI), and every packet is generated. Nothing was sent over a network, broker or radio.
The ingest under test is the real `~/code/efmesh-ingest` code (a0ebf34), called in-process.
Firmware behaviour is read from `~/code/efmesh-firmware` (master 7e9e4b7 + EF patch cf1f92e) and
PLAN v4 (F1-F17). Seeds are fixed: `./runs.sh` then `/usr/bin/python3 plots.py` reproduces every number.

**How the results are used (Will, 12-22):** stage busy levels are not on any public website. They
go to the organiser dashboard (internal counts) and to attendees only as a DM reply from the EF
bot ("busy"). Below, "bot reply" means the level that `Publisher.busy_json` produces (noise and
k-anonymity applied), and "dashboard" means the internal present count before noise.

## Headline

- **The MediumFast channel saturates at every stage and in the inner camps every evening.** Offered
  load in the busiest 15 minutes (Saturday 01:30) is 1.4-2.5x the channel at the six stages and up to
  2.2x in the camps within 1 km, even after the firmware's own channel-utilisation gates; without
  the gates it would be 2.3-4.1x. Stage areas are above the 25 % "polite" gate in 57-68 % of all
  15-minute bins over the 4 days (essentially all of 13:00-03:00, every day) and above 40 % in 42-60 %. Only
  outer camps (> 1.5 km) stay mostly usable. **Relays are 95 % of the airtime** (19 relay
  transmissions per original with hop limit 3); positions are 75 % of the originals. Squad smart
  position at 300 s / 200 m plus hop limit 2 halves the evening load, but does not end saturation.
- **The EF patch costs little airtime, and "cell change" saves almost nothing over "every 15 min".**
  EF builds raise stage peaks 7-13 % over stock, with the same 4-day mean. Cell-change sends 2 %
  fewer positions than 15-min (peaks within 5 %): in
  EVENT_MODE the firmware stretches the periodic position to 1.9-3.5 h, past the 2 h keepalive, so
  the cell-change filter rarely has anything to drop.
- **The busy count reads low (about half), but the trend is right.** With the current 15-min window
  the bot reply matches the true level 67 % of the time, and when a stage really is Busy or Packed
  the reply says so only 32 % of the time. A 60-min window lifts Busy recall to 68 % (85 % at
  17 bits) with under 2 % false "Busy" (7 % at 17 bits). Lag is about 5 minutes. **Best tested
  fix:** send the squad forest-chat copy on its own 30-min timer as well as on primary sends. With a
  60-min window that gives 79 % exact and 75 % Busy recall, for +11 % packets and +3 % stage airtime.
- **Ingest bugs:** a public gateway can blank the trusted RF cross-check and can make an empty
  stage read "Busy". Duplicates also dilute the drop-ratio alert (section 6, failing tests in `bugs/`).
- **CGNAT:** the per-IP limits never ban honest camps. But the 20-connection cap locks out
  everything past the 20th gateway behind one address, so 30 camp gateways on one Starlink IP
  deliver only 59-68 %. A separate trusted port with its own limits and its own ban sets fixes it
  (section 5).


## 1. Model

**Crowd** (`efsim/crowd.py`, `schedule.py`, `geo.py`). 1,200 node carriers over 4 days
(Thu 12:00 to Mon 12:00 EDT, 1-minute steps). 30 FAKE camps 0.95-1.9 km out, 6 FAKE stage areas
from 220 x 160 m (S1) down to 50 x 40 m (S6, smaller than one 18-bit cell), a forest walk and
vendor area. Sets run 13:00-02:00 (Thursday 17:00-01:00 on three stages) with nightly headliners:
S1 22:30, S2 23:45, S3 sunset Fri/Sat. Every 15 minutes each person stays (80 %; 92 % at a
headliner) or picks camp, an active stage or a wander area, weighted by set popularity, stage
capacity, personal taste and distance; 15 % of a stage crowd stands up to 40 m outside the drawn
area. Walking 0.9-1.4 m/s. 15 % arrive on Friday, 10 % leave Sunday night, 3 %/day lose or break
their node; batteries 12-120 h (median 36 h), 55 % recharge at camp 09:00-15:00, 15 % switch off
overnight. 65 % have a private squad (exact), 35 % have only forest-chat as a position channel,
20 % run the phone MQTT proxy (online about half of each hour), 10 % have OK-to-MQTT off.
Ground truth = people (node carriers) physically inside a stage polygon, whether or not their
node is on.

**Firmware** (`efsim/firmware.py`), per node:
- Position goes to the most precise channel: squad (exact) or, without a squad, forest-chat at
  17/18 bits (F1, F15). position_broadcast_secs 900; smart position 100 m / 30 s, honoured
  because neither channel is a default channel (F6).
- **Congestion scaling** (firmware master `Default::congestionScalingCoefficient`, not in the
  PLAN F-table): periodic position and device telemetry intervals are multiplied by
  `1 + (online - 40) * 2^SF / (BW_kHz * d)`, d = 100, or **25 with USERPREFS_EVENT_MODE**.
  `online` = nodes heard in 2 h, capped by the node DB (120 on nRF52/ESP32, 200 on an 8 MB
  ESP32-S3). For MediumFast at a full DB that is x2.6 / x4.3 on stock and **x7.6 / x14.1 with
  EVENT_MODE**: the 900 s position becomes 1.9-3.5 h and 1800 s telemetry 3.8-7 h. Smart
  (movement) sends and nodeinfo (3 h) are not scaled.
- **Channel-utilisation gates**: position and telemetry are skipped while the node's
  last-minute channel utilisation is >= 25 % (retried next tick); nodeinfo at >= 40 %. Texts
  and relaying are never gated.
- 2.8 (EF builds): a node whose first position channel is coarse and that is still in the same
  cell holds its position 6 h 06 m; relays drop an unchanged-cell position for 6 h (Traffic
  Management, on by default in master).
- Telemetry every 1800 s (before scaling), nodeinfo every 3 h on MediumFast; texts per awake
  hour: forest-chat 0.15, MediumFast 0.10, squad 0.40, DM 0.15 (+ routing ACK). Hop limit 3
  (EVENT_MODE cap; also the QR's value).
- Scenarios: **stock** (2.7.26-like: no secondary copy, no event mode, no 2.8 floor/dedup);
  **EF patch, 15 min** (secondary forest-chat copy every round, >= 15 min apart); **EF patch,
  cell change** (committed ef27 cf1f92e: copy on an 18-bit cell change or a 2 h keepalive,
  evaluated only when the primary position is sent, at most one round per 15 min). Both EF
  scenarios have EVENT_MODE, the 2.8 floor and relay dedup.

**Gateways.** 30 trusted per-camp gateways under `msh/EFT` (24 in camps, 6 at stage edges, which
are the stage RF cross-check gateways), elevated, hearing any transmitter within 1 km. Phone
proxies publish under `msh/EF` (ingest labels them `pub:!id`) and hear like a node. All copies
from trusted gateways and 3 random proxy copies per packet go into the ingest (the rest are
identical duplicates; they are counted for volume). Arrival latency 0.2-1 s (trusted) or
0.5-4 s (phones) plus 0.3-1.2 s per hop. A copy is lost at a gateway with pessimistic ALOHA
probability `1 - (1 - e^(-2U))^k` (U = channel use there over the last 15 min, k = transmitters
it hears).

**Envelopes** are built exactly like `tests/synth.py` (its `encrypted_packet`: firmware AES-CTR
nonce, published channel keys, channel hash), with real protobuf Position / Telemetry / User /
text payloads and Data.bitfield bit 0 set unless the node opted out.

## 2. Airtime

**Formula** (Semtech SX127x/SX126x datasheet, AN1200.13), `efsim/radio.py`:

    T_sym      = 2^SF / BW                                   = 2.048 ms  (SF 9, BW 250 kHz)
    T_preamble = (n_preamble + 4.25) * T_sym                 = 41.5 ms   (Meshtastic preamble 16)
    n_payload  = 8 + max(ceil((8 PL - 4 SF + 28 + 16 CRC - 20 IH) / (4 (SF - 2 DE))) * (CR + 4), 0)
               = 8 + ceil((8 PL + 8) / 36) * 5               (CR 4/5 -> CR=1, CRC on, explicit header, DE 0)
    T_packet   = T_preamble + n_payload * T_sym

PL = 16-byte Meshtastic header + encrypted Data (AES-CTR adds nothing; PKI DMs add 12 bytes).
Checked against the Semtech calculator (SF7/BW125/20 B = 56.58 ms, `simtests`).

| Packet (real protobuf sizes) | PL bytes | Airtime |
|---|---|---|
| Position (squad exact or forest-chat 18-bit) | 48 | 170.5 ms |
| Device telemetry | 50 | 180.7 ms |
| Nodeinfo (with 32-byte public key) | 92 | 272.9 ms |
| Text, 38 characters | 60 | 201.2 ms |
| DM (PKI) | 72 | 231.9 ms |
| Routing ACK (PKI) | 41 | 160.3 ms |

**Hop model.** The site is cut into 500 m relay zones (R = handheld range in a crowd). A packet is
rebroadcast once by each occupied zone it reaches, wave by wave across neighbouring zones, for up
to 3 waves (hop limit 3). Managed flooding's "cancel if I hear another relay" is what keeps it to
about one relay per zone; an empty zone cannot relay. Every transmission occupies the channel
within R. Utilisation at a place = airtime transmitted within R of it / 15 min. This is
**offered** load: above about 40 % most of it collides.

### Results (EF patch, cell change, 18 bits, 1,200 nodes, 4 days; `charts/airtime_by_area.png`, `heat_peak.png`)

| Area | Peak 15 min, gated | Peak, no gate (Sat) | 4-day mean | 15-min bins > 25 % | > 40 % |
|---|---|---|---|---|---|
| S1 Main | 237 % | 410 % | 62 % | 262 / 384 | 232 |
| S2 Big Tent | 230 % | 349 % | 58 % | 262 | 228 |
| S3 Forest | 149 % | 227 % | 41 % | 241 | 176 |
| S4 Grove | 204 % | 293 % | 50 % | 245 | 194 |
| S5 Clearing | 251 % | 336 % | 61 % | 250 | 222 |
| S6 Hideaway | 144 % | 239 % | 37 % | 218 | 162 |
| Camps, inner ring (0.95 km), worst | 217 % | 318 % | median of camp means 35 % | | |
| Camps, outer (1.9 km), best | 8 % | 16 % | 2-6 % | | |

Peak for all areas is Saturday night 01:30, after the S2 headliner; the main-stage curve
(`airtime_over_time.png`) sits at 50-280 % offered from 12:00 and is below 10 % only from 03:00 to 10:00.
Percentages above 100 % are offered load. What actually happens there: most packets collide, the
gates hold positions and telemetry back, and the trusted gateways lost 22 % of copies to collisions
(1.27 M of 5.69 M). Even so, 90 % of the unique uplinkable packets reached the ingest, because
each one is heard many times.

**Scenarios** (gated runs, peak at S1 / 4-day mean at S1; origin airtime over 4 days):

| Firmware | S1 peak | S1 mean | Positions sent | Positions held by the 25 % gate | Origin airtime |
|---|---|---|---|---|---|
| Stock 2.7-like (no secondary copy, no EVENT_MODE) | 221 % | 62 % | 362 k | 203 k | 88.3 ks |
| EF patch, copy every 15 min | 250 % | 62 % | 379 k | 169 k | 85.5 ks |
| EF patch, copy on 18-bit cell change / 2 h | 237 % | 62 % | 374 k | 181 k | 84.7 ks |
| EF patch, 17-bit cells | 199 % | 57 % | 371 k | 181 k | 84.2 ks |

Stock uses about as much airtime because, without EVENT_MODE, telemetry is scaled only x2.6 instead of
x7.6 (47 k vs 16 k telemetry packets). The forest-chat secondary copies are about 40 k over 4 days
(about 10 % of positions); "cell change" sends only about 3 k (2 %) fewer than "every 15 min".

**Sensitivity** (Saturday 12:00 to Sunday 12:00, EF cell change, 18 bits; S1 peak 15 min / 24 h mean):

| Variant | Gate | S1 peak | S1 mean | Positions sent | Held by gate |
|---|---|---|---|---|---|
| baseline | off | 410 % | 97 % | 150 k | |
| baseline | on | 287 % | 69 % | 102 k | 139 k |
| stock 2.7-like | off | 375 % | 99 % | 146 k | |
| EF patch, every 15 min | off | 408 % | 97 % | 150 k | |
| no congestion scaling | off | 449 % | 137 % | 216 k | |
| EVENT_MODE off (coefficient /100 instead of /25) | on | 389 % | 75 % | 111 k | 170 k |
| **squad smart position 300 s / 200 m** (from 30 s / 100 m) | off | 282 % | 59 % | 77 k | |
| same | on | 248 % | 49 % | 61 k | 112 k |
| hop limit 2 | off | 394 % | 83 % | 150 k | |
| same | on | 324 % | 65 % | 120 k | 81 k |
| **hop limit 2 + smart 300 s / 200 m** | off | 268 % | 50 % | 77 k | |
| same | on | 246 % | 43 % | 65 k | 84 k |
| handheld range 300 m / 800 m | on | 312 % / 396 % | 77 % / 95 % | | |
| two relays per zone (rho = 2) | on | 269 % | 58 % | 36 k | 578 k |

With the gate on, savings are partly turned into more positions getting through: hop limit 2
sends 17 % more positions, so its gated peak is higher. Compare the "off" rows for load.

**Verdict: yes, it saturates.** On these assumptions no tested setting keeps the stage areas under
the 25 % polite gate during set times. The biggest single lever is the squad smart-position
interval. At 30 s / 100 m a walking crowd sends a squad position about every 2 minutes; at 300 s / 200 m
the offered mean at S1 drops 39 %. Hop limit 2 (which `USERPREFS_EVENT_MODE` could set instead of 3)
saves a further 14 % at the stages, because most relaying near a stage is in the first two waves.
Together they halve the evening mean (97 % -> 50 % offered). The peak
around headliners still stays above 100 %. EVENT_MODE congestion scaling already saves about 30 % of
mean load, and the node DB cap (120-200) sets its strength. A shorter preset (ShortFast is about
3.2x less airtime per packet: 53 ms vs 171 ms for a position) is the remaining big lever, at the
cost of range; it was not modelled.

**Consequence for busy levels:** the 25 % gate skips exactly the positions of people standing in
a crowd (181 k skipped over 4 days, 1 in 3), so presence undercounts most where it matters most.


## 3. Pipeline accuracy (bot reply and dashboard)

How the levels will be used: a **bot reply** (attendee DMs "busy" to the EF bot on the mesh: the
level from `busy_json`, after Laplace noise and k = 5) and the **organiser dashboard** (internal
present count, no noise). Ground truth = node carriers inside the polygon, whether or not their
node is on. Evaluated at every publish tick (5 min) from 12:00 to 03:00 local, 6 stages x 4 days =
4,320 stage-ticks. `charts/accuracy_friday.png` shows Friday; `accuracy_by_scenario.png` the scenarios.

**Bot reply (level), EF patch cell change, 18 bits:**

| Window for "present" | Level exact | Within one level | When truly Busy/Packed, reply says Busy+ | False Busy+ when truly Quiet/Normal |
|---|---|---|---|---|
| 15 min (current `present_nodes`) | 67 % (bot, after noise) / 63 % (before) | 92 % | 32 % | <1 % |
| 35 min | 70 % | 98 % | | |
| 60 min | 73 % | 98 % | 68 % | 1.7 % |
| 120 min | 73 % | 98 % | | |
| 60 min, 17-bit cells | 72 % | 96 % | **85 %** | 6.6 % |
| 60 min, polygons padded +60 m | 70 % | 94 % | | |
| **Proposed: forest-chat copy also on its own 30-min timer**, 15 min | 74 % (bot) / 72 % | 98 % | 60 % | <1 % |
| same, 60 min | **79 %** | 98 % | **75 %** | 1.8 % |

92 % of wrong 15-min replies are too low. The root cause is the primary cadence. A squad member
standing at a stage sends a primary only every 1.9-3.5 h (congestion-scaled), or not at all while
the 25 % gate holds it. The committed patch sends the forest-chat copy only with a primary, so most
of the crowd is invisible to a 15- or 60-min window. The proposed 30-min timer (`--sec-timer 1800`;
not in the committed patch; still polite-gated, still at least 15 min apart) fixes most of this.
It costs 55 k more packets over 4 days (+11 %), +3 % mean stage airtime, and no change in peaks.
Stock firmware (no forest-chat copy for squad members) is the worst: Busy recall 17 % (15 min) / 39 % (60 min).

**Dashboard (count):** with a 60-min window the count is 55 % of the true number of carriers (84 %
of the nodes that are switched on and share position; the rest is opt-out, flat batteries and people
whose last position was outside). MAE is 32 people per stage-tick. The ratio is stable enough to
calibrate. Fit
one factor on Thursday-Friday and test it on Saturday-Sunday, and level agreement rises from 62 %
to 71 % (60 min) and from 53 % to 73 % (15 min). Stock calibrates to 81-83 %, because its
count is a steady sample of non-squad nodes. Correlation with truth is 0.84-0.91 (60 min) at every
stage, so the dashboard's *shape* is right and its absolute number is low.

**Lag:** best cross-correlation lag 0-5 minutes at every stage. When the truth crosses 60 (Busy), the
60-min estimate follows in a median of 5-10 minutes at S1/S2 (15-min: 17-70 min). At S3 both
windows mostly miss Busy (median "lag" 170-180 min means missed). The longer window adds no real lag on the way up.
It does hold "Busy" for up to about an hour after a set ends (`accuracy_friday.png`, S1 after 24:00).

**k-anonymity:** 2,272 of 4,320 stage-ticks (53 %) were suppressed (noisy count < 5). In 480 of them
the truth was >= 5 and in 144 it was >= 15. **Suppression never changes a bot reply**: k = 5 is
below the Quiet bound (15), and `busy_json` shows a suppressed stage as Quiet, which is what the
unsuppressed level would say anyway. So k protects nothing beyond what the level bands already
hide. It only matters for the dashboard if the dashboard shows counts.

**RF cross-check (`rf_counts`):** a stage-edge trusted gateway hears about 1 km, which covers most
of the site, so `rf_counts` counts the whole area, not the stage (level exact 43-46 %). Use it only as a
"stage gateway is alive and hearing people" signal, not as a count.

**17 vs 18 bits:** at the large stages, 18 bits is slightly closer before calibration (S1 54 % vs 51 %
exact) and after calibration (71 % vs 68 %). 17 bits needs no calibration (ratio 1.0, because
neighbouring cells add the people standing just outside) and catches Busy far more often (85 % vs
68 %), but gives 7 % false Busy at the small stages. 17 bits is also 4x the area per cell (364 x 265 m),
which is better for privacy.

**Polygon size:** S5 (70 x 50 m) and S6 (50 x 40 m) are smaller than one 18-bit cell (182 x 132 m).
Their levels are right 84-95 % of the time only because they are almost always Quiet. Padding all
polygons by 60 m raises the count (ratio 1.1) but lowers level agreement after calibration (65 % vs
71 %), because it pulls in people passing by.


## 4. Abuse: spoofing public gateway and floods

Friday 17:00-24:00, 1,200 nodes, full EF pipeline, all attacks at once (`run_abuse.py`, `out/abuse.json`,
`charts/abuse_s1.png`). Clean run vs attacked run, same seed:

| Attack | Volume | Effect |
|---|---|---|
| A1 spoofing public gateway `!ef000100` (= the S1 trusted gateway id) on `msh/EF`, replaying every S1 trusted envelope 0.5 s early | 9.9 k | trusted `rf` table **identical** (210 rows; spoof rows only under `pub:!ef000100`); but S1's `rf_counts` falls to 0 within 10 minutes and stays there, and every other stage loses 7-25 on average (bug 1) |
| A2 60 invented nodes posting forest-chat positions at S1 every 5 min | 3.6 k | S1 present +39 on average; S1 bot level changed in 27 of 84 ticks (bug 2) |
| A3 forged positions at S6 for 50 real node ids every 10 min | 1.5 k | S6 present +32; empty S6 reads Normal/Busy in **59 of 84 ticks** (bug 2) |
| F1 one gateway, 300 junk envelopes/s for 10 min | 180 k | 168 k dropped by the per-gateway bucket (`rate_limited`), rest `decrypt_failed`; no effect on stats |
| F2 400 gateway ids x 0.28/s for 2 h (under the per-gateway bucket) | 792 k | all `decrypt_failed`; no effect on stats |

**Trusted statistics:** the trusted `rf` and `hops` tables are byte-identical with and without the
attacks, so trusted-root isolation holds for storage. The busy *index* is not isolated
(bugs 1 and 2).

**Alerts:** clean run, 0 alerts (no false positives at real traffic). Attacked run, 4 alerts in 3 hours,
each condition **at most once per hour**: hour of F1, `drop ratio 189741/281794` and
`rate_limited=167801`; each F2 hour, `drop ratio ~400k/455k`. A2 and A3 raise no alert, because a
spoofer that sends valid traffic is invisible to drop and rate alerts. F2-style floods from one
connection get past both the per-IP nftables limits (110 pkt/s, 23 KB/s) and the per-gateway bucket,
because the gateway id in the topic is chosen by the publisher. See recommendation 9.


## 5. CGNAT / Starlink: honest gateways sharing one public IPv4

Model (`efsim/cgnat.py`, `run_cgnat.py`, `out/cgnat.json`; tests in `simtests/test_cgnat.py`):
a per-second copy of the broker's per-IP rules in `deploy/nftables-efmesh.nft` (read only; nothing edited):
over 20 concurrent connections, the SYN is dropped (no ban); over 10 new connections/min with burst
30, a 1 h ban; over 51,200 B/s (burst 204,800) or 200 pkt/s (burst 400), throttle; over 30 throttled
packets/min (burst 100), a 1 h ban. The concurrency cap is checked before the rate rule, as in the file. Traffic
per gateway is taken from the sim at Saturday 22:00-23:00. A trusted gateway averages 0.5
envelopes/s (max 0.71), with 10-s bursts up to 9/s. Each envelope is about 210 B on the wire and
one TCP segment (worst case). Phone proxies reconnect after flaps and app backgrounding. A dropped
SYN retries at 1/3/7/15/31 s, then backs off. A session that died without FIN keeps its conntrack
entry until the broker times it out (1.5 x keepalive).

| Case (one public IPv4) | Current limits: delivered | Why | Bans |
|---|---|---|---|
| A 30 camp gateways, steady | 68 % | 10 gateways never get a connection (cap 20) | none |
| B same, 2-min Starlink outage | 59 % | cap; reconnect storm | none |
| C 30 phone proxies, flap every ~10 min | 58 % | cap + stale conntrack | none |
| D 30 phones, flap every ~3 min | 38 % | cap + stale conntrack | none |
| E 10 camps + 20 phones, outage | 53 % | cap | none |
| F 15 camp gateways, steady | 99.8 % | fits | none |
| G 18 phones, flap every ~90 s | 42 % | stale entries fill the cap | none |
| H 18 camps, 30-s outage | 91 % | stale entries + reconnects over 20 for ~45 s | none |
| I 18 camps, 30-s outage every 10 min | 89 % | as H, repeated | none |

- **Bans:** none in any realistic case. Because the concurrency cap is checked first, surplus SYNs
  are dropped before they reach the rate meter. A connection-rate ban needs more than 10 successful
  new connections a minute while *under* the cap. In the model that takes about 18 phones each
  flapping every 30 s (unit test). Byte and packet limits are never reached: 30 gateways together
  peak at 245 pkt/s and 52 KB/s for one second, inside the bursts, and average 15 envelopes/s (3 KB/s).
- **The binding limit is 20 concurrent per IP.** Honest camps are *capped*, not banned. The 21st
  gateway behind a shared address gets no connection at all, and phones flapping on a busy cell keep
  stale entries that eat the cap.
- **The real CGNAT risk is the shared ban.** A Starlink or carrier CGNAT address is shared with
  strangers. One abusive client behind it, or one misconfigured phone, earns a 1 h ban for every
  EF camp on that address. The `trusted4` allowlist cannot help, because CGNAT addresses are shared
  and change.

**Option evaluated: trusted per-camp logins on a separate TLS port (8884), public stays on 8883.**
Recommended. With 8884 limits of 64 concurrent, 60 new/min (burst 128), 500 KB/s, 2,000 pkt/s and a
600/min excess allowance, every case above delivers 87-100 % with no drops at the cap. The residual
loss in B and E is the outage itself. Conditions:
1. 8884 must have **its own meters and its own ban sets**, so a public-port ban on a shared address
   does not cut off the trusted camps. Better still, no ban on 8884 at all: throttle only, and rely
   on per-camp credentials (mTLS or per-camp username) plus the ingest's per-gateway token bucket.
2. Broker ACL: each camp login may publish only under `msh/EFT/...` with its own gateway id
   (Mosquitto `pattern write` with `%u` or `%c`), so a stolen camp login cannot pose as other gateways.
3. Prefer IPv6 where the uplink has it (Starlink gives each dish its own prefix). The rules
   already limit per /64, so each camp then has its own limits.
4. Public 8883 can stay strict but sized for one carrier CGNAT address of phones: 48 concurrent,
   30 new/min (burst 60), 256 KB/s, 1,000 pkt/s, 120/min excess (burst 400). Case D then delivers
   96 % with 174 SYNs dropped at the cap and no bans. Keep the order "cap, then rate": it is what
   stops honest reconnect storms turning into bans.
5. Broker keepalive of 60 s or less, so stale sessions from flaps free their conntrack slot within 90 s.
Cost: a second listener and certificate, and a second firewall rule. Some guest or carrier networks block
unusual ports (8883 is already one), so test from a Starlink dish and two US carriers before the event.


## 6. Bugs found in efmesh-ingest (not fixed; failing tests in `bugs/test_ingest_bugs.py`)

All four tests FAIL against efmesh-ingest a0ebf34 (`./sim.sh -m pytest -q bugs`: 4 failed).

1. **Trusted RF cross-check is not isolated from public gateways** (`test_bug1_*`). `nodes.last_gateway`
   records the gateway of the *first* copy of the node's newest packet. If a public-root copy
   (`pub:!id`) arrives first, which is normal for a phone proxy near the sender and trivial for a
   spoofer replaying what it hears 0.5 s early, `busy.rf_counts()` loses the node even though the
   trusted stage gateway heard it. A forged new packet id for a real node (channel keys are
   published) does the same. Fix idea: keep a separate `last_trusted_heard` / `last_trusted_gateway`
   per node, updated from trusted copies including duplicates, and base `rf_counts` on that.
2. **Busy levels accept positions from any gateway** (`test_bug2_*`). 60 invented node ids with
   forest-chat positions inside a stage, all from one public gateway, turn an empty stage "Busy".
   PLAN section 6 says spoofed ids can't pollute stage stats; that holds for RF stats, not for the
   position-based level. Fix ideas: count a node only if a trusted gateway or at least two
   distinct gateways heard it in the window; cap new node ids per public gateway per hour; flag
   stages whose count is carried by one gateway.
3. **Drop-ratio alert counts duplicates as kept** (`test_bug3_*`). `MqttIngest._count()` adds `dup`
   to `_kept`. With every node a gateway, each packet arrives ~25 times, so junk must outnumber
   all duplicate copies before the 50 % alert fires: 600 real packets x 30 copies plus 5,000 junk
   envelopes (89 % of unique traffic) raises no alert. Fix: count `new` only, or compute the ratio
   on unique packets.
4. Smaller, no test: the hour-rollover check only runs when the next envelope arrives, so the last
   hour before a shutdown (`run()`'s `finally`) is never checked; a public gateway id is a shared
   rate bucket, so anyone claiming a real phone proxy's `!id` can starve that proxy (bucket key
   `pub:!id`); the 20/s, burst 200 per-gateway cap also drops some honest bursts (about 1,600
   honest envelopes over 4 days in the sim); and with k = 5 below the Quiet bound of 15,
   k-anonymity suppression never changes a reply (a hidden stage reads Quiet, which it would anyway).

## 7. Recommendations

1. **Squad smart position 300 s / 200 m (from 30 s / 100 m), and hop limit 2 in EVENT_MODE.** The
   smart interval is the biggest lever (-39 % mean at S1) and hop 2 adds -14 %. Together they halve evening
   stage airtime (offered mean 97 % -> 50 %). Peaks still exceed the channel around headliners, so
   also bench ShortFast before the event.
2. **Keepalive: change it from "2 h, checked only when the primary is sent" to "30 min on its own timer"**
   (polite-gated, still at least 15 min apart, still also on a cell change). At current settings the 2 h
   keepalive does nothing, because EVENT_MODE stretches the primary to 1.9-3.5 h. The timer is the
   best accuracy fix tested: bot exact 67 % -> 74 % (15-min window) or 79 % (60-min), Busy recall 32 % -> 60-75 %.
   It costs +11 % packets and +3 % stage airtime.
3. **Precision: 17 bits for the forest-chat copy.** Accuracy is about the same as 18 bits, and Busy is
   caught much more often without calibration (85 % vs 68 % with a 60-min window). Cells are 4x larger
   for privacy. If 18 bits stays, apply a calibration factor (about 1.5x on the 60-min count, fitted in a pilot).
4. **Presence window 60 min** for both the bot and the dashboard, instead of 15. Exact level goes from
   63-67 % to 72-73 % (79 % with the 30-min timer), and Busy recall doubles. Lag stays about 5 min on
   the way up; levels linger up to an hour after a set.
5. **Thresholds:** keep 15 / 60 / 150 on the *calibrated* count, or the equivalent on the raw
   60-min count at 18 bits: 10 / 40 / 100. Better still, scale per stage to the stage's own capacity.
   150 is out of reach for S3-S6 even when they are full. The bot should say "about" and the time of the count.
6. **Stage polygons:** at least one cell in each dimension (>= 180 x 130 m at 18 bits; >= 365 x 265 m at
   17). Do not pad. Merge or drop stages smaller than a cell (S5, S6 here): the bot cannot tell them apart.
7. **k:** k = 5 below a Quiet bound of 15 changes no reply. Either raise k to 15 (the bot's answer
   is unchanged and the semantics become honest), or drop k and keep only the level bands plus noise.
8. **Fix ingest bugs 1-3 before relying on the cross-check or the alert.** Count a stage only from nodes
   heard by a trusted gateway, or by two distinct gateways in the window. Keep a trusted-only "last
   heard" per node. Compute the drop ratio over unique packets.
9. **Bind gateway id to the connection** on both ports (broker ACL: the topic's gateway segment must equal
   the client id or username), so per-gateway buckets become per-connection and F2-style floods hit
   the per-IP limits. Verify what client id the phone app uses before enforcing this on 8883.
10. **CGNAT:** trusted camps on 8884 with their own meters and ban sets, looser limits (section 5),
    IPv6 where possible. Public 8883 at 48 concurrent / 30 new per min.


## 8. Rerun with Will's 12-22 decisions (19 bits, own 30-min timer, 300 s / 200 m)

Settings: forest-chat **19 bits** (about 91 x 66 m here); EF firmware sends the forest-chat copy from
the position module's **own tick** (`--sec-own`: polite-gated, on a 19-bit cell change or a **30-min**
keepalive, at most one round per 15 min, position packets only); squad smart position **300 s / 200 m**;
**hop limit 3**; presence window **15 min**; k = 5 unchanged. Ingest is efmesh-ingest with the 19-bit
cap. Runs: `air_ef27_19*`, `air4d_ef27_19`, `small_ef27_19` and, for comparison, `small_ef27_18`
(same settings at 18 bits); see the end of `runs.sh`.

**Small-stage scenario.** Two FAKE stages added (`--small-stages`), no stage gateway of their own:
S7 "Honeycomb-size" 45 x 35 m and S8 "Grand Artique-size" 35 x 25 m, centres 130 m apart (80 m
gap), 100-180 m from S1. `--xstage` records, for every node the bot counts at a stage, where that
person really stood at the tick. Adding them shifts some crowd, so S1-S6 here are close to, not
identical with, sections 2-3.

**Bot reply per stage** (level after noise and k, 15-min window, 12:00-03:00, 720 ticks per stage):

| Stage | Exact, 19 bits | Busy recall, 19 bits | False Busy, 19 bits | Exact, 18 bits | Busy recall, 18 bits | False Busy, 18 bits | Truly Busy+ ticks |
|---|---|---|---|---|---|---|---|
| S1 Main | 59 % | 85 % | 6.8 % | 56 % | 83 % | 5.8 % | 411 |
| S2 Big Tent | 58 % | 45 % | 1.8 % | 64 % | 54 % | 3.7 % | 263 |
| S3 Forest | 68 % | 45 % | 0.5 % | 71 % | 50 % | 0.7 % | 140 |
| S4 Grove | 81 % | 0 % | 0 % | 83 % | 0 % | 0 % | 18 |
| S5 Clearing | 81 % | 0 % | 0 % | 89 % | 0 % | 0 % | 17 |
| S6 Hideaway | 93 % | n/a | 0 % | 93 % | n/a | 0 % | 0 |
| **S7 Honeycomb-size** | **81 %** | **22 %** (13 of 60) | **0 %** | 84 % | 50 % | 1.5 % | 60 |
| **S8 Grand Artique-size** | **90 %** | n/a (never Busy) | **0 %** | 76 % | n/a | 1.0 % | 0 |
| All 8 | 76 % | 60 % | 0.7 % | 77 % | 64 % | 1.2 % | 909 |

Six large stages only: 73 % exact / 63 % Busy recall at 19 bits (76 % / 65 % at 18). Section 3's
committed-patch baseline was 63 % / 32 %, and its proposed 30-min timer was 72 % / 60 % (same metric,
`analysis.bot_busy`, which reproduces the 32 % and 60 % of section 3).

**Do the small stages separate?** Yes, better than at 18 bits, but small-stage counts are mostly
people who are not at the stage:

| | 19 bits | 18 bits |
|---|---|---|
| People truly at S7 counted at S7 / at S8 | 84 % / 4.4 % | 80 % / 10.1 % |
| People truly at S8 counted at S8 / at S7 | 82 % / 3.8 % | 80 % / 7.7 % |
| Counted at S7: truly at S7 / at S8 / elsewhere | 37 % / 0.7 % / 62 % | 25 % / 0.9 % / 74 % |
| Counted at S8: truly at S8 / at S7 / elsewhere | 19 % / 2.5 % / 78 % | 12 % / 4.0 % / 84 % |
| Mean count / mean truth at S7, S8 | 9.9 / 15.0, 7.8 / 5.5 | 17.3 / 15.0, 13.5 / 5.5 |

At 19 bits the two stages rarely swap people (2-4 %, half the 18-bit rate) and the false "Busy" at
the small stages goes to zero. "Elsewhere" is people passing between S1, the forest walk and the
stages, plus fixes up to 15 min old from people who have since left (a 19-bit cell is still twice
the size of S7 and seven times S8). At 18 bits S7's higher recall is the wrong kind: its count includes
the neighbourhood (S8 reads 2.5x its truth). With these crowds S7 is truly Busy only 60 ticks and S8
never, so small-stage recall rests on few samples: 19 bits under-reads S7 (ratio 0.6), the same
undercount as the big stages. Small stages read best as "is anyone there" (exact 81-90 %), not as Busy.

**Airtime** (offered load; Saturday 12:00 to Sunday 12:00, six-stage layout, comparable with section 2):

| Run | Gate | S1 peak | S1 mean | Stage mean (avg) | Positions sent | forest-chat copies | Origin airtime |
|---|---|---|---|---|---|---|---|
| Section 2 baseline (18 bits, 30 s / 100 m, copy only with primary) | off | 410 % | 97 % | 83 % | 150 k | 63 k | 32.8 ks |
| same | on | 287 % | 69 % | 59 % | 102 k | 47 k | 24.6 ks |
| Section 2 smart 300 s / 200 m only | off | 282 % | 59 % | 50 % | 77 k | 38 k | 20.4 ks |
| Section 3 proposed 30-min timer (30 s / 100 m) | off | 409 % | 100 % | 85 % | 170 k | 83 k | 36.2 ks |
| **12-22 decisions** | off | **282 %** | **68 %** | **59 %** | 111 k | 72 k | 26.2 ks |
| same | on | **208 %** | **53 %** | **47 %** | 85 k | 58 k | 21.8 ks |

Against the earlier baseline the 12-22 settings cut S1 offered load by about 30 % (peak 410 -> 282 %,
mean 97 -> 68 % ungated; 287 -> 208 % / 69 -> 53 % gated) and origin airtime by 20 %. The own 30-min
timer costs back about 16 % mean stage load over smart 300 s / 200 m alone (forest-chat copies 38 k ->
72 k per day). Over 4 days (`air4d_ef27_19` vs `efcell18`, gated): S1 peak 237 -> 122 %, mean 62 -> 45 %,
packets 471 k -> 386 k, origin airtime 84.7 -> 70.2 ks. forest-chat text is unchanged (3.0 k per day,
all from people): the firmware copies are position packets only. **It still saturates**: stages are over
the 25 % gate in about the same share of 15-min bins (392 vs 397 on Saturday), so the polite gate still
holds back a third of positions in crowds and keeps counts low.


## Appendix: files

- `out/summary.json` all metrics; `out/<run>.json` raw series; `out/abuse.json`; `out/cgnat.json`
- `charts/*.png`: layout, airtime_by_area, airtime_over_time, heat_peak, accuracy_friday,
  accuracy_by_scenario, abuse_s1
- Assumptions to bench: congestion scaling in 2.7.26 (only master was read; the stock scenario
  assumes the same formula without EVENT_MODE); handheld range 500 m in a crowd (sensitivity
  300/800 m below); one relay per occupied zone (sensitivity rho = 2); phone proxy behaviour.
