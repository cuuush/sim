# Why a broadcast can split the crowd at Ranch Arena

## Try this on the map

[Open the Medium Turbo example](https://cuuush.github.io/sim/?source=451&inspect=34&preset=MediumTurbo) and tap **Link details → Packet trace**. Node 451 in Terawatt sent a public message during peak night. Of the 144 handhelds at Ranch, 29 received it via relays. The strongest copy overlapped another packet for 74 receivers, was too weak for 39 and reached two while they were already listening. The same sender reached all 144 in the quiet comparison.

**Node 034** missed all 18 copies. Seventeen were too weak. The strongest, from Node 430, cleared its sensitivity threshold by 3.4 dB. By then Node 034 had locked onto a group message from Node 084. The packets overlapped for 51.2 ms. You can see why adding transmitter power alone might fail to resolve a miss.

This example uses 500 handhelds, ten camp clients and independent channel waits. Run `node scripts/ranch_audit.mjs --current` to reproduce it. The web simulator starts on Medium Turbo. These results describe one request in the model.

## Earlier five-camp study

[Receiver records](out/ranch-reception.csv) · [Reproduction script](scripts/ranch_audit.mjs)

**Node 145 at Sherwood Court reached 92 of the 144 handhelds at Ranch.** All 92 first heard a relay. Of the other 52, 23 were already receiving DMs when their strongest copy arrived, 22 never heard a copy above sensitivity, and seven lost their strongest copy to interference. None of the 52 was transmitting during its strongest copy.

This earlier example uses MediumFast and the five-camp peak-night layout. An individual send depends on its origin, the layout, the time and the traffic. These examples do not establish reception rates at the festival.

## What happened at one radio

The earlier receiver records show the following sequence for Node 009. Times are relative to the message request. The clock can show a delay before the original sender gets on air.

| Time | Receiver event |
|---|---|
| +4.014 s | Node 133 began sending a DM. |
| +4.025 s | Node 009 acquired that packet. A radio can follow one packet at a time, even when it cannot read the payload. |
| +4.078 s | A copy of the broadcast arrived from Node 494 at −129.5 dBm. That cleared the modeled X1 threshold of −130.0 dBm by 0.5 dB. |
| +4.165 s | The DM ended after overlapping the broadcast for 86.0 ms. The broadcast preamble had passed, so the radio could no longer synchronize with that copy. |
| +4.280 s | Node 494 finished sending. All 22 other copies in this trial were below Node 009's sensitivity. |

An afternoon example is less marginal. For Node 211 in Camp AC, Node 001 at Ranch had one copy at −117.6 dBm, 12.4 dB above its threshold. Node 001 had already acquired a DM from Node 187, and the remaining 20 copies were too weak.

## Compare nearby and distant senders

Each row is one public broadcast paired with an isolated broadcast. Both use the same terrain, radios, hardware, positions, seed and request time. The sender is excluded from the Ranch audience. Direct and relay count the **first successful decode**. The four failure columns classify each missed recipient once using the **strongest completed copy**. A person can miss weaker copies for other reasons. The CSV includes all failed-copy counts for each miss.

| Scene | Sender | Direct | Via relay | Already receiving | Weak | Interference | Sending | Total received | Quiet |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Afternoon | 001 · Ranch | 51 | 0 | 0 | 0 | 0 | 0 | 51/51 | 51/51 |
| Afternoon | 053 · Sherwood Court | 0 | 52 | 0 | 0 | 0 | 0 | 52/52 | 52/52 |
| Afternoon | 275 · Camp Bass | 0 | 0 | 1 | 5 | 46 | 0 | 0/52 | 52/52 |
| Afternoon | 211 · Camp AC | 0 | 9 | 21 | 18 | 4 | 0 | 9/52 | 52/52 |
| Afternoon | Beacon 1 · Good Life | 0 | 52 | 0 | 0 | 0 | 0 | 52/52 | 52/52 |
| Peak night | 001 · Ranch | 142 | 1 | 0 | 0 | 0 | 0 | 143/143 | 143/143 |
| Peak night | 145 · Sherwood Court | 0 | 92 | 23 | 22 | 7 | 0 | 92/144 | 144/144 |
| Peak night | 275 · Tripolee | 0 | 144 | 0 | 0 | 0 | 0 | 144/144 | 144/144 |
| Peak night | 451 · Terawatt | 0 | 140 | 0 | 2 | 2 | 0 | 140/144 | 144/144 |
| Peak night | Beacon 1 · Good Life | 113 | 31 | 0 | 0 | 0 | 0 | 144/144 | 144/144 |

**Why can a weak-signal miss disappear on a quiet channel?** Other traffic affects every candidate relay. A different radio can win the backoff, hear a duplicate or miss the packet entirely. Removing other traffic changes which copies reach Ranch. In the night example the loaded run had 23 transmissions and the quiet run had 34. The quiet comparison measures the result of that whole change. It cannot attribute every additional delivery to an occupied decoder.

## How to use this when planning

- **Check the red marks after the final copy.** Seeking to the beginning of a transmission shows its modeled signal area. A receiver can still be waiting for a later relay. The area report scores the whole send.
- **Open the reach pie and compare the loaded and quiet runs.** If both struggle, inspect the signal margin and test a higher camp beacon or a different location. If quiet succeeds but many loaded copies overlap, compare the same sender and audience with less offered traffic, a shorter airtime preset or fewer relays. Increasing the hop limit can also add contention.
- **Repeat across senders and send times.** Radios in the same crowd can lose a copy to the same competing transmission. Hundreds of receivers observing one flood are correlated observations. They cannot replace repeated field trials.

## Reproduce and interpret the evidence

Run `node scripts/ranch_audit.mjs > out/ranch-reception.csv` from the repository root. The script uses EF27, MediumFast, three relay hops, 50,000 attendees, 500 handhelds, five camp clients, the default 50/50 card mix, seed 42 and crowd seed 2025. It submits one request at 130 s in each fresh run. Mixed traffic includes normal position, public, group and DM activity. Quiet preserves this message's own retries, relays and interference. The script checks that each missed radio accounts for every completed copy, that weak signals were below the device threshold and that each reported competing packet overlapped in time.

The [decoder](web/reception.mjs) models preamble acquisition, one half-duplex receiver, interference, capture and header failures. A lock must have formed by the time the desired copy starts to count as already receiving. An earlier version could label capture during a preamble as a prior lock depending on unrelated event boundaries. The correction changes the diagnosis. It does not increase delivery or lower airtime. Concurrent interference can involve several signals. The CSV identifies the strongest competitor for a collision and the actual decoder owner for a lock. Blank failure counters on a successful reception mean that failures before success are not retained.

The RF model approximates paths and hardware thresholds. Capture timing, body and tree losses, traffic rates and real device behavior remain uncertain. The overlay interpolates a reference receiver between samples. Individual handhelds use their own modeled paths and sensitivities. See [receiver assumptions](RECEIVER.md) and the [airtime audit](OCCUPANCY.md).
