#!/usr/bin/env python3
"""Exercise pinned EF27 relay and queue functions without a radio or PlatformIO.

Usage: python3 check_ef27_queue.py /path/to/efmesh-firmware [--gate]
The repository must contain the pinned commit. Reads git objects, never the working tree.
The simplified host provides packets already classified as unreadable, an unlicensed
client in ALL mode, an unlimited allocator and an interface with no service until
the test explicitly dequeues a packet. --gate replays one synthetic run's queue operations.
Offer times, service opportunities, cancellation requests and RF are inputs, not under test.
"""
from pathlib import Path
import subprocess
import sys
import tempfile

PIN = "5741a58a2dc2ce1524216333269a92b35c20f146"


if len(sys.argv) < 2 or sys.argv[2:] not in ([], ["--gate"]):
    raise SystemExit("Usage: python3 check_ef27_queue.py /path/to/efmesh-firmware [--gate]")


def firmware(name, start=1, end=None):
    data = subprocess.check_output(
        ["git", "-C", sys.argv[1], "--no-replace-objects", "show", f"{PIN}:src/mesh/{name}"], text=True
    )
    return "\n".join(data.splitlines()[start-1:end]) + "\n"


stubs = r"""
#include <algorithm>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <initializer_list>
#include <vector>

#define USERPREFS_EVENT_MODE 1
#define LOG_WARN(...)
#define LOG_TRACE(...)
#define IS_ONE_OF(val,...) inSet(val,{__VA_ARGS__})
bool inSet(int val, std::initializer_list<int> xs) {
    return std::find(xs.begin(),xs.end(),val)!=xs.end();
}
namespace Default { constexpr uint8_t eventModeRelayHopLimit=2; }
namespace Throttle { bool deadlinePassedAt(uint32_t, uint32_t) {return false;} }
namespace Time { uint32_t getMillis() {return 0;} }
using NodeNum = uint32_t;
using PacketId = uint32_t;
enum ErrorCode {ERRNO_OK, ERRNO_SHOULD_RELEASE};
enum { meshtastic_MeshPacket_Priority_UNSET=0, meshtastic_MeshPacket_Priority_DEFAULT=64,
       meshtastic_MeshPacket_Priority_RELIABLE=70, meshtastic_MeshPacket_Priority_RESPONSE=80,
       meshtastic_MeshPacket_Priority_HIGH=100, meshtastic_MeshPacket_Priority_ACK=120 };
enum { meshtastic_Config_DeviceConfig_RebroadcastMode_ALL, meshtastic_Config_DeviceConfig_RebroadcastMode_ALL_SKIP_DECODING,
       meshtastic_Config_DeviceConfig_RebroadcastMode_LOCAL_ONLY, meshtastic_Config_DeviceConfig_RebroadcastMode_KNOWN_ONLY,
       meshtastic_Config_DeviceConfig_RebroadcastMode_CORE_PORTNUMS_ONLY=5 };
enum { meshtastic_MeshPacket_decoded_tag=1, meshtastic_PortNum_ROUTING_APP,
       meshtastic_PortNum_TEXT_MESSAGE_APP, meshtastic_PortNum_ADMIN_APP };
constexpr NodeNum broadcast=0xffffffffu, us=2;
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
bool isRebroadcaster(){return true;}
NodeNum getNodeNum(){return us;}
NodeNum getFrom(const Packet *p){return p->from;}
bool nodeInfoLiteHasUser(int){return false;}
struct {int getMeshNode(NodeNum){return 0;} int getLastByteOfNodeNum(NodeNum n){return n&255;}} db;
auto *nodeDB=&db;
struct {struct {int rebroadcast_mode=0;} device;} config;
struct {bool is_licensed=false;} owner;
struct {
    uint32_t released=0;
    Packet *allocCopy(const Packet &p){return new Packet(p);}
    void release(Packet *p){released=p->tag; delete p;}
} packetPool;
"""

queue = firmware("MeshPacketQueue.h", 6) + firmware("MeshPacketQueue.cpp", 10)
router = r"""
struct Router {
    MeshPacketQueue tx{MAX_TX_QUEUE};
    bool iface=true;
    unsigned offered=0, lastPriority=0;
    ErrorCode send(Packet *p) {
        ++offered;
        if(isBroadcast(p->to)) p->want_ack=false;
        fixPriority(p);
        lastPriority=p->priority;
        return tx.enqueue(p) ? ERRNO_OK : ERRNO_SHOULD_RELEASE;
    }
    ~Router(){while(!tx.empty()) packetPool.release(tx.dequeue());}
};
struct NextHopRouter : Router {
    NextHopRouter();
    bool relayOpaquePacket(const Packet *p);
    bool opaqueWasSeenRecently(NodeNum from,PacketId id);
""" + firmware("NextHopRouter.h", 122, 122) + firmware("NextHopRouter.h", 143, 148) + "};\n"
router += firmware("NextHopRouter.cpp", 16, 100)

checks = r"""
int main() {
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
source = stubs + firmware("RadioInterface.h", 19, 19) + queue + router
with tempfile.TemporaryDirectory(dir=Path.cwd()) as folder:
    exe = Path(folder) / "queue"
    def build(main):
        subprocess.run(["c++", "-std=c++20", "-x", "c++", "-", "-o", str(exe)], input=source + main, text=True, check=True)
    build(checks)
    subprocess.run([exe], check=True)
    if "--gate" in sys.argv:
        build(Path(__file__).with_name("gate_queue_replay.cpp").read_text())
        with tempfile.TemporaryFile(dir=folder) as trace:
            subprocess.run(["node", Path(__file__).with_name("gate_queue_trace.mjs")], stdout=trace, check=True)
            trace.seek(0)
            subprocess.run([exe], stdin=trace, check=True)
