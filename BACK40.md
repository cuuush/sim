# Can Back 40 reach GA camping?

**Try a camp client near the Back 40 sender at about 8–10 ft first.** Across five simulated afternoon layouts, a 3 m mount delivered nine additional messages to Kilowatt out of 40 attempts. Raising it to 5 m added no further deliveries in aggregate. The sender received just 16 acknowledgments with the 3 m mount. Test the return path before relying on a check-in.

> **Follow-up audit.** The [30-layout replication](RADIO-AUDIT.md) supports testing a Back 40 client first. It uncovered a difference between the simulator and EF27 encrypted-message forwarding that materially changes airtime and reply counts. Treat the mounting height and capacity figures below as provisional.

## Back 40 to Kilowatt, afternoon

| Preset | Relay hops | Extra Back 40 radio | Received in GA | ACK back at Back 40 | Combined TX seconds per message |
|---|---:|---|---:|---:|---:|
| MediumFast | 3 | None | 30/40 | 13/40 | 6.38 |
| MediumFast | 2 | None | 34/40 | 9/40 | 4.95 |
| MediumTurbo | 3 | None | 26/40 | 11/40 | 2.88 |
| MediumTurbo | 2 | None | 25/40 | 8/40 | 1.98 |
| MediumFast | 3 | 2.4 m · 8 ft | 38/40 | 18/40 | 8.40 |
| MediumFast | 3 | 3 m · 10 ft | 39/40 | 16/40 | 8.41 |
| MediumFast | 3 | 5 m · 16 ft | 39/40 | 17/40 | 8.35 |

**How to read this.** An ACK requires the message to get through and a separate acknowledgment to get back. A missing ACK does not establish that the friend missed the message. Combined time sums airtime across all radios for that request, including forwarded copies and acknowledgments. Simultaneous transmissions count separately. A failed send that dies early can be cheap in airtime. Use [Traffic](TRAFFIC-AUDIT.md) for busy time at a particular location.

MediumTurbo cost less airtime here and lost some deliveries. Two hops sometimes improved forward delivery while reducing confirmations. Neither result establishes a festival-wide optimum. Eight sends on each layout share the same shadow losses. The five layouts provide only five samples of spatial variability. A one-message difference between mounting heights gives little reason to prefer one.

## Run the test

1. [Play Back 40 to GA](https://cuuush.github.io/sim/?scenario=back40&preset=MediumFast) or choose it in **Scenarios**. Open **Delivery** or the missed count. The scenario chooses an existing camper in each area before computing the radio paths.
2. Choose **Inspect link → Test settings**. Compare deliveries, ACKs and airtime over the same eight send times. Tap a proposed setting to try it in the simulator.
3. For a placement test, choose **Inspect link → Test a camp beacon** and tap inside the small gold Back 40 rectangle southeast of the venue. The first row retains your existing network. Selecting a height adds the radio. Pinch to aim more precisely.
4. For a field test, check the actual mount height and antenna, repeat the trip in both directions, and log sent, received and acknowledged frames. Move the mount between trials. Compare to a period with the beacon off. Use only authorized sites and coordinated channel settings.

[Reproduction script](scripts/back40_study.mjs) · [All 35 rows](out/back40.csv)

```sh
node scripts/back40_study.mjs > out/back40.csv
```

Each run uses 50,000 attendees, 500 handhelds at 1.22 m, five existing 3 m camp clients and ordinary background traffic. Test requests occur at 10, 40, …, 220 seconds. The extra camp client uses the same 24.5 dBm model as the other five at map point (1455, 1230), adjusted to nearby clear ground if needed. Mount heights are above local ground. Seeds 42–46 vary radio carriers, placements, pair shadowing and traffic timing. Within each seed the original radios stay in place. The browser starts at seed 42. A nearby tap, a different setting, or a different placement can change the outcome.

These figures estimate what to test. Camp interiors are hand-aligned, canopy and crowd losses need [field calibration](FIELD.md), and the [packet model](SIMULATION.md) omits automatic retries and route learning. The test estimates a single DM and its ACK under those assumptions.
