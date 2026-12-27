#!/usr/bin/env python3
"""Check opaque forwarding in the pinned EF27 and stock firmware offline.

    python3 scripts/check_rebroadcast.py /path/to/ef27 --stock /path/to/stock

The adjacent check_ef27_queue helper extracts the firmware methods from git
objects and builds a host queue. Each case starts at the opaque relay gate
with an empty queue, unlicensed receiver and synthetic endpoint records.
Radio reception, authentication, earlier KNOWN_ONLY checks, ACK creation,
device settings interfaces and the probability of knowing a user are outside
this test. The mode combinations exercise the gate even where an app would
restrict the choice.
"""
import argparse
from pathlib import Path
import subprocess
import tempfile

import check_ef27_queue as host


def source(read, profile):
    # Replace only the host's fixed CLIENT/ALL and absent-user stubs.
    # Keep the firmware functions and the real transmit queue unchanged.
    code = host.queue_source(read, profile)
    start = code.index("bool isRebroadcaster(){return true;}")
    end = code.index("struct {bool is_licensed=false;} owner;", start)
    fixture = (
        read("src/mesh/generated/meshtastic/config.pb.h", 16, 75)
        + read("src/mesh/NodeDB.h", 925, 926)
        + "struct meshtastic_NodeInfoLite { uint32_t bitfield; };\n"
        + read("src/mesh/NodeDB.h", 960, 963)
        + r"""
NodeNum getNodeNum(){return us;}
NodeNum getFrom(const Packet *p){return p->from;}
struct {
    const meshtastic_NodeInfoLite user{NODEINFO_BITFIELD_HAS_USER_MASK};
    bool senderKnown=false, recipientKnown=false;
    const meshtastic_NodeInfoLite *getMeshNode(NodeNum n) {
        return ((n==1 && senderKnown) || (n==3 && recipientKnown)) ? &user : nullptr;
    }
    int getLastByteOfNodeNum(NodeNum n){return n&255;}
} db;
auto *nodeDB=&db;
struct {
    struct {int role=0, rebroadcast_mode=0;} device;
    struct {uint8_t hop_limit=3;} lora;
} config;
struct FloodingRouter { bool isRebroadcaster(); };
"""
    )
    tail = code[end:].replace("struct Router {", "struct Router : FloodingRouter {", 1)
    return code[:start] + fixture + tail + read("src/mesh/FloodingRouter.cpp", 204, 208)


CASES = r"""
int main() {
    const meshtastic_NodeInfoLite emptyRecord{};
    assert(!nodeInfoLiteHasUser(&emptyRecord));
    unsigned cases=0, offered=0;
    for (auto role : {meshtastic_Config_DeviceConfig_Role_CLIENT,
                      meshtastic_Config_DeviceConfig_Role_CLIENT_MUTE})
    for (auto mode : {meshtastic_Config_DeviceConfig_RebroadcastMode_ALL,
                      meshtastic_Config_DeviceConfig_RebroadcastMode_ALL_SKIP_DECODING,
                      meshtastic_Config_DeviceConfig_RebroadcastMode_LOCAL_ONLY,
                      meshtastic_Config_DeviceConfig_RebroadcastMode_KNOWN_ONLY,
                      meshtastic_Config_DeviceConfig_RebroadcastMode_NONE,
                      meshtastic_Config_DeviceConfig_RebroadcastMode_CORE_PORTNUMS_ONLY})
    for (bool unicast : {false,true})
    for (unsigned channel : {0u,1u})
    for (unsigned records : {0u,1u,2u,3u})
    for (unsigned hops : {0u,1u})
    for (unsigned via : {0u,1u,us}) {
        NextHopRouter router;
        config.device.role=role;
        config.device.rebroadcast_mode=mode;
        db.senderKnown=records&1;
        db.recipientKnown=records&2;
        Packet p;
        p.from=1; p.to=unicast ? 3 : broadcast;
        p.channel=channel; p.hop_start=3; p.hop_limit=hops; p.next_hop=via;

        const bool repeats=role==meshtastic_Config_DeviceConfig_Role_CLIENT &&
                           mode!=meshtastic_Config_DeviceConfig_RebroadcastMode_NONE;
        const bool restricted=mode==meshtastic_Config_DeviceConfig_RebroadcastMode_LOCAL_ONLY ||
                              mode==meshtastic_Config_DeviceConfig_RebroadcastMode_KNOWN_ONLY;
        const bool exception=unicast && channel==0 && records!=0;
        const bool expected=repeats && hops && (via==0 || via==us) && (!restricted || exception);
        assert(router.isRebroadcaster()==repeats);
        assert(router.relayOpaquePacket(&p)==expected);
        assert(router.offered==unsigned(expected));
        ++cases;
        if (!expected) {
            assert(!router.opaqueWasSeenRecently(p.from,p.id)); // rejection used no history slot
            continue;
        }
        ++offered;
        auto *first=router.tx.getFront();
        assert(first && first->next_hop==NO_NEXT_HOP_PREFERENCE && first->hop_limit==0);
        assert(!router.relayOpaquePacket(&p)); // another forwarded copy, not an origin retry
        assert(router.offered==1 && router.tx.getFront()==first);
    }
    assert(cases==1152 && offered==108);
    printf("PASS %u opaque relay cases, %u eligible. Duplicates kept each queued copy.\n", cases, offered);
}
"""


def check(path, revision, profile):
    print(f"Testing {profile} at {revision}", flush=True)
    with tempfile.TemporaryDirectory() as folder:
        exe = Path(folder) / "rebroadcast"
        host.compile_host(exe, source(host.source_reader(path, revision), profile) + CASES)
        subprocess.run([exe], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ef27", type=Path)
    parser.add_argument("--stock", type=Path)
    args = parser.parse_args()
    check(args.ef27, host.EF27, "ef27")
    if args.stock:
        check(args.stock, host.STOCK, "stock")
