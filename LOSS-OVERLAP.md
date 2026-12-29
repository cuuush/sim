# Where radio losses overlap

**Test the ground reflection and the effect of people under trees before adjusting coverage.** Each can change predicted signal strength by several decibels. The two wearers also matter, but a movement error in how we counted them had a much smaller effect.

## What changed for moving radios?

We fixed one concrete error. On a walk, packet locations update every five seconds, while surrounding people come from the nearest minute. The model now removes the two radio wearers from the crowd cells that actually contain them. Previously, after moving several cells, a radio could subtract density from unrelated people at its current location and still count its own body farther along the path. The link inspector and animated fields use the same fix. Passive area listeners already sample positions and crowds together every 15 seconds.

The [probe](scripts/overlap_probe.mjs) sampled 1,000 directed links from 58 moving radios at 270 seconds against the crowd grid at 300 seconds. It used an afternoon stage change with move share 30% and departure share 80%. The median absolute correction was **0.021 dB**, the 95th percentile 0.084 dB and the largest 0.174 dB. This is unlikely to explain a large change in channel use on its own. The surrounding crowd can still be up to 30 seconds out of date.

## Is the same obstruction counted twice?

* **Ground and trees.** [ITU-R P.833-10 §2.1](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.833-10-202109-I%21%21PDF-E.pdf#page=4) defines woodland attenuation as additional to other losses, explicitly including terrain diffraction. The ground survey used bare earth and water. Tree heights are separate. Table 1 gives 0.17 dB/m and a 26.5 dB asymptote at 949 MHz, slant polarization, in mixed woodland near St. Petersburg. The recommendation describes one terminal inside woodland. Extending it to broken canopy, understory and two radios inside a forest remains uncertain.
* **Ground and ridges.** The solver adds the positive difference between the terrain knife-edge term and the corresponding smooth-ground knife-edge term. It adds only the incremental obstruction for parked vehicles and the strongest additional building or screen. [ITU-R P.526-16 §§4.5–4.5.2](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.526-16-202511-I%21%21PDF-E.pdf#page=29) also uses a tapered correction and spherical Earth calculation. The simulator instead uses an ideal two-ray reference. A ridge lifts the path used to sample tree cover and crowd density. The reference still assumes a smooth reflecting surface even over uneven ground.
* **People and radios.** A normalized 5 × 5 kernel over 3 m cells estimates nearby people. At backpack height on a flat 30 m link through a uniform crowd of one person per square metre, the assumed 24 dB ceiling and 1.7 slope give 21.1 dB. A pair of exterior clips with average orientation adds another 11 dB for their wearers. [Tomorrowland's study](https://doi.org/10.3390/s20092624) compared fixed sensors with a largely empty baseline. Its 19.6 and 19.0 dB peaks were averages across Main Comfort links. They cannot establish a ceiling for individual links. [Marquez et al.](https://doi.org/10.1109/ACCESS.2023.3239896) measured an average 3 dB reduction with a chest-mounted LoRa device in a vegetated parking lot at 915 MHz. That study had four gateways and mostly SF7 packets. Neither study measures two backpack radios inside a crowd.

## How often do the losses overlap?

To reproduce this sample, run `node scripts/overlap_probe.mjs` from the repository root at [revision 0f2bf6c](https://github.com/cuuush/sim/tree/0f2bf6c822fc55b689bc6b3aac9b60fbd54bf6ae). We sampled 1,000 distinct handheld pairs per scene with 500 handhelds and 50,000 attendees. The probe reconstructs both loss terms from link profiles. Results below are before interference, shadow and relays.

| Quantity | Afternoon | Peak night |
| --- | ---: | ---: |
| Links with more than 10 dB each from crowd and woods | 663 | 730 |
| Median crowd loss | 18.9 dB | 23.7 dB |
| Median combined wearer loss | 11.0 dB | 11.0 dB |
| Median woodland loss | 19.3 dB | 18.8 dB |
| Links where dropping all crowd samples under canopy would change loss by over 3 dB | 410 | 151 |
| Links where dropping crowd samples at vehicle or structure cells would change loss by over 3 dB | 4 | 0 |

The last two rows deliberately remove people from part of a path to expose the model's sensitivity. People really can stand under crowns and open roofs. A sample within a roof can also include nearby people because the grid smooths density over several cells. The high night crowd loss often leaves little room for further changes.

The [Sherwood Court experiment](scripts/sherwood_rf.mjs) asks a different question. It allocates the woodland loss by length and the crowd loss by integrated density. Where they overlap, it treats the smaller allocated share as completely redundant. Because both curves flatten, this can remove more loss than actually omitting all crowd samples under trees would. That discrepancy exceeded 3 dB on 173 afternoon and 213 night links in this sample. Neither test establishes how much loss to subtract in the field.

## How sensitive is the ground model?

For two radios at 1.22 m, the smooth-ground calculation predicts the following extra loss above free space. These tests vary the assumed relative permittivity of the ground or the degree of cancellation between the direct and reflected signals.

| Distance | Default, ε = 15 | ε = 4 | ε = 30 | ε = 15 and coherence 0.99 |
| --- | ---: | ---: | ---: | ---: |
| 100 m | 5.34 dB | 5.31 dB | 5.25 dB | 5.14 dB |
| 500 m | 18.54 dB | 18.79 dB | 18.20 dB | 14.80 dB |
| 1 km | 24.47 dB | 24.75 dB | 24.10 dB | 16.35 dB |

**Why can a 1% change matter so much?** At long distances the direct and reflected signals nearly cancel in this model. The 0.99 test scales the interference term while leaving both individual powers intact. More power survives cancellation at 1 km. It would be misleading to interpret the result as a universal benefit from rougher ground.

For a zero-mean Gaussian variation in relative phase, averaging the cosine gives coherence `exp(−σ²/2)`. A value of 0.99 requires a phase standard deviation of 0.142 radians or 7.39 mm of differential path length at 915 MHz. If a single reflecting plane moved vertically, the first-order path change would be twice the vertical displacement times the sine of the grazing angle. The equivalent vertical standard deviation is 0.15 m at 100 m, 0.76 m at 500 m and 1.51 m at 1 km. A single coherence setting therefore represents very different physical conditions across distances.

[ITU-R P.530-19 §6.1.2.4.1, equations 127–138](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.530-19-202509-I%21%21PDF-E.pdf#page=48) treats conductivity, surface shape, reflective area and roughness as inputs to the reflected field. Its method concerns fixed line-of-sight links. The simulator's values of 4, 15 and 30 are sensitivity settings. The [ground survey](TERRAIN-AUDIT.md) alone cannot determine soil moisture or the phase distribution of a moving radio.

**Ridges can push the other way.** Bare terrain blocked the direct ray on 423 afternoon and 482 night paths. We applied just the taper in P.526 equation 57 to both knife-edge terms, retaining the simulator's existing reference heights. The median terrain term on those paths rose by 3.01 and 3.12 dB respectively, before roofs or other screens. The full method in equation 66 also changes the reference heights and combines spherical Earth and Bullington losses. Adding this isolated correction to the final link budget would skip those steps.

## What should we measure?

Hold both antennas at 1.22 m and compare a forest path and an open path of similar length, slope and fence crossings, first before crowds arrive and then during a set. Use fixed mounts first, then repeat with worn cards in known orientations. If the change with people on the forest path consistently differs from the change on the open path at comparable crowd densities, investigate that interaction.

Repeat with a 3 m mast. [Hejselbæk et al.](https://doi.org/10.1109/ACCESS.2018.2871368) found an 11.8 dB modeled difference at 1 km between two antenna-height combinations with a two-ray baseline, yet little measured difference in their 917.5 MHz forest trial. They also found that free space plus P.833 alone underestimated the measured loss.

Log attempted packet IDs and times at the transmitter as well as decodes and received levels at each receiver. Compare delivery separately from received power because missed packets are absent from the latter. Reserve separate locations for checking any new coefficients.
