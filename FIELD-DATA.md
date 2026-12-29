# Public measurements for radio checks

Three field experiments can help test specific assumptions. None measured Electric Forest crowd density, a Meshtastic flood or the fraction of time that a festival radio heard a busy channel. We examined the linked files directly. These checks leave simulator defaults unchanged.

## How much do the two ends of a link disagree?

Oliveira, Chaves and Silva recorded outdoor LoRaWAN traffic on a campus in Juiz de Fora, Brazil. The [walking radio log](https://github.com/oliveiraleo/LoRa-RSSI-dataset-outdoor/blob/4c3cd274f8b94c01f7e8edbb9d466709de6f5cbd/campus_walking_by_foot/2022-11-26_15-49-57_GW-MQTT-API-data.txt) lists uplinks at 915.2–916.6 MHz, SF12 and 125 kHz. This is close to our carrier frequency. Medium Turbo uses SF9 and 500 kHz.

| Paired data | Rows | Median gateway RSSI | Median absolute difference |
| --- | ---: | ---: | ---: |
| [Walking](https://github.com/oliveiraleo/LoRa-RSSI-dataset-outdoor/blob/4c3cd274f8b94c01f7e8edbb9d466709de6f5cbd/campus_walking_by_foot/2022-11-26_15-49-57_Full-Collected-data.csv) | 511 | −110 dBm | 5 dB |
| [Car](https://github.com/oliveiraleo/LoRa-RSSI-dataset-outdoor/blob/4c3cd274f8b94c01f7e8edbb9d466709de6f5cbd/campus_by_car/2022-11-26_22-00-00_Full-Collected-data.csv) | 498 | −119 dBm | 6 dB |
| [Near, clear view](https://github.com/oliveiraleo/LoRa-RSSI-dataset-outdoor/blob/4c3cd274f8b94c01f7e8edbb9d466709de6f5cbd/static_LOS_near_GW/2022-12-12_15-21-47_Full-Collected-data.csv) | 496 | −73 dBm | 5 dB |
| [Far, clear view](https://github.com/oliveiraleo/LoRa-RSSI-dataset-outdoor/blob/4c3cd274f8b94c01f7e8edbb9d466709de6f5cbd/static_LOS_away_from_GW/2022-11-29_14-11-42_Full-Collected-data.csv) | 501 | −95 dBm | 6 dB |
| [Obstructed](https://github.com/oliveiraleo/LoRa-RSSI-dataset-outdoor/blob/4c3cd274f8b94c01f7e8edbb9d466709de6f5cbd/static_NLOS/2022-11-30_10-57-02_Full-Collected-data.csv) | 508 | −119 dBm | 3 dB |

Subtract `GW RSSI` from `ED RSSI` in each matched row and take the median of the absolute differences. On foot the median **signed** difference was −1 dB. Uplink and downlink can differ in transmit power, frequency, timing and receiver calibration. Keep reciprocal path loss and compare radio readings separately. The [authors](https://github.com/oliveiraleo/LoRa-RSSI-dataset-outdoor/blob/4c3cd274f8b94c01f7e8edbb9d466709de6f5cbd/README.md) excluded unmatched packets. These rows cannot establish a delivery rate or isolate the effect of a car.

## Does a higher antenna always improve delivery?

The [two-node measurements](https://github.com/eancalapit/Range-Characterization-of-a-LoRa-Equipped-Decentralized-WSN-for-Monitoring-Forest-Areas/blob/1858ad1bebcba17f2ca3586ee82d2c704b1c0b6b/data-2-node-setup.csv) include 8,772 rows near Manila, Philippines. Filter to `Foliage=1` and `Distance=83.19`, then average RSSI in dBm across both directions at each recorded height. Read the [error rates](https://github.com/eancalapit/Range-Characterization-of-a-LoRa-Equipped-Decentralized-WSN-for-Monitoring-Forest-Areas/blob/1858ad1bebcba17f2ca3586ee82d2c704b1c0b6b/per-2-node-setup.csv) separately for each direction.

| Height | Received samples | Mean RSSI | Packet error rate 1 → 2 | Packet error rate 2 → 1 |
| --- | ---: | ---: | ---: | ---: |
| 1 m | 268 | −102.69 dBm | 0.60% | 1.87% |
| 2.5 m | 388 | −93.59 dBm | 1.52% | 1.03% |

A 9.1 dB difference in received signal did not produce a consistent change in error rate across directions. Losses were rare and the sample counts differ. Check sensitivity at several heights and report both delivery and received signal. The open tests stop at 70 m, the exact carrier was unverified and some GPS fields are malformed. These data cannot isolate a per-metre foliage penalty.

## Can we check SF9 receiver readings?

[ISEL in Lisbon](https://github.com/Selma-Pontes/LoRa-868MHz-Dataset/blob/012fbc5472674cb325acf1fd377f72af5a0aec9f/README.md) used Heltec WiFi LoRa 32 V3 radios at 868 MHz. Under `SF9/freq1/payload15/POTENCIA20`, count rows containing a numeric `RSSI_dBm` and `SNR_dB`. [Point 1](https://github.com/Selma-Pontes/LoRa-868MHz-Dataset/blob/012fbc5472674cb325acf1fd377f72af5a0aec9f/outdoor_tests/PONTO1/PONTO1/SF9/freq1/payload15/POTENCIA20/log_serial_parse_20260512_152509.csv) has 50 readings and [Point 3](https://github.com/Selma-Pontes/LoRa-868MHz-Dataset/blob/012fbc5472674cb325acf1fd377f72af5a0aec9f/outdoor_tests/PONTO3/SF9/freq1/payload15/POTENCIA20/log_serial_parse_20260526_140338.csv) has 47. [Point 2](https://github.com/Selma-Pontes/LoRa-868MHz-Dataset/blob/012fbc5472674cb325acf1fd377f72af5a0aec9f/outdoor_tests/PONTO2/SF9/freq1/payload15/POTENCIA20/log_serial_parse_20260518_152530.csv) logged only receiver initialization. There is no transmitted count in these captures. An empty log cannot establish 100% packet loss. The distance column is estimated, and the bandwidth was unverified.

## What to record at the festival

Log attempted packet IDs at the sender and successful IDs, RSSI, SNR and local busy time at receivers. Repeat the same route with fixed power, preset and carrying position before and during a set. Compare the share delivered, signal levels of successful packets and busy time separately. The missing packets are essential to distinguish weak coverage from congestion.
