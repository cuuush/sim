# Forest Mesh

**[Open the live Electric Forest simulator →](https://cuuush.github.io/sim/)** · **[Web wiki](https://cuuush.github.io/sim/wiki/)** · [FAQ](FAQ.md) · [Read the mobile results](https://cuuush.github.io/sim/study.html) · [Contribute](#contributing)

**[Explore the venue](https://cuuush.github.io/sim/?map=venue)** · [Ranch Arena](https://cuuush.github.io/sim/?map=ranch) · [Tripolee](https://cuuush.github.io/sim/?map=tripolee) · [Sherwood Court](https://cuuush.github.io/sim/?map=sherwood) · [Sherwood Forest](https://cuuush.github.io/sim/?map=forest)

**What happens to a text while the crowd is walking?** The Friday scenarios follow two friends meeting before Ranch’s 4:30 pm set, a gate arrival and a late-night check-in. The festival clock advances during the send, relay waits and radio confirmation. Review shows the message’s actual size, who decoded it within 30 seconds, and the meetup friends’ walking arrivals. The dated scenarios start with the EF community’s radio settings and explicitly assumed participation. [Festival-day audit](FESTIVAL-DAY-AUDIT.md) · [Why the old gate message took 20 minutes](GATE-DELAY.md)

**[Why can encrypted texts keep relaying?](ENCRYPTED-QUEUE-AUDIT.md)** Follow a single group broadcast through 16-slot radio queues. Compare its useful deliveries, later relays and evictions with a send that every radio can read.

**Follow a radio crew** · [First two leave camp](https://cuuush.github.io/sim/?crowd=crew) · [Second two leave](https://cuuush.github.io/sim/?crowd=second) · [First pair at screening](https://cuuush.github.io/sim/?crowd=screening) · [Meet at Sherwood Court](https://cuuush.github.io/sim/?crowd=regroup) · [Another crew splits between shows](https://cuuush.github.io/sim/?crowd=shows). Each link starts eight seconds before the event at 1×.

**[Watch the festival crowd](https://cuuush.github.io/sim/?crowd=path)** · [Dancing at Ranch](https://cuuush.github.io/sim/?crowd=stage) · [Explore the forest](https://cuuush.github.io/sim/?crowd=forest) · [Friends step away](https://cuuush.github.io/sim/?crowd=friends) · [Watch them return](https://cuuush.github.io/sim/?crowd=rejoin). The Friday Ranch simulation now routes 31,082 people, including 9,766 campers. [See the walkway counts, queues and backpack shadowing](WALKWAY-FLOW.md).

**[Mobile performance and model checks](PERFORMANCE.md)** Compare end-to-end touch timings with the cost of planning trips, sampling the crowd and calculating radio paths.

**[How big is a squad?](SQUADS.md)** New sessions put every handheld in an active squad. See how the festival survey translates to radios and compare [108 sends at Sherwood](out/squad-broadcasts.csv).

**[500 radios at Sherwood Court](SHERWOOD-RF.md)** Compare receiver collisions, ground reflection, crowd loss and the two Seeed cards. The [earlier trials](SHERWOOD.md) compare 250 and 500 handhelds.

**[Visit the Giving Tree](https://cuuush.github.io/sim/?map=givingtree)** or [follow the elevation profile along the Water Road crossing](WATER-ROAD.md).

**[2026 realism audit](REALISM.md)** Read the new Sherwood delivery trials, terrain checks, firmware comparisons and test priorities. [Six site checks](SITE-AUDIT.md) explain what to measure in the field. The [fence study](STRUCTURES.md#what-happened-in-the-simulation) measures the impact of the venue perimeter and the turf-covered maze.

**[Why does channel utilization look high?](CHANNEL-USE.md)** Compare the chart with the firmware counter, test precise GPS participation and see how repeat receptions affect local readings. The [interactive camp study](https://cuuush.github.io/sim/wiki/camp-audit.html) compares delivery and airtime at 100–800 handhelds. [View the trial data](out/camp-summary.csv).

**[DM a friend](https://cuuush.github.io/sim/?scenario=stages)** · [Text a group](https://cuuush.github.io/sim/?scenario=gate) · [Broadcast to everyone](https://cuuush.github.io/sim/?scenario=day) · [Reach a lone camper](https://cuuush.github.io/sim/?scenario=lone) · [Timing tests](BROADCAST.md) · [Meshtastic 2.8 and RF audit](LIVE-AUDIT.md)

**[Which settings reduce congestion?](CONFIGURATION.md)** Keep the shared MediumFast preset, three hops and Client/ALL. Compare smaller squad GPS packets, selective forwarding, five modem presets and a 125-person check-in rush. The [two-hour tests](CONFIGURATION.md#what-the-shorter-tests-missed) show why delivery and queues matter alongside airtime.

**[Could an EF27 firmware change help?](EF27-TRIAL.md)** Compare GPS deferral and duplicate relay cancellation, including patch files, compile checks and a hidden-receiver failure. Use **Crowd & radios → Experimental patches** with EF27 to try both together. They are off by default.

**Compare firmware** · [EF Mesh EF27](https://cuuush.github.io/sim/?firmware=ef27) · [Meshtastic 2.8.4 Alpha](https://cuuush.github.io/sim/?firmware=stock) · [Source checks and paired results](FIRMWARE.md)

Change **Crowd & radios → Firmware** or use **Network load → Settings**. New simulations and resets use **Medium Turbo**. Switching firmware keeps your modem. Select **MediumFast** to match the published EF27 draft and the reference tests. Saved settings keep your choice. In the [main gate example](https://cuuush.github.io/sim/?scenario=gate), open **Review → Details → Try Meshtastic** to repeat the group send. Compare when the last friend received it with the time the final relay transmitted. The upstream build is a pinned prerelease. Both modes simulate source behavior and still need field validation.

Choose a message in **Scenarios**. **Timeline** cues the first transmission at 1× (real time). Scrub back to see the initial wait. It plays through every later send and queue removal. Tap **Last delivery**, **Last TX** or **Queue clear** to inspect different moments. **•••** steps through individual transmissions. **Steps** groups the recorded sends by hop. Review is available throughout and opens automatically at the end. The **?** in the top bar opens the web wiki in a new tab. The [FAQ](FAQ.md) explains why a group of five can involve hundreds of radios. Smaller **?** buttons explain the current controls and link to related articles.

| Scenario | What to look for |
|---|---|
| DM a friend | Did the message reach Tripolee? Did confirmation make it back? |
| Text my group | Which friends got the text, and how long did the last one wait? |
| Broadcast to everyone | How many radios received it? Where were the most misses? |
| Reach a lone camper | Does adding camp beacons make the difference? |

To see what the hop limit changes, run **Broadcast to everyone**, open **Review → Settings**, set the limit to one and tap **Play changes**. In Steps, compare the number of handhelds reached by the end of each hop. On the timeline, **So far** compares both runs at the same elapsed time since the request. **Full run** includes later copies. A peach ring marks a radio reached only in the earlier run. A mint ring marks one reached only with the new settings.

The new settings stay active. Tap the previous choice in Review to switch back. Each result describes one simulated message. For a wider check, open **More scenarios** and enable **Test eight send times**.

The starting scenario puts 500 handhelds (assumed 80% outside a pack, 20% inside, 0% in clothing pockets) among 50,000 people and ten camp clients at 3 m above local ground in Rothbury. The 2025 base layout uses measured terrain and an estimated tree canopy. The [2026 venue and camp layer](STRUCTURES.md) adds 310 main footprints plus entry screens and pre-set tents. [See how each of nine photos shaped the map](STRUCTURES.md#what-changed-from-each-photo). Zoom into Main Street for market stalls, food counters and the service trucks behind them. Zoom closer to see individual people, backpacks and walking poses. The [static images and zoom levels](PERFORMANCE.md#pinch-zoom-at-ranch-arena) keep the same simulated positions at every scale. The layer button controls visibility. **Advanced → 2026 buildings and vendors** changes the radio model.

### Receiver and timing studies

Earlier studies below used their stated builds and layouts. Fresh maps now use ten camp clients and independent random channel waits per radio. Saved configurations keep their camp count.

[Scenario timing](BROADCAST.md#current-model) · [One send with and without traffic](out/receivers/scenarios.csv) · [Matched public broadcasts at seven stages](out/paired-broadcast.csv) · [Interactive reference tests](out/interactive-reference.csv) · [Receiver and firmware assumptions](SIMULATION.md#reading-a-route)

In 35 paired afternoon broadcasts, a typical sender reached 497 of 499 other handhelds on a quiet channel and 339 with routine traffic. These are medians across five simulated layouts.

**[Why can one group text take over an hour to finish?](QUEUE-AUDIT.md)** In an earlier five-camp run, all four friends received their first copy by 63.39 s. The last transmission ended at 2,830.28 s. The last queued copy was evicted at 4,032.27 s. The [current ten-camp example](https://cuuush.github.io/sim/?scenario=gate&preset=MediumFast) uses independent radio timers and has a different timeline. The timeline shows the entire run. Choose 1× for simulated real time or Auto to compress playback. The audit includes firmware checks, 35 paired tests and the limits of these estimates. The long waits have yet to be verified on hardware.

**[Can we trust that 47-minute result?](QUEUE-PRESSURE.md)** See the [timeline](charts/gate-timeline.svg), [90 controlled runs](out/receivers/group-pressure.csv) and the replay of 251,625 queue offers through EF27's C++ code. Continuing background traffic prolonged relay waits well beyond delivery. The radio timing and private traffic assumptions still need measurements on the intended cards.

**[How much are people texting?](OCCUPANCY.md#short-check-ins-and-hop-limits)** In **Network load**, slide **texts/h** or type a total for the whole mesh. **Edit mix** adjusts public, group and direct texts. These percentages describe *new requests*. **Mix** graphs transmissions by type as they go on air. Larger frames, relays, retries and interference change the result.

Find these starting values in **Crowd & radios → Advanced**.

- **Baseline** scales with handhelds and group activity. At 500 radios it expects 400 texts per hour, about one per person every 75 minutes. Precise squad GPS participation is a separate control.
- **Check-ins** tries 150 short texts per hour with 15 public, 90 group and 45 DMs. Set the total back to 400 to test short private conversations at the original volume. Both traffic patterns are assumptions.
- **Short texts** uses brief examples such as “where u at”. Even at zero routine messages, [automatic traffic](OCCUPANCY.md#what-generates-the-load-at-500-handhelds), scheduled surges and your own tests can still use the channel.

The [camp role comparison](BEACONS.md#router-late-at-camp) tests Router Late on stock firmware. The interactive simulator follows EF Mesh's recommendation to use Client.

**[Airtime and duplicate cancellation](OCCUPANCY.md)** compares 400 simulated radios across five layouts. That study averaged 54.40% detectable airtime and 41.07% on the simulated radio meter. In a separate reporting experiment, busy radios often skipped scheduled telemetry. Remote readings alone can miss congestion. Open **Network load**, tap **Channel use** and expand **Sender radio** to see which message types consumed the meter and how many copies are still waiting.

To repeat these checks, run the following from the repository root with Node 24.

```sh
node scripts/scenario_timing.mjs > out/receivers/scenarios.csv
node scripts/group_queues.mjs 42 43 44 45 46 > out/receivers/group-queues.csv
node scripts/group_pressure.mjs 42 43 44 45 46 > out/receivers/group-pressure.csv
node scripts/gate_timeline.mjs > charts/gate-timeline.svg
node scripts/interactive_reference.mjs
node scripts/paired_broadcast.mjs 42 43 44 45 46 > out/paired-broadcast.csv
node scripts/load_sources.mjs --check-ins 42 43 44 45 46 > out/check-ins.csv
node scripts/observer_check.mjs 42 43 44 45 46 > out/observer-400.csv
node scripts/reporting_bias.mjs --current > out/reporting-current.csv
# Comparison runs with the previous receiver and layout defaults
node scripts/receiver_study.mjs > out/receivers/mixed.csv
node scripts/festival_routes.mjs --live > out/receivers/routes.csv
node scripts/festival_study.mjs --part 42 out/receivers
```

### Save a setup

The [simulator](https://cuuush.github.io/sim/) remembers edited settings, including **Advanced**, crowd and traffic controls, and camp beacon locations and heights. Under **Crowd & radios → Saved presets**, just below **Modem preset**, enter a name and tap **Save**. You can load, replace or delete a saved setup. Reset clears the current setup and keeps named presets.

Settings stay in local storage in this browser on this device. Clearing site data removes them. A reload creates a fresh run, so a replay, chat, temporary route or manually dragged handheld won’t resume. Shared scenario and radio links start from the documented defaults and leave your automatic save alone. You can explicitly save a preset from a shared example.

The following multi-layout studies use earlier receiver assumptions. Their historical results are preserved for comparison. [Matched card mixes](out/receivers/mixed.csv) and [repeated DM routes](out/receivers/routes.csv) use the command-line defaults with earlier receive timing and no vendor layer.

**[Whole-festival findings and validation plan](FESTIVAL.md)** · [118 load experiments](out/festival-traffic.csv) · [Summaries](out/festival-summary.csv) · [Delivery by starting area](out/festival-areas.csv)

- [Repeated direct messages and path discovery](out/festival-routes.csv) · [When a delivery report is possible](FESTIVAL.md#what-a-sender-can-know)
- [Direct path estimates](out/festival-paths.csv) · [Camp coverage by stage](out/festival-uplinks.csv) · [Heights and locations](out/festival-deployment.csv)
- [20 additional layouts](out/festival-holdout.csv) · [Effect of one more camp beacon under load](out/festival-delivery.csv)
- [Mobile performance checks](PERFORMANCE.md) · [Field measurement sheet](out/radio-field-log.csv)
- [Receiver timing and phone app retries](RECEIVER.md) · [Timing and capture experiments](out/festival-receiver.csv) · [Phone client trials](out/festival-phone.csv)

**Network load** starts with a mix of public messages, private groups and one-to-one DMs. Use **Airtime** to watch a stage, the entrance or GA camping. **Queue map** shows where radios are falling behind. [Compare 32 matched runs](out/mixed-study.csv). The web app enables phone-requested broadcast retries by default. Earlier controlled studies used fixed message sizes and one broadcast attempt. To reproduce those settings choose the same audience and turn off **Settings → Phone app retries**. In **Results**, open **How much does radio timing matter?** to rerun the same requests with an alternate receive timer.

### Earlier studies

The following reports describe earlier models. Use the [current audit](CHANNEL-USE.md) for the live defaults. The [archived radio audit revision](https://github.com/cuuush/sim/tree/cfa54c6) preserves its experimental scripts and simulator.

- [Radio realism audit and field test plan](RADIO-AUDIT.md) · [Reproduce the experiments](scripts/RADIO-AUDIT.md)
- [Back 40 to GA camping](BACK40.md) · [Modem, hop and beacon trials](out/back40.csv)
- [Live traffic audit](TRAFFIC-AUDIT.md) · [Tree coverage and density audit](TREES.md)
- [How 500 and 800 radios compare](GROWTH.md) · [Traffic and mast data](out/growth.csv)
- [Camp hardware, battery and Higher Love outage tests](BEACONS.md) · [80 matched runs](out/beacons.csv)
- [What happens when 125 people text together](TRAFFIC.md) · [Seven-stage runs](out/venues.csv)
- [Results and radio model](FIELD.md) · [Methods, data and hardware](SIMULATION.md) · [Code review of efmesh/sim](REVIEW.md)
- [Preset sweep](out/festival.csv) · [Traffic sweep](out/load.csv) · [Camp obstruction study](out/camp.csv)

<a href="https://cuuush.github.io/sim/?scenario=gate&preset=MediumFast"><img src="charts/relay-mobile.png" width="31%" alt="All first-hop transmitters for a single group text"></a>
<a href="https://cuuush.github.io/sim/?scenario=gate&preset=MediumFast"><img src="charts/review-mobile.png" width="31%" alt="Group delivery times and expandable queue delay for four friends"></a>
<a href="https://cuuush.github.io/sim/"><img src="charts/queues-mobile.png" width="31%" alt="Network load and local queue depth"></a>

## Run locally

Serve the static files from the repository root.

```sh
python3 -m http.server 3000 --directory web
```

Open [localhost on port 3000](http://localhost:3000/) in a current browser, or use the computer’s LAN address on a phone on the same network. A static host can serve the contents of `web/` directly. No npm install, firmware, broker, radio, or external map token is needed. Simulation runs in a Web Worker on your device. The optional aerial layer loads on demand.

## Contributing

Fork [cuuush/sim](https://github.com/cuuush/sim), create a branch from `main`, and [run the simulator locally](#run-locally). Open your pull request against **`cuuush/sim:main`**. GitHub may preselect the upstream repository.

- Edit [web/](web/) for the browser app. Start with [scene.mjs](web/scene.mjs) for crowds, [rf.mjs](web/rf.mjs) for signal loss, or [network.mjs](web/network.mjs) for packet timing and routing.
- Add regression tests in [simtests/](simtests/) and run `npm test` with Node 24. For changes to the radio model, include the scenario, seed, settings and before-and-after results.
- For interface changes, include a phone-sized screenshot. Maintainers build and publish the site from merged source.

## Updating the web wiki

Edit the report Markdown in this repo. [The build script](scripts/build_wiki.mjs) lists reports by section and creates a static wiki under `out/raw/pages/wiki/`. Add new guides to its catalog. The [FAQ](FAQ.md) uses level-two headings for topics and level-three headings for searchable questions. The [simulator help links](web/wiki.mjs) point to specific sections. `npm run build` includes the charts, search index and both [camp study](CAMP-AUDIT.md) tables. The wiki runs without third-party services. The plain `web/` source directory does not contain generated reports.

For a reports-only release ahead of the simulator, fetch `origin/main`, then use `WIKI_SNAPSHOT=1 npm run build` with a clean output directory. This includes plain-text copies of linked code and reports that differ from `origin/main`. Check the generated files and publish just `wiki/` on `gh-pages`. A regular release links back to main.

With the built site running on port 3002, use `python3 scripts/check_wiki.py --url http://localhost:3002/wiki/` to exercise search, comparisons, linked assets and narrow screens. Omit `--url` to check links only.

## Publishing updates to GitHub Pages

GitHub Pages serves the root of the [`gh-pages` branch](https://github.com/cuuush/sim/tree/gh-pages). Build the release from `main` with Node 24 and npm. This combines the browser modules into two independent files at the existing `app.mjs` and `engine.mjs` URLs and puts the styles in the page. A stale individual module can no longer break a new release.

```sh
npm ci
npm run build
python3 -m http.server 3002 --directory out/raw/pages
```

In another terminal, run `python3 scripts/check_startup.py` and `FOREST_MESH_URL=http://localhost:3002/ python3 scripts/check_ui.py` with Playwright and Chromium installed. Publish the contents of **`out/raw/pages/`**, including `.nojekyll`, at the root of `gh-pages`. Each push to that branch triggers a [Pages deployment](https://github.com/cuuush/sim/actions).

**Try again** reloads the same link and keeps saved presets. The map needs the terrain and canopy grids. If the optional radio path cache fails, the worker computes those paths from the grids. Older browsers without native gzip support use the local [Pako inflater](web/vendor/pako-inflate.mjs). The browser loads the geometry matching the selected structure setting. To regenerate the additional 2026 caches after a geometry change, run `EF_STRUCTURES=1 node scripts/build_paths.mjs`, `EF_STRUCTURES=1 node scripts/build_extensions.mjs` and `node scripts/build_set_paths.mjs`. For the original geometry run just the first two without that variable.

## Find coverage gaps

1. **Tap a sender** on the Signal layer. The [map](charts/reach-mobile.png) previews the next send. The thin blue edge estimates where a backpack radio falls below direct sensitivity. Green shading means stronger signal. A radio outside the edge can still hear a forwarded copy. Tap empty ground to hide the signal. The map checks real radio positions first. While the 44,100-point signal map is computing, the outline follows the visible samples outward from the sender. During a broadcast each relay leaves its own edge as the wave reaches the last usable samples in each direction. The animation tracks calculation progress. A cached map can appear immediately. Changing beacon count recalculates the selected sender and audience. Removing the sender itself selects a replacement. Tap the reach count to compare a public or group broadcast with the same request on a quiet channel.
2. **Tap the pie chart** for reach by area. Misses come first. Each missed radio counts once by its strongest completed copy. Open **Packet trace** or **Delivery → Signal evidence** to see failed attempts and competing packets. [Follow a missed broadcast at Ranch](RANCH.md). A red × marks one or more missed radios. Zoom in to separate them. For Direct, **Link details → Packet trace** shows each hop’s simulated arrival time and signal strength, then any returning ACK. For Everyone or Group, tap **Link details** and pick a radio on the map. The [route can appear before the shading](SIMULATION.md#reading-a-route) because the packet engine checks the actual radio locations first.
3. **Test modem & hop settings** from the area report. Compare deliveries and total transmission time for the current request or eight-send series, then tap a row to apply the settings. Compare MediumTurbo and MediumFast with three hops before changing the hop limit. Zero is a direct-only simulation. EF27 uses the configured limit for a phone request with an ACK and zero hops. The [draft EF27 firmware](TRAFFIC-AUDIT.md) caps forwarding at three for every modem. Values 4–7 simulate a coordinated firmware change in EF27. Stock 2.8.4 supports them directly.
4. **Tap the audience button** next to the arrows. Choose **Everyone** for a public broadcast. **Group** lets you shuffle the members or tap one to replace them on the map. A group of five includes the sender. Choose **Direct** and tap a receiving radio to set up a DM in one step. **Transmit** sends it. New manual sends include background traffic by default. Enable **Propagation only** for a quiet channel.
5. **Transmit** starts playback immediately. Tap a radio to inspect its route, or open **Delivery** or the missed count. Choose **Show on map** to locate a receiver. A direct message can arrive even if the acknowledgment fails. Replay repeats the last send. A new transmission advances to another trial in the current snapshot when available.
6. **Scenarios → Steps** groups transmissions by relay depth. **Direct** includes the sender’s attempts. **Hop 1** shows the first relays. Tap a hop to see all its transmitters together or drag its slider to inspect the wave. Each radio lights up on its first decode, including beacons and radios that can forward an encrypted message without reading it. Some relays reach no new radios. The **ACK** step follows any replies and receipts.
7. **Timeline** follows simulated transmission order. Select 1× to follow simulated time. Tap a hop to isolate its links. Open **•••** for individual transmissions on the same timeline. Pause, scrub or step into a transmission to inspect its sampled area. A white ring identifies the selected transmitter. A highlighted signal area cannot predict whether a receiver was free to decode that packet. **Review** scores the complete run wherever you pause. Wave colors match the Direct and Hop keys. Acknowledgments start their own hop count.

### Who can reach this radio?

Select a radio on the map. With **Everyone** or **Group** selected, tap the two arrows between the sender and audience. The selected radio becomes the receiver. Each other handheld in the audience tries one separate DM. For a handheld in the default fleet, that gives 499 tests from Everyone or four from a group of five.

Green marks direct arrivals, blue marks arrivals through relays and red marks misses. Untested radios stay gray. Open **By area** or **Group** to compare deliveries and returned ACKs. Tap a sender to see its route. **Open DM** sets up a fresh test of that pair. Tap the arrows again in the incoming view to return to the original broadcast.

Incoming reach tests freeze the crowd and silence unrelated traffic. To test a specific pair under load, open that pair and use **With traffic**. With a single receiver already selected, the arrows reverse the pair.

### Try automatic routing

Choose **Direct** and tap a receiver. DMs request an acknowledgment (ACK) by default. Reopen the audience button to change routing. **Auto** uses route evidence learned earlier in the simulation. **Fresh** forgets it between sends. **Trace** first tries a traceroute. The radios are assumed to have exchanged keys. Try [eight sends](https://cuuush.github.io/sim/?scenario=stages&series=8&preset=MediumFast). Delivery shows the chosen next hop, relay echo and returning ACK. An ACK confirms the recipient’s radio replied. Only a human response confirms someone saw it.

Everyone and Group use broadcasts. Choosing Group starts with the handheld’s assigned squad. You can edit or shuffle the recipients. **Track one radio** scores a public broadcast at one chosen receiver. A private group sends one encrypted broadcast that other radios can relay. This assumes a group secret has replaced the public EF27 squad placeholder. The optional retry setting tries again after silence, up to three attempts. An eligible echo received during the retry window can stop further attempts. The simulator can show which members decoded a packet, information a real group sender does not have.

## Check a camp beacon

Expand **Camp beacons** in **Reach by area** or **Delivery**. Each row shows whether that beacon forwarded the message and what happened if it didn't. Tap a row for its route. A first-delivery route can omit a beacon that also transmitted.

Compare the same public broadcast from [Terawatt to Sherwood Court](https://cuuush.github.io/sim/?source=451&inspect=149&quiet=1&preset=MediumFast) and [in reverse](https://cuuush.github.io/sim/?source=149&inspect=451&quiet=1&preset=MediumFast). These links select one sender and highlight a receiver in the quiet Peak night test. They preserve the full broadcast audience. [Why the two directions differ](BEACONS.md#why-a-beacon-can-stay-silent).

Tap a handheld or gold camp beacon **before** dragging it. A first drag pans the map. For a beacon you can also select **Move beacon** and tap inside a gold campground outline. Pinch to zoom or use the 5 ft shortcut. A point on a vehicle can shift to a nearby clear spot in the same camp.

- **Coverage** or **Crowd & radios → Camp coverage** checks both directions, battery needs and performance with the chosen radio offline. Adjust that beacon’s height independently. The 24.5 dBm default is the US kit’s stated ceiling. Confirm the antenna and hardware before deployment.
- **Test a location** compares no change with an additional camp radio at 2.4, 3 or 5 m above local ground. From **Link details**, focus the same test on one receiver. Tap a height to add the beacon. The [Back 40 study](BACK40.md) shows why to check acknowledgments as well as delivery.
- **Optimize placement** searches up to 52 camp sites at the current crowd snapshot. It keeps the same radios and heights. Check the proposed moves against two-way range, backup coverage, matched message deliveries and total airtime per send. A gain in direct coverage can make little difference to end-to-end delivery. **Apply placement** moves the beacons. **Undo placement** restores the previous layout until the next geometry change or refresh. Save a named preset to keep the original longer. See [placement assumptions](BEACONS.md).

## Test a stage change

A fresh map starts in **Afternoon**. Saved settings still restore your last crowd. Choose **Peak night** for the concentrated stage crowds used by the published stress tests.

**Network load** continues when you return to the map. Reopen it to see the same rolling graph and cumulative drops. Pause to hold the clock still. Tap a percentage to follow the listener and expand its relay share, waiting packets per radio, full queues and drops. On desktop the left panel keeps radio settings visible. Adjusting these settings starts a new run. Zoom in for more labels or use the area menu to select any of the 14 listeners. **Channel use** estimates how much packet time one radio would log there. The solid line uses the firmware buckets. The dashed line covers exactly 60 seconds. The blue bars count new text requests per second across the festival. Each has its own scale.

Try a burst without resetting the simulation.

1. Set **Edit mix → Group** to 100%. Slide **texts/h** to the right for a few seconds, then tap **Stop**. Dotted marks show when edits took effect. Queued copies, retries, automatic reports and separately scheduled surges can continue.
2. Open **Mix → Mesh sends** for a minute of stacked bars. Each bar counts one second of transmissions by type, including retries and relays. The key totals the latest five seconds. Switch to **Local airtime** to see how each type contributed to the selected meter. Tap **Channel use** for seconds relayed by radios without the key.
3. Compare **Queues** and **Drops** near a stage and camp. An individual dropped copy can coexist with successful delivery. The [channel meter guide](CHANNEL-USE.md#read-the-chart) explains why the graph falls in steps.
4. **Walk** starts the selected movement. **Hold walk** freezes positions while the radio clock runs. In festival circulation, campers can walk, queue and return. Manually placed radios hold their positions. Finite set changes wind down as people arrive. Playback starts at 1×. Leaving Live or restarting a run clears fast-forward.
5. Tap **Channel use → GPS activity** to compare movement, fix samples, new position requests, rejections and packets actually sent. The [set-change audit](DYNAMICS.md) follows one queue from request to transmission.

The pace beside **texts/h** estimates how often someone starts a new text. Compare it with the last five seconds of requests and relays. [Why so many relays?](RELAY-MIX.md) · [Why traffic continues after Stop](BURST-RECOVERY.md)

Rate and mix changes apply to future requests and carry over to the map and later visits in this browser. Live walk progress, queues and clocks belong to this run. Shared example links leave local preferences alone. Changing the radio, fleet or starting conditions under **Traffic settings** starts a fresh simulation.

Tapping a sender forecasts a broadcast, group message or DM from the current load time. The forecast reconstructs the history of this run and simulates competing traffic through the exchange. **Transmit** refreshes the forecast if time advanced. **Replay** preserves it. Neither changes the live queues. [How congestion changes reach](LIVE-REACH.md)

Before opening Network load, ordinary map sends use the configured traffic and request a packet at 2:10. Single-send scenarios start their own runs. The scripted Ranch exit instead starts its rush at 0:00 and requests the DM at 0:10. Scenarios set their own crowd layouts. The walk scenarios also force motion. Queues, clocks and observed airtime belong to one run. **Propagation only** and the reverse reach survey deliberately omit unrelated traffic.

Under **Traffic settings → Movement**, choose **During sets** for gradual departures or **One set ends** to select a stage. The defaults send 5% of each audience walking over ten minutes, or 40% of the ending audience over five minutes. These are [adjustable assumptions](MOVEMENT.md). **Start walking on play** also applies the plan to map tests for the current session. On refresh the plan stays saved and the crowd starts stationary. **All sets end** applies the five-minute share to every stage. Choose 100% for a mass departure or **Gradual** for the [staggered test](REVIEW.md#what-we-brought-into-the-web-simulator). Set **2:00 surge** and **Surge spread** separately if people should also text more.

Wave colors show public texts, group texts, DMs, positions, ACKs and other traffic. A double arrow marks a relay in the original message color. Tap **Channel use** to see how many copies radios canceled and how many they transmitted after hearing a duplicate. Expand **Sender radio** for its own meter, successful and failed frames, repeats, relays, queue and drops.

**Crowd & radios** includes modem, hop limit, handheld TX and a handheld count slider with quick picks and exact entry. Tap **Outside pack** to set the carrying mix. Use **Advanced settings** for assumptions including parking and GPS participation. Open the network and battery report for fleet statistics. Use **Saved presets → Download scenario and results** to export the current setup and available results as JSON.

All results are simulated. The map uses physical path estimates and packet events. The animated sweep stretches propagation across packet airtime for visibility. Individual reflections and actual delivery remain uncertain without field measurements.

## Reproduce the comparisons

Use Node 24 and Python 3.10 or newer from the repository root. The radio studies use the packaged terrain, tree cover and path grids. The browser checks need Python Playwright and Chromium. The complete traffic study can take several minutes. The individual runs check that paired settings use the same offered messages. These commands regenerate results with the checked-out model. Use [the previous source](https://github.com/cuuush/sim/tree/281fd99) for the older receiver assumptions.

```sh
npm test
node scripts/broadcast_times.mjs > out/broadcast-times.csv
node scripts/broadcast_times.mjs --controlled > out/broadcast-controlled.csv
node scripts/mixed_study.mjs > out/mixed-study.csv
node scripts/live_rf_check.mjs > out/live-rf-check.csv
node scripts/festival_paths.mjs > out/festival-paths.csv
node scripts/festival_uplinks.mjs > out/festival-uplinks.csv
node scripts/festival_deployment.mjs > out/festival-deployment.csv
node scripts/festival_deployment.mjs --holdout > out/festival-holdout.csv
node scripts/festival_study.mjs
node scripts/festival_delivery.mjs
node scripts/festival_routes.mjs > out/festival-routes.csv
node --single-threaded scripts/festival_receiver.mjs > out/festival-receiver.csv
node --single-threaded scripts/festival_receiver.mjs --phone > out/festival-phone.csv
python3 scripts/festival_summary.py
python3 scripts/festival_page.py
```

The final two commands check the paired totals and rebuild the standalone results page. For one traffic seed, e.g. 42, use `node scripts/festival_study.mjs --part 42` for temporary output in `out/raw/festival/`.

The original preset and rate sweeps used [this earlier scheduler and layout](https://github.com/cuuush/sim/tree/716d3e1). Use that revision with `scripts/study.mjs` and `scripts/load_study.mjs` to reproduce the archived values in FIELD.md.

After changing geometry or radio paths, run `EF_STRUCTURES=1 node scripts/build_paths.mjs` followed by `EF_STRUCTURES=1 node scripts/build_extensions.mjs` and `node scripts/build_set_paths.mjs` for the current path caches. They store physical losses and received power. Every packet run uses the current settings. With the local server running, [the browser test](scripts/check_ui.py) uses Python Playwright and Chromium to exercise touch input and desktop controls. See [the performance checks](PERFORMANCE.md) for profiling, result equivalence and the offline [WebAssembly experiment](scripts/wasm/README.md).

For focused phone checks, run `python3 scripts/check_audience.py` for receiver selection and `python3 scripts/check_incoming.py` for incoming DMs and direction changes. [Saved presets](scripts/check_settings.py) and [beacon placement](scripts/check_placement.py) have separate checks on the same server.

## Original Python simulator

The following section describes the original grid model, which remains available for historical comparisons. The JavaScript site simulation is separate. See [the review](REVIEW.md) for fixes and remaining limits.

For local Python runs without the ingest pipeline, install `meshtastic==2.7.11` and `pytest` in a virtual environment and run `python3 -m pytest -q simtests`. For pipeline runs, point `INGEST_DIR` to a checkout of [efmesh/ingest](https://github.com/efmesh/ingest/tree/3995fa0eac86b6f5790997865507354628756476) with its test fixtures. Set `PYTHON` to the environment’s Python interpreter when using `sim.sh`. The default late start now replays crowd history. Use `--cold-start` for the historical reset.

The original EF Mesh 2027 study appears in [REPORT.md](REPORT.md).
It is the evidence behind the firmware position settings and the broker's per-IP limits. GPL-3.0-or-later, Copyright (C) 2026 EF Mesh contributors (`LICENSE`;
it runs the GPL efmesh-ingest code in-process). Overview of all EF Mesh repos: `docs/HANDOVER.md` in efmesh-deploy.

In the Python study, the stage polygons, camps and gateway sites are synthetic (invented near
Rothbury, MI) and every packet is generated. Nothing here touches a network, a broker or a radio:
the ingest is the real `efmesh_ingest` code from `~/code/efmesh-ingest`, called in-process.

- `efsim/geo.py`       FAKE layout: 6 stage areas, 2 wander areas, 30 camps, 30 trusted gateways
- `efsim/schedule.py`  FAKE 4-day set times with nightly headliners
- `efsim/crowd.py`     1,200 node carriers: camp/stage/wander choices, walking, batteries, dropouts
- `efsim/firmware.py`  per-node firmware behaviour (PLAN F1/F6/F10/F13/F15 + firmware master 7e9e4b7
                       congestion scaling, channel-util gates, 2.8 stationary floor)
- `efsim/radio.py`     LoRa airtime formula (MediumFast) + managed-flood hop model
- `efsim/sim.py`       main loop: crowd -> packets -> airtime + envelopes -> real Ingestor -> public JSON
- `efsim/analysis.py`  accuracy, lag, suppression and airtime metrics
- `efsim/abuse.py`     spoofing public gateway + floods, alerts through the real `MqttIngest._count`
- `efsim/cgnat.py`     per-IP nftables limits (broker deploy/nftables-efmesh.nft) vs gateways sharing one IP
- `simtests/`          model unit tests;  `bugs/` failing test cases for efmesh-ingest issues (expected to FAIL)

Run (uses the efmesh-ingest venv; waits for 1-min load < 12, runs under `nice -n 10`):

    ./sim.sh -m pytest -q simtests        # model tests, including optional pipeline check
    ./sim.sh -m pytest -q bugs            # 4 ingest bug cases, all FAIL on efmesh-ingest a0ebf34
    ./runs.sh                             # every scenario in REPORT.md (~1 h on an idle Mac), out/*.json
    ./sim.sh run_cgnat.py                 # CGNAT / Starlink study, out/cgnat.json
    /usr/bin/python3 plots.py             # charts/*.png + out/summary.json (matplotlib, system Python)

Single run: `./sim.sh run_sim.py --fw efcell --bits 18 --name x [--no-pipeline] [--variants]`
EF27 as decided 12-22 (REPORT section 8): `--bits 19 --sec-own --sec-keepalive 1800 --smart-min-s 300
--smart-min-m 200`; `--small-stages --xstage` adds two FAKE small stages and records where counted nodes stood.
(`--help` lists the sensitivity knobs: hop limit, smart interval, range, gates, event mode).
Seeds are fixed, so a rerun gives the same numbers. Docker is not used.

The production build prepares five starting layouts for the default map, the gate and the three Friday examples. It also prepares three separate 30-second crowd openings for the path, the group split and the reunion. The simulator can replay 12 verified single sends. The default map and gate each cover EF27 and stock firmware on Medium Turbo and Medium Fast. The Friday examples include both phone choices at Ranch. Continuous Network load always advances the packet queue. The raw `web/` directory computes trials locally.

To refresh the recorded sends after a model change, run these commands from the repository root.

```sh
node scripts/build_standard_replays.mjs
node scripts/build_friday_replays.mjs
node scripts/audit_friday_results.mjs --check
npm run build
```

The build regenerates layouts and filters stale recordings automatically. Use `python3 scripts/check_crowd.py` after building to verify the crowd viewer, `--slowdown 4` for a slower CPU or `--broken` to test a damaged opening. A missing recording leaves that case on the regular worker. With the built simulator on port 3000, run `python3 scripts/check_precomputed.py` to test all default links, edit and restore the hop limit and inject corrupted assets. Run `python3 scripts/profile_startup.py` from the repository root to time a fresh touch session against the built files. [Mobile timings and limitations](PERFORMANCE.md)
