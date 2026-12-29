#!/usr/bin/env python3
"""Exercise pinned EF27 and upstream relay, queue and timing functions on a host.

Usage: python3 check_ef27_queue.py /path/to/efmesh-firmware [--stock /path/to/meshtastic-firmware] [--gate] [--radiolib LR_common.cpp]
Each repository must contain its pinned commit. Reads git objects, never the working tree.
The simplified host provides packets already classified as unreadable, unlicensed
clients (ALL unless testing a mode), an unlimited allocator and an interface with no service until
the test explicitly dequeues a packet. --gate replays one synthetic run's queue operations.
Offer times, service opportunities, cancellation requests and RF are inputs, not under test.
"""
import argparse
import hashlib
from pathlib import Path
import re
import subprocess
import tempfile

EF27 = "5741a58a2dc2ce1524216333269a92b35c20f146"
STOCK = "24904d026546b3cab49344010a1948474e725d2f"  # v2.8.4.24904d0 Alpha
RADIOLIB = "5878f990bdb4c95c75494a21562c0c5a49659c6f"
SCRIPTS = Path(__file__).resolve().parent


def source_reader(repo, commit):
    cache = {}

    def read(path, start=1, end=None):
        if path not in cache:
            data = subprocess.check_output(
                ["git", "-C", repo, "--no-replace-objects", "show", f"{commit}:{path}"], text=True
            )
            cache[path] = data.splitlines()
        return "\n".join(cache[path][start-1:end]) + "\n"

    return read


stubs = r"""
#include <algorithm>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <initializer_list>
#include <type_traits>
#include <vector>

#define LOG_WARN(...)
#define LOG_TRACE(...)
#define LOG_INFO(...)
#define IS_ONE_OF(val,...) inSet(val,{__VA_ARGS__})
bool inSet(int val, std::initializer_list<int> xs) {
    return std::find(xs.begin(),xs.end(),val)!=xs.end();
}
namespace Throttle { bool deadlinePassedAt(uint32_t, uint32_t) {return false;} }
namespace Time { uint32_t getMillis() {return 0;} }
using NodeNum = uint32_t;
using PacketId = uint32_t;
enum ErrorCode {ERRNO_OK, ERRNO_SHOULD_RELEASE};
enum { meshtastic_MeshPacket_decoded_tag=1, meshtastic_PortNum_ROUTING_APP,
       meshtastic_PortNum_TEXT_MESSAGE_APP, meshtastic_PortNum_ADMIN_APP,
       meshtastic_PortNum_POSITION_APP, meshtastic_PortNum_TEXT_MESSAGE_COMPRESSED_APP };
constexpr NodeNum broadcast=0xffffffffu;
NodeNum us=2;
constexpr int NO_NEXT_HOP_PREFERENCE=0;
struct meshtastic_MeshPacket {
    uint32_t tag=0; // Host-only tag for an individual queued copy
    uint32_t from=1,to=broadcast,id=1,hop_limit=3,hop_start=3,next_hop=0,relay_node=0,channel=1;
    uint32_t which_payload_variant=0,priority=0,tx_after=0;
    bool want_ack=false;
    struct {uint32_t portnum=0,request_id=0; bool want_response=false;} decoded;
};
using Packet = meshtastic_MeshPacket;
bool isBroadcast(NodeNum n){return n==broadcast;}
bool isToUs(const Packet *p){return p->to==us;}
bool isFromUs(const Packet *p){return p->from==us;}
NodeNum getNodeNum(){return us;}
NodeNum getFrom(const Packet *p){return p->from;}
bool nodeInfoLiteHasUser(int){return false;}
struct {int getMeshNode(NodeNum){return 0;} int getLastByteOfNodeNum(NodeNum n){return n&255;}} db;
auto *nodeDB=&db;
struct {
    struct {
        meshtastic_Config_DeviceConfig_Role role=meshtastic_Config_DeviceConfig_Role_CLIENT;
        meshtastic_Config_DeviceConfig_RebroadcastMode rebroadcast_mode=meshtastic_Config_DeviceConfig_RebroadcastMode_ALL;
    } device;
    struct {uint8_t hop_limit=3;} lora;
} config;
struct {bool is_licensed=false;} owner;
struct {
    uint32_t released=0;
    Packet *allocCopy(const Packet &p){return new Packet(p);}
    void release(Packet *p){released=p->tag; delete p;}
} packetPool;
"""

