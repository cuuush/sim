# Simulator FAQ

Tap a radio on the map, choose **Everyone**, **Group** or **Direct**, then tap **Transmit**. Open **Delivery** to inspect a receiver. For a ready-made test, pick **Scenarios** and compare the result in **Review**.

## Sending messages

### Does 40% channel use block a broadcast from Sherwood Court?

No. At 40% on the sender’s own meter the random wait for a local message can double in range. Other radios may already be receiving a packet, two copies can overlap, or the only relay out of the crowd can miss the message. The nearby stage label is a separate listener. [See the same sender tested at twelve times](SHERWOOD.md).

### How can I try the experimental firmware?

Select **EF Mesh · EF27** under **Crowd & radios → Firmware** and turn on **Experimental patches**. The same switch is available in Network load settings. It changes how handhelds handle duplicate private broadcasts and fresh GPS fixes. It can also remove the only relay to a distant friend. **EF27 event scaling** in Advanced settings is a separate feature, enabled by default on EF27. [Read the trial and its risks](EF27-TRIAL.md).

### Why does a group text trigger so many relays?

A group of five includes you and four friends. You send **one encrypted broadcast**. Only members with the key can read it, but other radios can still forward the packet. The number of relays depends on the surrounding mesh.

In both modeled builds, a radio without the key can recognize a duplicate without canceling its first queued copy. Its short history can also forget an older packet. [See how encrypted copies behave in the queue](QUEUE-AUDIT.md).

### Why does each radio have a different group?

In Mixed traffic every handheld starts in one active squad. The [festival survey and assumptions](SQUADS.md) give most people small groups and a few much larger ones. The Group button opens the sender’s own squad. [Nearby friends can leave together](SQUAD-DYNAMICS.md). The default varied squads keep existing friendships when you add radios to the same layout. You can edit it, shuffle it or set **Advanced settings → Vary squad sizes** off for groups of five. Private GPS sharing has its own setting.

### How do I know my friend got the message?

A direct message (DM) requests an acknowledgment (ACK) by default. **Delivered** means the receiver decoded it. **Confirmed** means the ACK also made it back. Only your friend can tell you whether they read it.

A broadcast has no receipt for each person. Hearing another radio repeat it can stop a retry even when a friend missed it. The simulator can show each recipient because it models both ends.

### Why does a direct message use relays?

**Direct** means one intended receiver. A DM can still cross several radio links. With **Auto**, a radio can reuse a learned next hop. Without one, it can let nearby radios forward the packet. The reply may find a different route.

