#!/usr/bin/env python3
"""Compare the firmware sources used by the two festival profiles.

Usage: python3 scripts/firmware_diff.py /path/to/stock-firmware /path/to/ef-firmware
Reads pinned Git objects only. No checkout, network, private data or hardware needed.
This checks the source inputs. It does not claim to compare compiled images.
"""
import argparse
import re
import subprocess


STOCK = "24904d026546b3cab49344010a1948474e725d2f"  # v2.8.4.24904d0 Alpha
EF27 = "5741a58a2dc2ce1524216333269a92b35c20f146"

# Identical .cpp files can still compile different code for an event build.
SAME = """
src/mesh/Default.h src/mesh/Default.cpp src/mesh/MeshTypes.h src/mesh/mesh-pb-constants.h
src/mesh/Router.cpp src/mesh/FloodingRouter.cpp src/mesh/NextHopRouter.cpp src/mesh/NextHopRouter.h
src/mesh/ReliableRouter.cpp src/mesh/MeshPacketQueue.cpp src/mesh/PacketHistory.cpp
src/mesh/RadioInterface.cpp src/mesh/RadioInterface.h src/mesh/LR11x0Interface.cpp src/mesh/SX126xInterface.cpp
src/modules/Modules.cpp src/modules/NodeInfoModule.cpp src/modules/RoutingModule.cpp src/modules/AdminModule.cpp
src/modules/HopScalingModule.cpp src/modules/RepeatScalingModule.cpp src/modules/TrafficManagementModule.cpp
src/modules/Telemetry/DeviceTelemetry.cpp
""".split() + [
    f"variants/nrf52840/{board}/{name}"
    for board in ("tracker-t1000-e", "seeed_mesh_tracker_X1", "rak3401_1watt")
    for name in ("variant.h", "platformio.ini")
]
CHANGED = """
src/mesh/NodeDB.cpp src/mesh/Channels.cpp src/mesh/PositionPrecision.cpp
src/modules/PositionModule.cpp src/modules/PositionModule.h src/airtime.cpp
src/mesh/RadioLibInterface.cpp src/mesh/LR20x0Interface.cpp
""".split()

# Build inputs are deliberately allowlisted. Do not print channel keys or MQTT credentials.
OVERRIDES = {
    "CONFIG_LORA_REGION": "meshtastic_Config_LoRaConfig_RegionCode_US",
    "LORACONFIG_MODEM_PRESET": "meshtastic_Config_LoRaConfig_ModemPreset_MEDIUM_FAST",
    "EVENT_MODE": "1",
    "EVENT_MODE_HOP_LIMIT": "3",
    "BLOCK_POSITION_ON_EVENT_CHANNEL": "1",
    "CHANNELS_TO_WRITE": "3",
    "CHANNEL_0_PRECISION": "0",
    "CHANNEL_1_PRECISION": "0",
    "CHANNEL_2_PRECISION": "19",
    "EF_POSITION_ALL_CHANNELS": "1",
    "EF_SECONDARY_MIN_SECS": "900",
    "EF_SECONDARY_KEEPALIVE_SECS": "1800",
    "EF_FOREST_MAX_PRECISION": "19",
    "EF_SMART_MIN_DISTANCE": "200",
    "EF_SMART_MIN_INTERVAL_SECS": "300",
    "CONFIG_SMART_POSITION_ENABLED": "true",
    "CONFIG_POSITION_BROADCAST_INTERVAL": "900",
    "CONFIG_DEVICE_TELEM_UPDATE_INTERVAL": "1800",
}


def git(repo, *args):
    return subprocess.check_output(["git", "-C", repo, "--no-replace-objects", *args], text=True)


def tree(repo, pin):
    rows = git(repo, "ls-tree", "-r", pin, "--", *SAME, *CHANGED)
    return {path: meta.split()[2] for meta, path in (line.split("\t", 1) for line in rows.splitlines())}


def check_profiles(stock, ef):
    prefs = git(stock, "show", f"{STOCK}:userPrefs.jsonc")
    event = git(ef, "show", f"{EF27}:efmesh/userPrefs.ef27.jsonc")
    for name, expected in OVERRIDES.items():
        pattern = rf'^\s*"USERPREFS_{name}"\s*:\s*"([^"]*)"'
        if re.findall(pattern, prefs, re.M) or re.findall(pattern, event, re.M) != [expected]:
            raise SystemExit(f"Unexpected USERPREFS_{name} setting")
        print(f"EF27 override  USERPREFS_{name} = {expected}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stock")
    parser.add_argument("ef27")
    args = parser.parse_args()
    print(f"Stock {STOCK}\nEF27  {EF27}")
    stock, ef = tree(args.stock, STOCK), tree(args.ef27, EF27)
    for path in SAME + CHANGED:
        if path not in stock or path not in ef:
            raise SystemExit(f"Missing pinned file {path}")
        same = stock[path] == ef[path]
        if same != (path in SAME):
            raise SystemExit(f"Unexpected difference status for {path}")
        print(f"{'same   ' if same else 'changed'}  {stock[path][:12]}  {ef[path][:12]}  {path}")
    check_profiles(args.stock, args.ef27)
    print(f"PASS  {len(SAME)} matching files, {len(CHANGED)} changed files, {len(OVERRIDES)} build overrides")


if __name__ == "__main__":
    main()
