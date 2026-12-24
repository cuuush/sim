# How Forest Mesh simulates a festival

The browser and Node study share a [packet engine](web/network.mjs) simulating one LoRa channel with synthetic traffic. It runs locally without firmware, live radios or a broker. See [FIELD.md](FIELD.md) for propagation, results and field checks.

## Ground, trees and camps

The [2025 festival map](https://edmidentity.com/wp-content/uploads/2025/06/full-map-final.jpg) guided the hand alignment of roads, lakes, stage fronts and camp interiors to [National Map aerial imagery](https://www.usgs.gov/media/images/tnmcorps-naip-imagery-layer). The aerial’s northwest corner is 549,500 m east, 4,820,200 m north in NAD83 / UTM zone 16N (EPSG 26916). Each map unit extends 1.5 m east or south. The 2,520 m square simulation area starts 90 m inside the image. Five-foot zoom helps select individual radios. Venue boundaries remain approximate.

[Site preparation](scripts/build_site.py) transforms 16 tiles of [USGS 3DEP](https://www.usgs.gov/3d-elevation-program) Oceana County lidar (2016 project, acquired April 8, 2017) from Michigan South (EPSG 6499). It averages ground and water returns in 3 m cells, fills gaps from the nearest valid cell, smooths the surface and stores NAVD88 elevations in tenths of a metre. Ground elevations span 207.9–242.6 m.

The [canopy classifier](scripts/vegetation.py) combines elevated returns at least 4 m above ground with colour, near-infrared contrast and texture from September 2022 NAIP imagery. It allows crown edges to shift up to 4.5 m. The bundled 1.5 m grid estimates 31.1% cover and a median crown height of 13 m. Shadows, roofs, newer trees and clearing since the surveys introduce errors. The JPEG bands provide relative contrast only. The [canopy audit](TREES.md) checks source timestamps and reproduces the grid. Shading uses local crown cover and height. Gaps already reduce the sampled woodland distance, so the display density adds no second loss term.

To rebuild the bundled data from the repository root, run

```sh
python3 -m pip install numpy scipy pillow pyproj 'laspy[lazrs]'
python3 scripts/build_site.py ../ef-site-cache
node scripts/build_paths.mjs
```

The script downloads and caches the source tiles and overwrites derived map files. Keep the cache to reproduce the same imagery as the public mosaic changes.

To shorten first load, the [path cache](web/paths.mjs) stores handheld link losses and a median power map for each of five waypoints. The starting file contains minute zero for the 500-radio night layout. Additional files load on demand for the afternoon and Back 40 layouts, four all-stage walking snapshots, four Ranch exit snapshots or five snapshots of the 800-radio expansion. It checks the terrain, roof heights, canopy, density, handset coordinates and radio parameters before use. A mismatch or missing file triggers fresh calculation. The cached field also requires the matching transmitter ID and power. Changing only the beacons keeps the handheld paths. Packet events and all links involving camp radios are computed at run time.

An [Electric Forest aerial photo](https://aegwebprod.blob.core.windows.net/content/electric-forest/2025/photo-carousels/ga-amenities/1.jpg) shows cars lining lanes with shelters behind them. The [parking model](web/vehicles.mjs) applies [2027 GA dimensions](https://electricforest.com/passes/) of approximately 12 × 35 ft to the 2025 layout. It assumes 5.5 m aisles, cross lanes and larger RV spaces. It excludes walk-in areas and mixed Lucky Lake.

Each district fills from its entrance outward, leaving vacancies at the perimeter. At 85% occupancy, 8,284 of 9,746 modelled spaces are full, including all 140 RV spaces. Kilowatt and Camp Bass fill completely. Camp AC remains empty of vehicles. A 0.75 m grid records synthetic roof heights and footprints.

## People and movement

The [crowd generator](web/scene.mjs) samples 500 distinct radio carriers from 50,000 people. All contribute to smoothed density. Each link removes the 5 × 5 kernel contributions of its own radio carriers. A passerby still affects all other links. The interactive layout samples elliptical audience areas with a modest bias toward the stage front. The main stages favor clearings. At the forest stages people can stand under the tree canopy. A starting separation of 0.40 m between attendees approximates room for a torso. The retry cap keeps extreme user-defined concentrations finite, so some custom layouts can violate that spacing. Five additional camp radios sample [camp interiors](web/camping.mjs) uniformly by area, avoiding parked vehicles.

| Scenario | Stages | Camp | Paths and gates |
|---|---:|---:|---:|
| Afternoon | 42% across seven stages | 33% | 25% |
| Peak night | 90% across seven stages | 6% | 4% |

The [2025 schedule archive](https://plursky.com/past/electric-forest-2025/) lists simultaneous late sets at The Observatory and Honeycomb. We infer the following weights for the stage audience. They are assumptions, with no individual stage counts from the festival.

| Stage | Afternoon share | Night share | People at peak | Radios at peak |
|---|---:|---:|---:|---:|
| Ranch Arena | 25% | 32% | 14,400 | 144 |
| Sherwood Court | 20% | 26% | 11,700 | 117 |
| Tripolee | 19% | 24% | 10,800 | 108 |
| Carousel Club | 9% | 4% | 1,800 | 18 |
| The Observatory | 11% | 6% | 2,700 | 27 |
| Honeycomb | 10% | 6% | 2,700 | 27 |
| Grand Artique | 6% | 2% | 900 | 9 |

The default night assigns the remaining 50 handhelds to camp, paths and gates. Lone camper keeps the night crowd and puts 499 handhelds at one stage and one at Camp AC. The older three-headliner studies keep their previous generator and 43/30/27 weights for comparison.

The new [scenarios](web/journeys.mjs) choose people by location before computing signal. For example, Meet at the gate addresses four friends at Tripolee, Honeycomb, the Observatory and Kilowatt. If a small fleet has no one nearby, a radio is reassigned to an existing attendee. This keeps the population and radio counts fixed. The jacket cases reverse the two endpoints on identical terrain. Find the car selects campers by location, so individual seeds can have a clear line. Lane and Rows provide fixed controls.

Ranch lets out moves just the Ranch audience. One fifth of its other unpinned radio carriers request a broadcast over the first minute. This is an assumed meetup load in addition to the selected background traffic. The separately configured network-wide surge can still occur at 2:00. Other stage changes start the groups together. Walking antennas follow the current route segment and face the destination stage on arrival.

During stage change, groups follow approximate routes. The [Weidmann speed–density curve, equation 4](https://www.mdpi.com/2226-4310/7/12/182) slows departures based on initial density in 12 m squares. Speeds recover toward 1–1.5 m/s with an assumed 120 s time constant. Disabling slowdown creates a sharper surge. Manually placed radios stay put. Links use the nearest of five one-minute snapshots. The position scheduler [polls every 5 s as in EF27](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L573). A separate GPS clock samples the interpolated path every 120 seconds by default. People do not queue or steer around one another.

## Traffic and delivery

The [draft EF27 profile](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L8-L41) supplies MediumFast, three relay hops, a 900 s position interval and 300 s / 200 m smart updates. [Congestion scaling](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Default.h#L119-L158) uses initially audible peers capped at [120 entries on both nRF52840 cards](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/mesh-pb-constants.h#L98-L125) as a proxy for recent neighbours. It stretches periodic positions and 1,800 s telemetry.

[Event mode](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.h#L141-L149) imposes at least 300 s between smart updates. Each device starts with a randomized time since its previous send, so it may become eligible during a four-minute stage change. The [position model](web/position.mjs) converts the local UTM map grid to latitude and longitude in ten-millionths of a degree. It preserves the [19 high bits](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/PositionPrecision.cpp#L70-L82) of each signed coordinate for coarse forest-chat fixes. [Smart distance](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L774-L820) uses the [firmware approximation](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/gps/GeoCoord.cpp#L440-L475) with cell centers for those radios and full precision for squads. This approximates the last active precision. The model holds the last valid GPS fix between samples and omits jitter. A fresh fix can also trigger firmware processing outside the periodic traffic gate. The simulation does not execute the firmware.

In **Mixed**, each handheld belongs to a group. About 65% actively send private texts and precise fixes. Their coarse forest-chat copy requires a changed 66 × 91 m cell or 1,800 s keepalive, with 900 s minimum spacing. Other handhelds apply a 6 h 6 min stationary floor within a cell. The draft blocks GPS on the default public channel. Precise positions require actual squad provisioning. Routine messages use Poisson arrivals. [Assumed rates](web/traffic-mix.mjs) are 0.25 public texts and 0.15 DMs per person-hour, plus 0.4 group texts per active member-hour. The live browser starts with Mixed and phone retries. Legacy script defaults retain a controlled audience, fixed frame lengths and a single broadcast origin attempt.

Traffic uses a one-minute warm-up and four minutes of scoring. The default [scenario](web/scenarios.mjs) adds one request at 130 seconds, or 10 seconds during the Ranch exit. Replay begins three seconds before the request, with background packets from the same simulation. A new single-send scenario clears the stress-test burst and restores the 1× mixed routine workload. The Ranch exit still generates its own meetup traffic. Review can pause after the intended deliveries and any returning DM confirmation. Unfinished relays remain in the full packet trace. **Test eight send times** adds eight requests 30 seconds apart starting at 10 seconds. **Network load** excludes diagnostic packets. **25% rush** samples 125 distinct handhelds out of 500 and requests one broadcast from each at exactly 120 seconds. **Chat** offers those messages over the next minute in private groups. **All send** requests one per handheld simultaneously. With Mixed selected, surge senders use groups of five. [Growth trials](GROWTH.md) compare 500 and 800 radios. Queueing and channel access still determine actual transmit times.

The [passive receivers](web/monitors.mjs) sit at the seven stage centers, the entrance and a GA camping aisle. Each uses the handheld link model, average body orientation and a fixed independent shadowing draw per transmitter. Each receiver hears frames above its sensitivity threshold. The measured busy interval is the union of their on-air intervals, including collisions. No passive receiver occupies a radio slot or affects forwarding. The live graph uses complete one-second bins, counts a full 60-second warm-up at time zero and advances on an elapsed-time clock. Zooming and scrubbing cannot change the outcome.

Scheduled positions and telemetry require less than 25% local busy time, node information less than 40%. The scheduler ages six ten-second buckets before processing requests on a boundary. Whole milliseconds are credited at frame completion. The graph uses exact trailing 60-second intervals, so indicator changes can differ from device decisions. Held positions can retry. A new primary replaces an older unsent primary from that radio. A [fresh fix](LIVE-AUDIT.md) can trigger the movement check outside the periodic smart switch and congestion gate. **Hold GPS on busy channels** is a simulator sensitivity test.

### Encoded size and guide settings

The single-send examples use their actual [UTF-8 lengths and protobuf overhead](web/frames.mjs). In Mixed, routine texts draw from 24 synthetic examples. The text size slider adjusts the surge and generic test frames. A shared-channel success ACK with an eight-byte EF27 proof takes 39 bytes in this example. The assumed packet header takes 16 bytes. Encryption for PKI DMs adds 12 bytes. We assume previously exchanged public keys, no optional signatures or reply thread, and [model retries separately](RECEIVER.md#phone-client-retries).

**Network load → Settings** offers a 59-byte full fix, a 48-byte compact fix and a 42-byte example with optional position flags off. These are specific field and value combinations. An unavailable fix or a different varint size changes airtime. The [public community guide](https://efmesh.com/docs/recommended-settings.html) lists a one-hour mobile broadcast interval, 30 s and 100 m smart thresholds, GPS every 30 s and optional flags off. The simulation’s default scheduling follows the separate draft EF27 policy above. Selecting a different encoded size does not change the scheduling rules.

**Delivery → Test height & assumptions** uses the same placement, seeds and shadow realization across eight sends for each change. The worker recomputes paths incident on lifted radios. Other comparisons reuse the path integrals, then rerun the packet engine with updated losses. Removing roofs keeps people in place. Queueing, local traffic gates and relay selection respond to changes. Eight attempts share geometry and are correlated.

### Coverage, forwarding and acknowledgments

**Propagation only** removes automatic background traffic. Each isolated probe has its own queues and contention state, so a long flood cannot delay a later probe. Radios in the same flood can still interfere. With background enabled, repeated sends share the channel. A group of five includes the sender. Only members count toward group delivery, though eligible nonmembers can forward the single broadcast. A group reply runs a new test on the same layout. A DM records the separate return path of its acknowledgment.

The preview uses the next transmission for the selected sender, audience, background and snapshot. The chart scores the selected recipients only. A new send advances within the displayed snapshot. Replay returns to the last send. The delivery report records the first completed decode, its parent and time, plus any actual relay transmission. For a miss it inspects the strongest completed copy. The explanation distinguishes weak signals, overlap without capture, half-duplex conflict, queue loss and cutoff. These are simulated mechanisms. The timing model omits microsecond flight delays. The [display model](FIELD.md#how-the-radio-budget-works) explains the signal contours and the physical limits of this approximation.

The [hop slider](TRAFFIC-AUDIT.md) covers zero through seven. Zero disables forwarding for an experimental direct-only test. A phone requesting zero can instead select the configured hop default. The draft EF27 profile limits outgoing and forwarded packets to three regardless of modem. Four through seven represent a fleet with different firmware. The [comparison](web/planning.mjs) holds the crowd, existing pair shadows and message requests fixed within a layout. It recomputes channel access and forwarding after a modem, hop or placement change. Individual camp heights override the fleet setting until the global height changes. Each proposed site adds one client and traces both directions to all existing radios. The table sums packet airtime across transmitters per request, counting overlaps separately. Local busy time counts overlaps once. The [Back 40 trial](BACK40.md) provides a worked example.

Each device has a 16-slot [priority queue](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/MeshPacketQueue.cpp#L13-L89). The [priority model](web/forwarding.mjs) puts receipts above readable messages. Opaque relays use the outer header. Routine local updates have background priority. Routine forwarded packets have default priority. Relays may move ahead within a priority. Only a strictly higher priority can evict a queued packet. The simulator defers on a busy channel and redraws the head packet’s delay after the observed transmission. A clear channel still requires a 4.5-symbol scan. Both card drivers keep their oscillators running in standby. See [LR11x0Interface](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR11x0Interface.cpp#L230-L237) and [LR20x0Interface](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/LR20x0Interface.cpp#L194-L199). We assume warm radios and omit extra board and software latency. There is no enforced delay before queuing a reply. Allow 60 s at the end to score late arrivals. Occupancy and battery remain clipped to the original four minutes.

[Backoff](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L872-L945) favours weaker received signals for earlier relay. [Duplicate handling](web/forwarding.mjs) distinguishes readable and opaque packets. Radios cannot receive while transmitting. A concurrent signal requires a 6 dB capture advantage over each interferer. [DM routing](FESTIVAL.md#discovery-and-retries) uses limited route history, next-hop selection, retries and a separate return ACK. Broadcasts can request up to three origin attempts until the sender hears a relay. Delivery counts intended recipients, independent of which other radios demodulated or forwarded the frame. See the [live audit](LIVE-AUDIT.md) for limitations.

## Hardware and battery

[EF Mesh](https://efmesh.com/docs/recommended-hardware.html) recommends card radios. We assume an even mix, 20 dBm transmit power and −2 dBi net gain. Fans generally face performers with radios on their backs at 1.22 m. [Camp clients](https://efmesh.com/docs/camp-nodes.html) use [RAK’s US configuration ceiling](https://store.rakwireless.com/products/meshtastic-1w-lora-booster-kit-rak3401) of about 24.5 dBm, with assumed 3 m mounts above local ground and +2 dBi net gain. The 30 dBm case is hypothetical. See [camp hardware, power and outage trials](BEACONS.md). They relay opportunistically and offer NodeInfo every three hours. Simulated intervals omit [EF27’s hourly minimum](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Default.h#L34-L37) and [congestion floor](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/NodeInfoModule.cpp#L160-L174).

| Seeed device and US915 measurements | Capacity | Listening | Transmitting | GPS per fix |
|---|---:|---:|---:|---:|
| [T1000-E, magnetic cable](https://files.seeedstudio.com/wiki/SenseCAP/Meshtastic/T1000-E%20for%20Meshtastic%20Consumption%20Test%20and%20Battery%20Life%20Calculation.xlsx) | 700 mAh | 12.05 mA | 148.53 mA | 53.26 mA × 5 s |
| [MeshTracker X1, USB-C](https://files.seeedstudio.com/wiki/SenseCAP/MeshTrackerX1/X1_for_Meshtastic_Consumption_Test_and_Battery_Life_Calculation.xlsx) | 1,100 mAh | 8.55 mA | 123 mA | 15.796 mA × 15 s |

[Runtime](web/energy.mjs) divides 85% of capacity by each handheld’s time-weighted current plus GPS draw averaged over 120 s per fix. Zero disables GPS draw. P10 describes the shorter-lived end of the fleet. The handheld projection excludes camp power, assumes unchanged traffic and uses fixed currents even when transmit power changes. Check actual boards under load before planning charging.