router = r"""
struct Router {
    MeshPacketQueue tx{MAX_TX_QUEUE};
    bool iface=true;
    unsigned offered=0, lastPriority=0;
    ErrorCode send(Packet *p) {
        ++offered;
        // BROADCAST_AND_PRIORITY
        lastPriority=p->priority;
        return tx.enqueue(p) ? ERRNO_OK : ERRNO_SHOULD_RELEASE;
    }
    ~Router(){while(!tx.empty()) packetPool.release(tx.dequeue());}
};
struct FloodingRouter : Router {
    bool isRebroadcaster();
};
struct NextHopRouter : FloodingRouter {
    NextHopRouter();
    bool relayOpaquePacket(const Packet *p);
    bool opaqueWasSeenRecently(NodeNum from,PacketId id);
"""

checks = r"""
// One sender, four friends and 96 nonmembers. Inject the same unreadable
// broadcast and four neighbor copies before servicing each nonmember's
// queue. This isolates first-copy admission from duplicate cancellation.
void checkOpaqueBroadcasts() {
    const auto saved=config;
    const NodeNum originalNode=us;
    for (unsigned hops : {1u,3u}) {
        Packet original;
        original.hop_limit=original.hop_start=hops;
        original.relay_node=original.from;
        for (auto role : {meshtastic_Config_DeviceConfig_Role_CLIENT,
                          meshtastic_Config_DeviceConfig_Role_CLIENT_MUTE}) {
            config.device.role=role;
            for (auto mode : {meshtastic_Config_DeviceConfig_RebroadcastMode_ALL,
                              meshtastic_Config_DeviceConfig_RebroadcastMode_CORE_PORTNUMS_ONLY,
                              meshtastic_Config_DeviceConfig_RebroadcastMode_LOCAL_ONLY,
                              meshtastic_Config_DeviceConfig_RebroadcastMode_KNOWN_ONLY}) {
                config.device.rebroadcast_mode=mode;
                const bool accepts=role==meshtastic_Config_DeviceConfig_Role_CLIENT &&
                    (mode==meshtastic_Config_DeviceConfig_RebroadcastMode_ALL ||
                     mode==meshtastic_Config_DeviceConfig_RebroadcastMode_CORE_PORTNUMS_ONLY);
                unsigned kept=0;
                for (us=6;us<=101;++us) {
                    NextHopRouter radio; // fresh history and TX queue for this nonmember
                    assert(radio.relayOpaquePacket(&original)==accepts);
                    Packet echo=original;
                    --echo.hop_limit;
                    for (echo.relay_node=2;echo.relay_node<=5;++echo.relay_node)
                        assert(!radio.relayOpaquePacket(&echo));
                    assert(radio.offered==unsigned(accepts));
                    assert(radio.tx.getFree()==MAX_TX_QUEUE-unsigned(accepts));
                    if (accepts) {
                        const auto *copy=radio.tx.getFront();
                        assert(copy->from==original.from && copy->id==original.id);
                        assert(copy->relay_node==us && copy->hop_limit==hops-1);
                        ++kept;
                    }
                }
                assert(kept==(accepts ? 96u : 0u));
            }
        }
    }
    config=saved;
    us=originalNode;
    puts("PASS 1 and 3 hops, four neighbor copies before service, 96 opaque broadcasts queued "
         "on CLIENT ALL or CORE, zero on LOCAL_ONLY, KNOWN_ONLY or CLIENT_MUTE");
}

int main() {
    checkOpaqueBroadcasts();
    // Decoded messages that took the ordinary duplicate path only.
    // Busy meters are injected. The real module decides when to cancel.
    unsigned chat,channelMs,txMs,directNodes,first,second,rows=0;
    while (scanf("%u%u%u%u%u%u",&chat,&channelMs,&txMs,&directNodes,&first,&second)==6) {
        RepeatScalingModule repeats;
        busyNow=RepeatScalingModule::meshTooBusy(channelMs/600.0f,txMs/36000.0f,directNodes);
        Packet frame;
        frame.which_payload_variant=meshtastic_MeshPacket_decoded_tag;
        frame.decoded.portnum=chat ? meshtastic_PortNum_TEXT_MESSAGE_APP : meshtastic_PortNum_POSITION_APP;
        repeats.noteScheduled(&frame);
        // Later duplicates have no decoded port available when filtered.
        frame.which_payload_variant=0;
        assert(repeats.shouldCancelDupe(&frame)==first);
        if (!first) assert(repeats.shouldCancelDupe(&frame)==second);
        ++rows;
    }
    assert(rows==36);
    puts("PASS 36 readable duplicate cases across channel, TX and direct-neighbor thresholds");
    // A seven-hop incoming frame and a seven-hop local configuration
    // expose differences hidden by the standard three-hop test case.
    NextHopRouter caps;
    Packet incoming;
    incoming.hop_limit=incoming.hop_start=config.lora.hop_limit=7;
    assert(caps.relayOpaquePacket(&incoming));
    const auto limit=Default::getConfiguredOrDefaultHopLimit(config.lora.hop_limit);
    const auto *relay=caps.tx.getFront();
    assert(limit==EXPECTED_LIMIT && relay->hop_start==limit && relay->hop_limit==limit-1);
    printf("PASS configured 7 gives %u locally and %u hops left after first opaque relay\n",
           unsigned(limit),unsigned(relay->hop_limit));
    config.lora.hop_limit=3;
    Packet direct;
    direct.to=3; direct.channel=0; direct.want_ack=true;
    NextHopRouter dm;
    assert(dm.relayOpaquePacket(&direct));
    assert(dm.tx.getFront()->priority==70 && dm.tx.getFront()->want_ack);
    static_assert(NextHopRouter::NUM_RELIABLE_RETX==3 && NextHopRouter::NUM_RELIABLE_UNICAST_ATTEMPTS==5);
    Packet original;
    Packet echo=original;
    --echo.hop_limit;
    NextHopRouter a;
    assert(a.relayOpaquePacket(&original));
    assert(a.tx.getFront()->priority==64 && a.tx.getFront()->hop_limit==2);
    assert(!a.relayOpaquePacket(&echo));
    assert(a.offered==1 && a.tx.getFree()==15 && a.tx.find(1,1));
    assert(a.relayOpaquePacket(&original));
    assert(a.offered==2 && a.tx.getFree()==14);
    puts("PASS neighbor duplicate left the queued relay intact, origin repeat queued a second copy");

    NextHopRouter b;
    assert(b.relayOpaquePacket(&original));
    for(int i=1;i<=31;i++){
        Packet other; other.id=1+i;
        assert(b.relayOpaquePacket(&other)==(i<16));
    }
    assert(!b.relayOpaquePacket(&echo) && b.offered==32);
    Packet exhausted; exhausted.hop_limit=0; exhausted.id=34;
    assert(!b.relayOpaquePacket(&exhausted));
    assert(!b.relayOpaquePacket(&echo) && b.offered==32);
    Packet last;last.id=33;
    assert(!b.relayOpaquePacket(&last) && b.offered==33);
    delete b.tx.dequeue();  // free one queue slot before probing both IDs
    --last.hop_limit;
    assert(!b.relayOpaquePacket(&last) && b.offered==33);
    assert(b.relayOpaquePacket(&echo));
    puts("PASS 31 distinct intervening IDs retained the first, 32 evicted it even with queue rejections");

    NextHopRouter c;
    assert(c.relayOpaquePacket(&original));
    Packet text; text.decoded.portnum=meshtastic_PortNum_TEXT_MESSAGE_APP;
    text.which_payload_variant=meshtastic_MeshPacket_decoded_tag;
    for(int i=0;i<10000;i++){
        text.id=2+i;
        assert(c.send(new Packet(text))==ERRNO_OK);
        auto *front=c.tx.dequeue();
        assert(front->id==text.id && front->priority==100);
        delete front;
    }
    assert(c.tx.find(1,1) && c.tx.getFree()==15);
    puts("PASS 10,000 deliberately higher-priority arrivals overtook one relay (no clock or RF)");
}
"""


