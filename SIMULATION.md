# How Forest Mesh simulates a festival

The browser and Node study share a [packet engine](web/network.mjs) simulating one LoRa channel with synthetic traffic. It runs locally without firmware, live radios or a broker. See [FIELD.md](FIELD.md) for propagation, results and field checks.

## Ground, trees and camps

The [2025 festival map](https://edmidentity.com/wp-content/uploads/2025/06/full-map-final.jpg) guided the hand alignment of roads, lakes, stage fronts and camp interiors to [National Map aerial imagery](https://www.usgs.gov/media/images/tnmcorps-naip-imagery-layer). The aerial’s northwest corner is 549,500 m east, 4,820,200 m north in NAD83 / UTM zone 16N (EPSG 26916). Each map unit extends 1.5 m east or south. The 2,520 m square simulation area starts 90 m inside the image. Five-foot zoom helps select individual radios. Venue boundaries remain approximate.

[Site preparation](scripts/build_site.py) transforms 16 tiles of [USGS 3DEP](https://www.usgs.gov/3d-elevation-program) Oceana County 2016 lidar from Michigan South (EPSG 6499). It averages ground and water returns in 3 m cells, fills gaps from the nearest valid cell, smooths the surface and stores NAVD88 elevations in tenths of a metre. Ground elevations span 207.9–242.6 m.

The [canopy classifier](scripts/vegetation.py) combines elevated returns at least 4 m above ground with colour, near-infrared contrast and texture from September 2022 NAIP imagery. It allows crown edges to shift up to 4.5 m. The bundled 1.5 m grid estimates 31.1% cover and a median crown height of 13 m. Shadows, roofs, newer trees and clearing since the surveys introduce errors. The JPEG bands provide relative contrast only.

To rebuild the bundled data from the repository root, run

```sh
python3 -m pip install numpy scipy pillow pyproj 'laspy[lazrs]'
python3 scripts/build_site.py ../ef-site-cache
node scripts/build_paths.mjs
```

The script downloads and caches the source tiles and overwrites derived map files. Keep the cache to reproduce the same imagery as the public mosaic changes.

To shorten first load, the [path cache](web/paths.mjs) stores the handheld link losses and one median power map for the initial layout. It checks the terrain, roof heights, canopy, density, handset coordinates and radio parameters before use. A mismatch or missing file triggers fresh calculation. Changing only the beacons keeps the handheld paths. Packet events and all links involving camp radios are computed at run time.

An [Electric Forest aerial photo](https://aegwebprod.blob.core.windows.net/content/electric-forest/2025/photo-carousels/ga-amenities/1.jpg) shows cars lining lanes with shelters behind them. The [parking model](web/vehicles.mjs) applies [2027 GA dimensions](https://electricforest.com/passes/) of approximately 12 × 35 ft to the 2025 layout. It assumes 5.5 m aisles, cross lanes and larger RV spaces. It excludes walk-in areas and mixed Lucky Lake.

Each district fills from its entrance outward, leaving vacancies at the perimeter. At 85% occupancy, 8,284 of 9,746 modelled spaces are full, including all 140 RV spaces. Kilowatt and Camp Bass fill completely. Camp AC remains empty of vehicles. A 0.75 m grid records synthetic roof heights and footprints.

## People and movement

The [crowd generator](web/scene.mjs) samples 500 distinct radio carriers from 50,000 people. All contribute to smoothed density. Audience areas are ellipses favouring the centre and, at the main stages, clearings. Five additional camp radios sample [camp interiors](web/camping.mjs) uniformly by area, avoiding parked vehicles.

| Scenario | Stages | Camp | Paths and gates |
|---|---:|---:|---:|
| Afternoon | 42% across seven stages | 33% | 25% |
| Peak night | 90% split 43/30/27 among Ranch, Sherwood and Tripolee | 6% | 4% |

These are assumed distributions. Lone camper keeps the night crowd and puts 499 handhelds at one stage and one at Camp AC.

During stage change, groups depart together along approximate routes. The [Weidmann speed–density curve, equation 4](https://www.mdpi.com/2226-4310/7/12/182) slows departures based on initial density in 12 m squares. Speeds recover toward 1–1.5 m/s with an assumed 120 s time constant. Disabling slowdown creates a sharper surge. Manually placed radios stay put. Links use the nearest of five one-minute snapshots. Position checks interpolate movement [every 5 s as in EF27](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/PositionModule.cpp#L573). People do not queue or steer around one another.

## Traffic and delivery

The [draft EF27 profile](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/userPrefs.ef27.jsonc#L8-L41) supplies MediumFast, three relay hops, a 900 s position interval and 300 s / 200 m smart updates. [Congestion scaling](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Default.h#L119-L158) uses initially audible peers capped at 120 or 200 as a proxy for recent neighbours. It stretches periodic positions and 1,800 s telemetry.

An assumed 65% have squads. Their coarse forest-chat copy requires a changed 66 × 91 m cell or 1,800 s keepalive, with 900 s minimum spacing. Other handhelds apply a 6 h 6 min stationary floor within a cell. Background messages follow a Poisson process averaging 0.8 per squad member-hour and 0.4 otherwise, including 0.15 direct messages per hour.

After a one-minute warm-up, eight test packets enter the four-minute scoring window, 30 s apart. Local busy time counts overlapping detectable transmissions once. Positions and telemetry require less than 25% busy time over roughly a minute, node information less than 40%. Held positions can retry. The scheduler uses six 10 s buckets with whole milliseconds credited at completion. The Load test graph shows exact trailing 60 s union time at one-second intervals. This difference can shift threshold crossings. The burst slider selects a percentage of unique handhelds, each requesting one broadcast at a random time between 120 and 125 s.

Each device has a 16-slot [priority queue](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/MeshPacketQueue.cpp#L13-L89). This approximation prioritizes acknowledgments, texts, fixes, node information and telemetry in that order. Higher priorities can evict lower ones. The simulator defers on a busy channel and redraws the head packet’s delay after the observed transmission. A clear channel still requires a 4.5-symbol scan. We budget an additional 1 ms startup allowance on T1000-E and camp radios, zero for the X1. These are assumptions about warm oscillator timing. There is no enforced delay before queuing a reply. Allow 60 s at the end to score late arrivals. Occupancy and battery remain clipped to the original four minutes.

[Backoff](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/RadioInterface.cpp#L872-L945) favours weaker received signals for earlier relay. A decoded duplicate cancels pending forwarding. Radios cannot receive while transmitting. A concurrent signal requires a 6 dB capture advantage over each interferer. Only a decoded direct message triggers a return acknowledgment. The model omits route caches, automatic message retries and full traffic management. Broadcast reach counts RF decodes regardless of channel membership.

## Hardware and battery

[EF Mesh](https://efmesh.com/docs/recommended-hardware.html) recommends card radios. We assume an even mix, 20 dBm transmit power and −2 dBi net gain. Fans generally face performers with radios on their backs at 1.22 m. [Camp clients](https://efmesh.com/docs/camp-nodes.html) simulate a [1 W radio](https://docs.rakwireless.com/product-categories/meshtastic/wismesh-starter-kit-rak3401/) at 30 dBm with assumed 5 m masts and +2 dBi net gain. They relay opportunistically and offer NodeInfo every three hours. Simulated intervals omit [EF27’s hourly minimum](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/mesh/Default.h#L34-L37) and [congestion floor](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/src/modules/NodeInfoModule.cpp#L160-L174).

| Seeed device and US915 measurements | Capacity | Listening | Transmitting | GPS per fix |
|---|---:|---:|---:|---:|
| [T1000-E, magnetic cable](https://files.seeedstudio.com/wiki/SenseCAP/Meshtastic/T1000-E%20for%20Meshtastic%20Consumption%20Test%20and%20Battery%20Life%20Calculation.xlsx) | 700 mAh | 12.05 mA | 148.53 mA | 53.26 mA × 5 s |
| [MeshTracker X1, USB-C](https://files.seeedstudio.com/wiki/SenseCAP/MeshTrackerX1/X1_for_Meshtastic_Consumption_Test_and_Battery_Life_Calculation.xlsx) | 1,100 mAh | 8.55 mA | 123 mA | 15.796 mA × 15 s |

[Runtime](web/energy.mjs) divides 85% of capacity by each handheld’s time-weighted current plus GPS draw averaged over 120 s per fix. Zero disables GPS draw. P10 describes the shorter-lived end of the fleet. The projection excludes camp power, assumes unchanged traffic and uses fixed currents even when transmit power changes. Check actual boards under load before planning charging.
