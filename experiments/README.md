# EF27 review patches

These source diffs are for a controlled experiment on [efmesh/firmware at 5741a58](https://github.com/efmesh/firmware/tree/5741a58a2dc2ce1524216333269a92b35c20f146). Both behaviors default to off. No radio image or provisioning data is included. The simulator can apply both to EF27 handhelds under **Crowd & radios → Experimental patches**. The offline studies also test them separately. See [results and rollout risks](../EF27-TRIAL.md).

| Source diff | Flag for an EF27 event build | Behavior |
|---|---|---|
| [Automatic position](ef27-smart-position.patch) | `USERPREFS_EF_GATE_SMART_POSITION=1` | Require Smart enabled and the existing role-specific channel-use check before a fresh GPS fix triggers a smart send. Scheduled checks keep the latest fix. |
| [Broadcast relay](ef27-airtime.patch) | `EF_OPAQUE_BROADCAST_EXPERIMENT=1` | On eligible CLIENT / ALL radios, allow two corroborating forwards to cancel a pending unreadable broadcast. |
| Optional guard in the same relay diff | `EF_OPAQUE_MIN_QUEUE=4` | Require at least four entries in that radio's transmit queue when the second or later qualifying repeat arrives. With the experiment enabled this defaults to 1. The allowed range is 1–16. |
| Optional single repeat under pressure | `EF_OPAQUE_MIN_QUEUE=2` and `EF_OPAQUE_SINGLE_AT_QUEUE=8` | With the relay experiment enabled, two distinct qualifying repeats are needed at depths 2–7. At depth 8 or more a fresh qualifying repeat is enough. The single-repeat threshold defaults to 0 (disabled). |

See the [ten-camp experiment](../CAMP-AUDIT.md) for the observed trade-offs. A deep queue measures local pressure. It says nothing about who else heard a packet.

**Keep camp radios on the original build.** A high camp CLIENT looks like any other CLIENT to this code. The simulation distinguishes them by the image they receive. It assumes event mode, normal three-hop packets, no relaying through MQTT and no per-device exceptions within a given trial cohort.

## Review without flashing anything

From the simulator root, set `EF` to a local clone of the public firmware. The host checks read the pinned Git objects and apply diffs in temporary directories. They require Python 3, Node 24 and a C++20 compiler.

```sh
EF=../firmware
python3 -B scripts/check_ef_position.py "$EF"
python3 -B scripts/check_ef_airtime.py "$EF"
node --test --test-isolation=none simtests/ef-airtime.test.mjs
```

To inspect both changes together, use a clean, disposable checkout. The first command below creates a detached worktree. The last command modifies that worktree only.

```sh
review="$PWD/../ef27-review"
git -C "$EF" worktree add --detach "$review" 5741a58a2dc2ce1524216333269a92b35c20f146
git -C "$review" apply --check "$PWD"/experiments/ef27-*.patch
git -C "$review" apply "$PWD"/experiments/ef27-*.patch
```

Follow the [EF27 build instructions](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/efmesh/BUILD.md) with test credentials only. Keep `USERPREFS_EVENT_MODE` enabled. In the disposable worktree, run `efmesh/install-prefs.sh --test` first. In the resulting root `userPrefs.jsonc` add the chosen flags as top-level keys with string values such as `"1"` or `"4"`. [The build translates these into compiler defines](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/bin/platformio-custom.py#L364-L408). Keep this tracked preference file unstaged. Reinstalling the profile replaces your changes. Build individual targets such as `pio run -e tracker-t1000-e` or `pio run -e seeed_mesh_tracker_X1`. Do not run the full multi-board distribution script with the nRF52-only feature enabled. Clean the build when switching flags. Test the unmodified revision, both flags absent, each flag alone and the combination. Keep a known-good baseline image for rollback.

## What passed

The [ARM compilation record](arm-check.txt) covers the five affected C++ translation units for the T1000-E and MeshTracker X1, with flags omitted, with both changes at queue depth four and with both changes at the 2/8 thresholds. PlatformIO 6.1.18 and GNU Arm 12.3.1 produced 30 objects. This did not link a complete image, flash a board or measure over-the-air behavior.

The host relay harness checked 3,744 role and packet combinations and 1,680 paired sequences per build, across original, disabled, enabled, four-job threshold and 2/8 threshold builds. It also exercised FIFO turnover, queue replacement, backoff, source retries and simulated overlap with a send. The position harness checked 1,092 fresh-fix cases and a scheduled helper per build across five builds. Host code extracts actual firmware functions into controlled fixtures with supplied receive verdicts and synthetic timing. It cannot verify scheduler timing on hardware.

## Implementation boundaries

- The relay experiment accepts the opaque-only routing verdict. It leaves signature mismatches, readable packets, locally originated packets, directed or PKI traffic, ACK-priority packets, invalid frames and MQTT traffic out of the trial. The queue remembers the incoming relay byte and a first witness byte with the exact pending entry. No payload interpretation, on-air header changes or route learning are added.
- Under the standard two-repeat policy, the second qualifying relay byte must differ from the first witness, initial transmitter, original sender and local radio. Both copies must match sender, packet ID, destination, channel, starting hop budget and encrypted bytes and must have at least as many hops remaining as the queued copy. A final-hop copy can support withdrawal of a queued final hop. A fresh admission after history rollover gets the normal forwarding decision. Source repeats disarm a matching pending entry even after the 32-entry history rolls over or a full queue rejects the retry. No RF transmission already in progress is canceled.
- The guard counts **all** local pending jobs, including unrelated traffic. It remembers a first witness heard while the queue was short. A change in queue length alone never triggers a cancellation. With the single-repeat option, an already recorded witness cannot qualify again just because the queue grew. Neither the byte hints nor the encrypted bytes prove independent paths or recipient delivery. Any unreadable eligible broadcast, including a location frame or an unknown channel, may be affected.
- Successful withdrawals increment the normal relay-cancellation counter and the experimental local `txOpaqueBroadcastCanceled` counter. Do not interpret the normal counter as a count of this mechanism. The added trace line contains only a running count. Full firmware trace logging can disclose other details and alter timing. Prefer debugger reads or aggregate local counters in field tests. No extra telemetry is sent.
- The relay trial is restricted to single-core nRF52 builds. In RadioLib it suspends task switching during the bounded queue scan. Interrupts remain enabled. An overlapping send skips the observation and disarms prior markers on the next safe scan. Existing dequeue, cancellation, BLE activity, hardware staging and ISR timing still need integration tests. SimRadio does not perform these withdrawals. With either feature off, the corresponding experimental behavior is disabled. The queue diff changes internal C++ types even with the feature off, so test a disabled build too.
- The position patch leaves manual requests, responses and scheduled behavior intact. It uses the existing strict limits of 25% for ordinary clients and 40% for tracker roles. Skipping the callback leaves the send clock untouched. A later regular check can still send the newest position if due. Separate the legacy Smart switch decision from the congestion policy when reviewing a release.

The patches are distributed as source under [GPLv3](../LICENSE), the license of the [base firmware](https://github.com/efmesh/firmware/blob/5741a58a2dc2ce1524216333269a92b35c20f146/LICENSE).