def compile_host(exe, source):
    subprocess.run(["c++", "-std=c++20", "-x", "c++", "-", "-o", str(exe)], input=source, text=True, check=True)


def build_flags(read, profile):
    # Only active numeric event settings. Stock's examples are commented out.
    prefs = read("efmesh/userPrefs.ef27.jsonc" if profile == "ef27" else "userPrefs.jsonc")
    macros = "".join(f"#define {k} {v}\n" for k, v in re.findall(
        r'^\s*"(USERPREFS_EVENT_MODE(?:_HOP_LIMIT)?)"\s*:\s*"(\d+)"', prefs, re.MULTILINE
    ))
    return macros + read("src/mesh/MeshTypes.h", 38, 41)


def queue_source(read, profile):
    return "".join([
        build_flags(read, profile), f"#define EXPECTED_LIMIT {3 if profile == 'ef27' else 7}\n",
        read("src/mesh/generated/meshtastic/config.pb.h", 16, 96), stubs,
        read("src/mesh/generated/meshtastic/mesh.pb.h", 626, 651),
        read("src/mesh/Default.h", 90, 104), read("src/mesh/Default.h", 114, 114), "};\n",
        read("src/mesh/Default.cpp", 92, 99),
        read("src/mesh/RadioInterface.h", 19, 19),
        read("src/mesh/MeshPacketQueue.h", 6), read("src/mesh/MeshPacketQueue.cpp", 10),
        read("src/mesh/mesh-pb-constants.h", 194, 202),
        read("src/modules/RepeatScalingModule.h", 21, 78),
        read("src/modules/RepeatScalingModule.cpp", 9, 35),
        "bool busyNow; bool RepeatScalingModule::meshTooBusyForExtraRepeats() {return busyNow;}\n",
        read("src/modules/RepeatScalingModule.cpp", 55, 176),
        router.replace("// BROADCAST_AND_PRIORITY", read("src/mesh/Router.cpp", 621, 623)
                       + read("src/mesh/Router.cpp", 666, 666)),
        read("src/mesh/NextHopRouter.h", 113, 115), read("src/mesh/NextHopRouter.h", 122, 122),
        read("src/mesh/NextHopRouter.h", 143, 148), "};\n",
        read("src/mesh/FloodingRouter.cpp", 204, 208),
        read("src/mesh/NextHopRouter.cpp", 16, 100)
    ])