The test assumes both friends already have each other’s public keys. Reopen **Direct** to try **Fresh** (forget between sends) or **Trace** (try a traceroute first). In a single test with background traffic, the delivery clock includes route discovery. [See timing examples](TIMING-AUDIT.md) · [How radios learn a route](SIMULATION.md#reading-a-route)

### Who can reach the radio I selected?

With **Everyone** or **Group** selected, tap the two arrows next to the sender. Each other handheld in the audience tries a separate DM back to that radio on a quiet channel. **By area** shows arrivals and returned ACKs. Choose a sender and **Open DM** to try the pair with background traffic. [How incoming reach is tested](BEACONS.md#who-can-reach-this-radio)

## Reading a replay

### Why does a route appear before the shading finishes?

The simulator calculates links between actual radios first. The line traces the first copy that arrived in the simulated send. The map then samples thousands of other locations to shade the range of a typical wearable. The bright moving edge shows calculation progress.

The finished outline estimates **direct** signal strength. A relay can reach beyond it. [How to read a route](SIMULATION.md#reading-a-route)

### Why did nearby radios miss my message?

Even in the same crowd, one radio may be transmitting, listening to another packet or losing the signal in interference. Bodies, trees and vehicle roofs also affect the signal. Open **Delivery**, select a missed radio and inspect the evidence for that attempt.

For a comparison, try **Propagation only** in the audience menu. This removes background traffic. Your own relays and retries can still collide, and relay timing can change. [See the Ranch Arena example](RANCH.md)

### What do the hop numbers and colors mean?

The original sender starts at **Direct**. A radio marked **1** forwards the first relay copy. Three relay hops allow up to four radio links on a path. Many radios can forward at the same depth. A smaller limit can free airtime, but it can also cut off a distant receiver.

In a message replay, wave colors identify the transmitting hop. In **Network load**, colors identify message types. [Compare hop limits](CONFIGURATION.md)

### Did all those radios really send at once?

**Steps** groups sends at the same hop so you can see which reach they added. **Timeline** shows their individual simulated start times. Relays that hear weaker signals usually choose from a shorter random delay. Two can still pick the same slot.

The timeline starts at the first send and plays at 1× (real time) by default. Drag to zero to see the time spent waiting. The animation stretches the wave so you can follow it. Radio energy crosses a kilometer in about 3.3 microseconds. [Packet timing examples](BROADCAST.md#current-model)

### Why are radios still sending after delivery?

Relays have no list of who got the broadcast. Some copies wait in queues, lose access to the channel or get canceled. **Last delivery** marks the final successful arrival. **Last TX** marks the last transmission. **Queue clear** can be later if a waiting copy gets removed.

Very long simulated waits depend on the traffic and queue assumptions. They have yet to be verified at the festival. [Investigate a long group replay](QUEUE-PRESSURE.md)

## Network load

### What does 40% channel use mean?

Tap a percentage on the **Network load** map for its relay share and nearby queue, capacity and drop readings. **Full report** opens the detailed breakdown. Zoom in to separate nearby labels or use the area menu. Each percentage estimates **channel use** at one point, even when you open Queues or Drops. It shows the reception time a passive radio would log. The solid line uses six ten-second buckets, including the current one. The dashed line uses the same packet credits over exactly 60 seconds. **Detectable** counts time with at least one signal above sensitivity in the last minute. Overlap counts once, even if no packet decodes.

At **25%** and **40%** the firmware can hold back some routine reports. The reading alone cannot tell you how many messages failed. Check delivery, queue growth and drops together. [Read the channel meter](CHANNEL-USE.md#read-the-chart)

### How can I tell what is using the channel?

Open **Mix → Mesh sends**. Each bar counts transmissions across the festival in one simulated second. Colors separate public texts, groups, DMs, positions, acknowledgments and other traffic. Every retry and relay counts separately. The numbers below the chart total the latest five seconds.

Tap a map label and choose **Local airtime** to see how much each type contributes to that listener’s meter. **Edit mix** changes the expected proportions of future text requests.

Tap **Channel use** to see seconds by type. **No key** is part of **Relayed**. These radios could forward the encrypted frame without reading the message. The simulator can identify the original type even when the receiving radio cannot.

### Why does traffic continue after I tap Stop?

**Texts/h** sets the average across the whole mesh. At 400 per hour, expect a new text about every nine seconds. Changes take effect on the next unsimulated second, or on **Play** if paused. The numbers below the chart count new requests and relay transmissions over five seconds.

**Stop** sets routine texts to zero. Existing queues, retries, position updates, other automatic packets and any scheduled surge keep running. The blue bars count new text requests per second across the mesh. The channel meter can remember up to a minute. A long tail can also be real traffic in the simulation.

Open **Mix → Mesh sends**. Even with zero new requests, DM copies can dominate. Tap an area for the split between first sends, retries and forwarded copies, the age of the oldest relayed DM, and how many nearby queues contain DM and position packets. An acknowledgment can reach a sender while other radios still have work waiting. [Follow a two-minute burst for the next hour](BURST-RECOVERY.md).

### Does everyone send a GPS update when a set ends?

No. Under **Traffic settings → Movement** choose a stage and the fraction leaving. **Walk** starts the plan and **Hold walk** freezes people while the radios keep running. Only part of each audience moves. Even a walker with sharing enabled needs a fix, enough displacement and time since the last accepted report. A full queue can still reject it.

In the [Sherwood test](DYNAMICS.md), movement triggered almost four times as many requests when the set ended. Original GPS transmissions barely increased. Tap **Channel use → GPS activity** for counts in the current run. See [GPS timing](GPS-DYNAMICS.md) for the differences between the setup guide and firmware.

### Why does a real radio report a different number?

Start with the same location, antenna height, time window and modem. In Live, **Sender radio** includes that radio’s own transmissions. The area meter uses a passive listener. A remote report adds another filter because a busy device can delay a report and the observer can miss it.

When comparing a field recording, check how often the radio received repeats and forwarded packets too. Two simulations can match the same percentage for different reasons. [What to measure in the field](CHANNEL-USE.md#what-to-measure-next)

### Why is the channel busy when people barely text?

**Messages per hour** counts new text requests across all handhelds. One text can cause many transmissions. GPS updates, telemetry and repeat copies can occupy the channel too.

**Baseline** scales text requests with headcount. **Check-ins** requests 150 short texts per hour with an expected split of 10% public, 60% group and 30% DM. Both are estimates.

Keep the layout and text rate fixed. In **Advanced**, vary **Share precise GPS** and compare the same area. The share of festival attendees who enable it is uncertain. [See the matched GPS tests](DEMAND-VALIDATION.md)

### Do map sends use the traffic I see in Live?

Yes. Once you open **Network load**, its clock keeps running when you close the panel. Tap a radio for a forecast at the displayed load time. It reconstructs the packet queues, signals already on air, timers, movement and past slider changes. Traffic continues to compete while your message travels. A pending edit moves the forecast to the first second it applies.

**Transmit** takes a new forecast if the clock has advanced. **Replay** keeps the original result. Pause before closing Network load to compare sends at a fixed moment. Map tests leave the live run unchanged. Longer histories can take longer to reconstruct.

Before the first live session, the map uses the configured background activity. Scenarios have their own setups. **Propagation only** and the reverse reach survey leave out unrelated traffic. Changing the radio setup, layout or scenario starts a new run. [See how congestion changes reach](LIVE-REACH.md)

### Does a queue drop mean someone missed a text?

A drop counts one queued or refused copy. It might be a relay, a retry or an update. Another copy could still arrive. If queues keep growing, compare how long senders wait and how many intended recipients get their messages. [What the queue records](CHANNEL-USE.md)

## Radios and camp

### Which modem should I use?

New simulations start on **Medium Turbo**. Compared with Medium Fast it halves airtime for the same frame here, with less tolerance for weak signals. Try both on the same layout and compare delivery to distant areas.

The published [EF Mesh settings](https://efmesh.com/docs/recommended-settings.html) specify **MediumFast**. On site, use the modem agreed on by the network. A radio using a different preset may miss the entire mesh.

### What changes when I switch firmware?

The whole simulated fleet restarts on the selected build with the same modem. EF27 allows three relay hops. Values above three test a hypothetical change. The modeled Meshtastic 2.8.4 Alpha build allows seven. Each build remembers its own GPS settings.

EF27’s sample squad starts with sharing off. The simulator assumes active groups provision a private key and enable precise sharing. Check that assumption before attributing an airtime difference to the firmware. [Compare the pinned builds](FIRMWARE.md#which-software-is-modeled)

### Why didn’t a camp beacon forward my message?

Camp beacons use **Client** with rebroadcast **ALL**. A beacon still needs to receive a usable copy with hops remaining. Hearing a readable duplicate can cancel a queued relay. Open **Camp beacons** in **Delivery** or **Reach by area** to see what happened.

[EF Mesh recommends Client](https://efmesh.com/docs/camp-nodes.html) unless organizers coordinate another role. [How Router Late differs](BEACONS.md#router-late-at-camp)

### Why can I hear a beacon that can’t hear me?

Height can clear obstructions in both directions. Transmit power, receiver sensitivity and nearby interference can differ at each end. In **Camp coverage**, check both directions. Select a gold beacon before dragging it to another campground location. [Compare mounting heights and placement](BEACONS.md#choosing-camp-sites-with-optimize-placement)

## The map and your settings

### How closely does the map match the festival?

The map combines a 2025 layout, measured elevation, estimated tree cover and a 2026 layer of buildings and vendor rows. Booth counts, trucks, crowds and where people carry radios are estimates. Use **Crowd & radios → Outside pack** to vary carrying positions and **Advanced settings** for other assumptions. Hiding artwork on the map only changes the display.

Use results to choose what to test on site. One simulated send cannot establish a delivery probability. [Map and signal model](SIMULATION.md#ground-trees-and-camps) · [2026 structures](STRUCTURES.md)

### What can I save?

The main map remembers your edits in this browser. **Crowd & radios → Saved presets** keeps named setups including radio settings, traffic choices and camp beacon positions. Reset keeps named presets. Shared examples open with their own settings.

**Download scenario and results** saves the current setup and available results as JSON for analysis. During a load test, use **Network load → Settings** for the same download. To load a setup again in the simulator, save a named preset. Clearing browser site data removes those presets.