def timing_source(read, profile, radiolib):
    if RADIOLIB not in read("platformio.ini"):
        raise ValueError("Unexpected RadioLib revision")
    lr = ""
    if radiolib:
        raw = radiolib.read_bytes()
        if hashlib.sha256(raw).hexdigest() != "3227df27efe86c14af60eb684aa43e929def060f5c05d50f97b91e5f746f6d34":
            raise ValueError(f"Expected src/modules/LR11x0/LR_common.cpp from jgromes/RadioLib {RADIOLIB}")
        # Only the LoRa branch of LRxxxx::calculateTimeOnAir, lines 93-119.
        lr = "#define CHECK_LR 1\nuint32_t lrMicros(DataRate dr, PacketConfig pc, size_t len) {\n"
        lr += "\n".join(raw.decode().splitlines()[92:119]) + "\n}\n"
    for path in ["LR11x0Interface.h", "LR20x0Interface.h"]:
        if "getCadSymbolCountSubGhz() const override { return 4; }" not in read("src/mesh/" + path):
            raise ValueError("Unexpected CAD symbol count for " + path)
    template = (SCRIPTS / "firmware_timing.cpp").read_text()
    return (build_flags(read, profile) + template
            .replace("// MODEMS", read("src/mesh/generated/meshtastic/config.pb.h", 323, 384)
                     + read("src/mesh/MeshRadio.h", 16, 16) + read("src/mesh/MeshRadio.h", 216, 301)
                     + read("src/mesh/RadioInterface.h", 21, 24) + read("src/mesh/RadioInterface.h", 36, 56))
            .replace("// LR_TIMING", lr)
            .replace("// INTERVAL_SCALING", read("src/mesh/Default.h", 119, 158))
            .replace("// RADIO_DEFAULTS", read("src/mesh/RadioInterface.h", 98, 120)
                     + read("src/mesh/RadioInterface.h", 133, 134))
            .replace("// RADIO_METHODS", read("src/mesh/RadioInterface.cpp", 837, 869)
                     + read("src/mesh/RadioInterface.cpp", 1596, 1616)))


def check(repo, commit, profile, args):
    read = source_reader(repo, commit)
    print(f"Testing {profile} at {commit}", flush=True)
    scratch = SCRIPTS.parent / "out/raw"
    scratch.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=scratch) as folder:
        exe = Path(folder) / "host"
        source = queue_source(read, profile)
        compile_host(exe, source + checks)
        vectors = subprocess.check_output(["node", SCRIPTS / "firmware_vectors.mjs", profile, commit, "--dupes"])
        subprocess.run([exe], input=vectors, check=True)
        compile_host(exe, timing_source(read, profile, args.radiolib))
        vectors = subprocess.check_output(["node", SCRIPTS / "firmware_vectors.mjs", profile, commit])
        subprocess.run([exe], input=vectors, check=True)
        if args.gate:
            compile_host(exe, source + (SCRIPTS / "gate_queue_replay.cpp").read_text())
            with tempfile.TemporaryFile(dir=folder) as trace:
                subprocess.run(["node", SCRIPTS / "gate_queue_trace.mjs", profile], stdout=trace, check=True)
                trace.seek(0)
                subprocess.run([exe], stdin=trace, check=True)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("ef27", type=Path)
    cli.add_argument("--stock", type=Path, help="Also check the pinned Meshtastic 2.8.4 Alpha checkout")
    cli.add_argument("--gate", action="store_true", help="Replay each profile's complete gate experiment")
    cli.add_argument("--radiolib", type=Path, help="Also check LR_common.cpp from the pinned RadioLib version")
    options = cli.parse_args()
    check(options.ef27, EF27, "ef27", options)
    if options.stock:
        check(options.stock, STOCK, "stock", options)
