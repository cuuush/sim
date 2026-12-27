#!/usr/bin/env python3
"""Compare pinned EF27, the disabled patch and three relay policies.

    python3 -B scripts/check_ef_airtime.py ../firmware

Reads the pinned git objects. Applies the specified patch only in a temporary
directory. Compiles real relay, queue, radio enqueue, cancellation and SNR
backoff code. Node.js supplies the offline study's decisions for the same
synthetic receptions. The host supplies verdicts, bypasses channel processing
and duty limits and stubs the nRF52 scheduler. A preempted send is injected
without real threads. Run only with a trusted patch. This tests neither a
complete device build nor RF delivery.
"""
import argparse
from pathlib import Path
import subprocess
import tempfile

import check_ef27_queue as host
import check_rebroadcast


def section(code, start, end):
    pos = code.index(start)
    return code[pos:code.index(end, pos)]


def candidate(base, repo, patch, directory):
    # Materialize only changed firmware paths, leaving even dirty checkouts alone.
    names = subprocess.check_output(
        ["git", "apply", "--numstat", "-z", str(patch)], cwd=directory
    ).decode().split("\0")
    for info in filter(None, names):
        _, _, name = info.split("\t")
        path = Path(name)
        if path.parts[:2] != ("src", "mesh") or ".." in path.parts:
            raise ValueError(f"Unexpected patch path {path}")
        dest = directory / path
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(subprocess.check_output(
            ["git", "-C", repo, "--no-replace-objects", "show", f"{host.EF27}:{name}"]
        ))
    subprocess.run(["git", "apply", str(patch)], cwd=directory, check=True)

    def read(path):
        local = directory / path
        return local.read_text() if local.exists() else base(path)

    return read


RADIO = r"""
using std::max;
#define LOG_DEBUG_RADIO(...)
#define printPacket(...)
#define DISABLE_WELCOME_UNSET
uint32_t pow_of_2(unsigned n) {return 1u << n;}
long map(long n,long a,long b,long c,long d) {return (n-a)*(d-c)/(b-a)+c;}
struct {bool wideLora=false;} region;
auto *myRegion=&region;
// Pick the latest or earliest legal slot deterministically.
bool latest=true;
long random(long lo,long end) {assert(end>lo); return latest ? end-1 : lo;}
struct RadioInterface {
    // RADIO_FIELDS
    // INTERFACE_API
    uint32_t computeSlotTimeMsec();
    uint8_t getCadSymbolCount() const;
    uint32_t computeTimeOnAirMsec(uint32_t pl) const;
    uint8_t getCWsize(float snr);
    uint32_t getTxDelayMsecWeighted(Packet *p);
    bool shouldRebroadcastEarlyLikeRouter(Packet *) {return false;} // ordinary CLIENT
    RadioInterface() {bw=250; sf=9; cr=5; slotTimeMsec=computeSlotTimeMsec();}
};
bool suspended=false;
void vTaskSuspendAll() {assert(!suspended); suspended=true;}
int xTaskResumeAll() {assert(suspended); suspended=false; return 0;}
namespace RadioTxHooks {
    unsigned cancelled=0;
    void packetReleased(void*,Packet*) {assert(!suspended); ++cancelled;}
}
struct RadioLibInterface : RadioInterface {
    // TX_FIELDS
    unsigned txDrop=0, delay=0;
    bool disabled=false;
    void setTransmitDelay(bool allowShorten=false);
    void startTransmitTimer(bool,bool) {assert(false);} // never a local origin
    void startTransmitTimerRebroadcast(Packet *,bool);
    void scheduleTransmitDelayCompleted(uint32_t ms,bool) {
        assert(!suspended);
#if EF_OPAQUE_BROADCAST_EXPERIMENT
        assert(txIngressDepth.load());
#endif
        delay=ms;
    }
    bool releaseCancelled(Packet *,PacketId);
    bool cancelSendingTo(NodeNum,PacketId,NodeNum);
    bool cancelSending(NodeNum,PacketId);
    // RADIO_API
    ~RadioLibInterface(){while(!txQueue.empty()) packetPool.release(txQueue.dequeue());}
};
struct Router : FloodingRouter {
    // COUNTERS
    RadioLibInterface radio;
    RadioLibInterface *iface=&radio;
    MeshPacketQueue &tx=radio.txQueue;
    ErrorCode send(Packet *);
    // ROUTER_API
};
struct NextHopRouter : Router {
    NextHopRouter();
    bool opaqueWasSeenRecently(NodeNum from,PacketId id);
    // RELAY_API
    // SEEN
};
"""


def source(base, read):
    # Reuse the existing role, mode, packet and NodeDB host scaffolding.
    code = check_rebroadcast.source(base, "ef27").split("struct Router : FloodingRouter")[0]
    mesh = "src/mesh/"
    headers = (base(mesh+"MeshTypes.h", 12, 14) + base(mesh+"MeshTypes.h", 45, 46)
               + base(mesh+"generated/meshtastic/mesh.pb.h", 664, 683)
               + base(mesh+"generated/meshtastic/mesh.pb.h", 2405, 2405)
               + base(mesh+"RadioInterface.h", 21, 24))
    code = ("#include <cmath>\n#include <cstring>\n" + headers + code
            .replace("us=2;", "us=0x12121202;")
            .replace("ERRNO_SHOULD_RELEASE", "ERRNO_SHOULD_RELEASE, ERRNO_DISABLED, ERRNO_UNKNOWN, "
                     "meshtastic_Routing_Error_BAD_REQUEST, meshtastic_Routing_Error_TOO_LARGE")
            .replace("bool isBroadcast(NodeNum n){return n==broadcast;}", base(mesh+"NodeDB.cpp", 924, 927))
            .replace("int getLastByteOfNodeNum(NodeNum n){return n&255;}", base(mesh+"NodeDB.h", 479, 479))
            .replace("uint8_t hop_limit=3;", "uint8_t hop_limit=3; bool tx_enabled=true;")
            .replace("bool want_ack=false;", """bool want_ack=false, via_mqtt=false, pki_encrypted=false;
    float rx_snr=10; int rx_rssi=-83;
    unsigned transport_mechanism=meshtastic_MeshPacket_TransportMechanism_TRANSPORT_LORA;
    struct {uint16_t size=32; uint8_t bytes[256]={3,7,42};} encrypted;""")
            .replace("bool deadlinePassedAt(uint32_t, uint32_t) {return false;}", base(mesh+"Throttle.h", 54, 59))
            .replace("uint32_t getMillis() {return 0;}", "uint32_t now; uint32_t getMillis(){return now;}\n"
                     + base("src/UptimeClock.h", 49, 59)))
    code = code.replace(base(mesh+"MeshPacketQueue.h", 6), read(mesh+"MeshPacketQueue.h").split("#include <queue>")[-1])
    code = code.replace(base(mesh+"MeshPacketQueue.cpp", 10), read(mesh+"MeshPacketQueue.cpp").split("#include <algorithm>")[-1])
    router, lib = read(mesh+"Router.cpp"), read(mesh+"RadioLibInterface.cpp")
    relay = read(mesh+"NextHopRouter.cpp")
    radio = RADIO.replace("// RADIO_FIELDS", base(mesh+"RadioInterface.h", 98, 120)
                          + base(mesh+"RadioInterface.h", 133, 134))
    radio = radio.replace("// SEEN", base(mesh+"NextHopRouter.h", 122, 122) + base(mesh+"NextHopRouter.h", 143, 148))
    radio = radio.replace("// INTERFACE_API", section(
        read(mesh+"RadioInterface.h"), "    virtual ErrorCode send(", "    /** Return TX queue status"))
    lib_header = read(mesh+"RadioLibInterface.h")
    radio = radio.replace("// TX_FIELDS", section(lib_header, "    MeshPacketQueue txQueue", "  protected:"))
    radio = radio.replace("// RADIO_API", section(lib_header, "    virtual ErrorCode send(", "    /**"))
    radio = radio.replace("// COUNTERS", section(
        read(mesh+"Router.h"), "    uint32_t rxDupe = 0", "  protected:"))
    radio = radio.replace("// ROUTER_API", section(
        read(mesh+"Router.h"), "    virtual bool relayOpaquePacket(", "    /**"))
    radio = radio.replace("// RELAY_API", section(
        read(mesh+"NextHopRouter.h"), "    bool relayOpaquePacket(", "    // Dedup helper"))
    # Feed the actual relay call at the end of the receive gate with one
    # of its two eligible verdicts. No packet authentication runs here.
    dispatch, = (s.strip() for s in router.splitlines() if s.strip().startswith("relayOpaquePacket("))
    # Compile the real send dispatch and forwarding statements. Bypass local
    # packet encoding, module policy, notification and duty cycle checks.
    return "".join([
        code, lib_header.split('#include "RadioInterface.h"')[1].split('#include "concurrency/NotifiedWorkerThread.h"')[0],
        base(mesh+"RadioInterface.h", 36, 56), base(mesh+"RadioInterface.h", 74, 74), radio,
        base(mesh+"RadioInterface.cpp", 837, 853), base(mesh+"RadioInterface.cpp", 883, 893),
        base(mesh+"RadioInterface.cpp", 929, 948), base(mesh+"RadioInterface.cpp", 1596, 1616),
        section(lib, "void RadioLibInterface::setTransmitDelay(", "void RadioLibInterface::startTransmitTimer("),
        section(lib, "void RadioLibInterface::startTransmitTimerRebroadcast(", "void RadioLibInterface::scheduleTransmitDelay"),
        section(lib, "ErrorCode RadioLibInterface::send(", "meshtastic_QueueStatus RadioLibInterface::getQueueStatus"),
        section(lib, "bool RadioLibInterface::cancelSending(", "bool RadioLibInterface::findInTxQueue("),
        section(router, "ErrorCode Router::send(", "    if (isToUs(p))"),
        section(router, "    // Never set the want_ack flag", "#if HAS_VARIABLE_HOPS"),
        section(router, "    // If we are the original transmitter, set the hop limit", "    // Position precision is an originator-only"),
        section(router, "    // Only already-encrypted frames", "ErrorCode Router::sendTransparent("),
        base(mesh+"FloodingRouter.cpp", 204, 208),
        section(relay, "#if USERPREFS_EVENT_MODE\nstatic void capEventRelayHops", "PendingPacket::PendingPacket("),
        CASES.replace("RELAY_CALL", dispatch),
    ])


VECTORS = r"""
import { broadcastStudy } from './ef_airtime.mjs';
const depth = Number(process.argv[1]);
// The tested receiver has index 2. Stock builds map to an unmodified camp
// client beyond users, enabled builds to an enrolled handheld.
const c = { firmware: 'ef27', users: depth ? 3 : 2, relay: 100, routing: true, seed: 1 };
const model = broadcastStudy(c, { minQueue: depth || 1, singleAtQueue: Number(process.argv[2]) });
const byte = n => n;
for (const wave of [1, 2, 3])
for (const a of [0, 1, 2, 3])
for (const b of [0, 1, 2, 3])
for (const size of [1, 2, 3, 4, 7, 8, 16])
for (const tag of [1, 2, 8, 12, 13]) {
  const p = { from: 1, to: -1, limit: 3 };
  const entry = { p, wave, opaque: true }, queue = [entry, ...Array(size - 1).fill({})];
  model.queued(queue, entry, 2, wave === 1 ? p.from : 8, byte, false);
  const heard = (hop, from) => model.repeat(queue, p, 2, hop ? from : p.from, hop, byte, true);
  const first = heard(a, 12);
  console.log(wave, a, b, size, tag, Number(first), Number(first || heard(b, tag)));
}
"""


CASES = r"""
Packet message() {
    Packet p;
    p.from=0x45450101;
    p.id=0x33445566;
    p.relay_node=nodeDB->getLastByteOfNodeNum(p.from);
    p.which_payload_variant=meshtastic_MeshPacket_encrypted_tag;
    return p;
}
Packet forwarded(Packet p, unsigned relay) {
    assert(p.hop_limit);
    --p.hop_limit;
    p.relay_node=relay;
    return p;
}
bool hear(NextHopRouter &r, const Packet &input, bool opaque=true) {
    enum class RoutingAuthVerdict { OPAQUE_RELAY_ONLY, SIGNATURE_MISMATCH_RELAY_ONLY };
    auto authVerdict=opaque ? RoutingAuthVerdict::OPAQUE_RELAY_ONLY : RoutingAuthVerdict::SIGNATURE_MISMATCH_RELAY_ONLY;
    const Packet *p=&input;
    const auto released=RadioTxHooks::cancelled, previous=r.txRelayCanceled;
#if EF_OPAQUE_BROADCAST_EXPERIMENT
    const auto depth=r.radio.txIngressDepth.load();
#endif
    const bool queued=r.RELAY_CALL
    assert(!suspended);
    assert(r.txRelayCanceled-previous==RadioTxHooks::cancelled-released);
#if EF_OPAQUE_BROADCAST_EXPERIMENT
    assert(depth==r.radio.txIngressDepth.load());
    assert(r.txOpaqueBroadcastCanceled==r.txRelayCanceled);
#endif
    return queued;
}
void echoes(NextHopRouter &r, const Packet &p) {
    for(auto tag:{12,13}) assert(!hear(r,forwarded(p,tag)));
}
constexpr bool active=TEST_DEPTH>0;
constexpr bool canWithdrawLone=active && TEST_DEPTH==1;

void timing(uint32_t start) {
    // A weak-SNR early forwarder, then a second after another contention
    // window. The strong listener is still waiting, even across rollover.
    NextHopRouter early,slow;
    Packet near=message(), far=near;
    far.rx_snr=-11; far.rx_rssi=-119;
    Time::now=start;
    latest=false;
    assert(hear(early,far));
    const auto fast=early.radio.delay;
    latest=true;
    assert(hear(slow,near));
    const auto last=slow.radio.delay;
    assert(fast==256 && early.radio.getTxDelayMsecWeighted(&far)==496 && last==4336);
    const auto frame=slow.radio.computeTimeOnAirMsec(sizeof(PacketHeader)+near.encrypted.size)+1;
    const auto due=Time::timerEndsAtMillis(last);
    Time::now+=fast;
    auto *inFlight=early.tx.dequeue();
    assert(inFlight);
    const auto before=RadioTxHooks::cancelled;
    for(auto tag:{12,13}) {
        if(tag==13) Time::now+=fast;
        Time::now+=frame;
        assert(!Throttle::deadlinePassedAt(Time::now,due));
        assert(!hear(slow,forwarded(near,tag)));
        assert(slow.tx.empty()==(canWithdrawLone && tag==13));
    }
    // A device that already handed its packet to the radio cannot save that TX.
    echoes(early,far);
    assert(inFlight->id==far.id && RadioTxHooks::cancelled==before+canWithdrawLone);
    packetPool.release(inFlight);
    // If only the slow listener could reach a hidden receiver beyond the
    // first two relays, losing that last copy cuts the sole path.
    assert(bool(slow.tx.getFront())==!canWithdrawLone);
}

void matrix() {
    // Exercise queue policy independently of which roles/modes are offered in
    // the app. No user records are known. Only CLIENT timing is asserted.
    unsigned rows=0, cancellations=0;
    for(int role=0;role<=meshtastic_Config_DeviceConfig_Role_CLIENT_BASE;role++)
    for(int mode=0;mode<=meshtastic_Config_DeviceConfig_RebroadcastMode_CORE_PORTNUMS_ONLY;mode++)
    for(bool dm:{false,true})
    for(unsigned channel:{0u,97u})
    for(unsigned hops:{0u,1u,2u,3u})
    for(unsigned via:{0u,2u,27u}) {
        config.device.role=role;
        config.device.rebroadcast_mode=mode;
        NextHopRouter r;
        Packet p=message();
        p.to=dm ? 0x54540103 : broadcast;
        p.channel=channel;
        p.want_ack=dm;
        p.hop_limit=hops;
        p.next_hop=via;
        if(hops<3) p.relay_node=8;
        const bool forward=role!=meshtastic_Config_DeviceConfig_Role_CLIENT_MUTE && hops && via!=27 &&
            (mode==meshtastic_Config_DeviceConfig_RebroadcastMode_ALL ||
             mode==meshtastic_Config_DeviceConfig_RebroadcastMode_ALL_SKIP_DECODING ||
             mode==meshtastic_Config_DeviceConfig_RebroadcastMode_CORE_PORTNUMS_ONLY);
        ++rows;
        assert(hear(r,p)==forward);
        if(!forward) {assert(r.tx.empty()); continue;}
        auto *queued=r.tx.getFront();
        assert(queued && queued->priority==(dm ? 70 : 64) && queued->want_ack==dm);
        assert(queued->next_hop==0 && queued->hop_limit==hops-1);
        echoes(r,p);
        const bool withdraw=canWithdrawLone && !dm && !via && role==meshtastic_Config_DeviceConfig_Role_CLIENT &&
            mode==meshtastic_Config_DeviceConfig_RebroadcastMode_ALL;
        assert(r.tx.empty()==withdraw && r.txRelayCanceled==unsigned(withdraw));
        cancellations+=withdraw;
        if(dm) {
            // Only the original recipient's matching reply may remove the DM.
            assert(!r.iface->cancelSendingTo(p.from,p.id,p.to+1));
            assert(r.iface->cancelSendingTo(p.from,p.id,p.to) && r.tx.empty());
        }
    }
    assert(rows==3744 && cancellations==(canWithdrawLone ? 6u : 0u));
    config.device.role=meshtastic_Config_DeviceConfig_Role_CLIENT;
    config.device.rebroadcast_mode=meshtastic_Config_DeviceConfig_RebroadcastMode_ALL;
    printf("  %u role/mode cases, %u broadcast withdrawals\n",rows,cancellations);
}

void identity() {
    NextHopRouter r;
    Packet p=forwarded(message(),8);
    assert(hear(r,p));
#if EF_OPAQUE_BROADCAST_EXPERIMENT
    assert(MeshPacketQueue::isTrialBroadcast(p));
    auto excluded=[](Packet x) {assert(!MeshPacketQueue::isTrialBroadcast(x));};
    Packet x=p; x.from=us; excluded(x);
    x=p; x.from=0; excluded(x);
    x=p; x.id=0; excluded(x);
    x=p; x.to=42; excluded(x);
    x=p; x.hop_start=0; excluded(x);
    x=p; x.relay_node=0; excluded(x);
    x=p; x.next_hop=19; excluded(x);
    x=p; x.encrypted.size=0; excluded(x);
    x=p; x.encrypted.size=257; excluded(x);
    x=p; x.priority=meshtastic_MeshPacket_Priority_ACK; excluded(x);
    x=p; x.which_payload_variant=meshtastic_MeshPacket_decoded_tag; excluded(x);
#endif
    // A repeated relay byte is only one observation, including collisions.
    for(auto tag:{12,12,0,1,2,8}) assert(!hear(r,forwarded(p,tag)));
    Packet q=forwarded(p,13);
    assert(!hear(r,q,false)); // non-opaque verdict
    auto invalid=[&](Packet bad){assert(!hear(r,bad) && !r.tx.empty());};
    auto bad=q; bad.channel++; invalid(bad);
    bad=q; bad.hop_start++; invalid(bad);
    bad=q; bad.hop_limit--; invalid(bad);
    bad=q; bad.encrypted.bytes[31]++; invalid(bad);
    bad=q; bad.encrypted.size--; invalid(bad);
    bad=q; bad.via_mqtt=true; invalid(bad);
    bad=q; bad.transport_mechanism=meshtastic_MeshPacket_TransportMechanism_TRANSPORT_API; invalid(bad);
    bad=q; bad.want_ack=true; invalid(bad);
    bad=q; bad.pki_encrypted=true; invalid(bad);
    bad=q; bad.priority=meshtastic_MeshPacket_Priority_ACK; invalid(bad);
    bad=q; bad.to=443; invalid(bad);
    assert(!hear(r,q) && r.tx.empty()==canWithdrawLone);

    NextHopRouter unmarked;
    assert(hear(unmarked,p,false));
    echoes(unmarked,p);
    assert(!unmarked.tx.empty());
    NextHopRouter plain;
    assert(plain.send(new Packet(p))==ERRNO_OK);
    assert(hear(plain,p)); // same (from,id) already in the queue
    echoes(plain,p);
    assert(plain.tx.getFree()==MAX_TX_QUEUE-2);
}

void pressure() {
    for(unsigned depth:{1u,2u,3u,4u,7u,8u,16u}) {
        NextHopRouter r;
        Packet p=message();
        assert(hear(r,p));
        const auto before=RadioTxHooks::cancelled;
        assert(!hear(r,forwarded(p,12)));
        auto fill=[&](unsigned n) {
            while(MAX_TX_QUEUE-r.tx.getFree()<n) {
                auto *other=new Packet(p);
                other->id+=r.tx.getFree();
                assert(r.tx.enqueue(other));
            }
        };
        fill(depth);
        assert(!hear(r,forwarded(p,12))); // hearing one relay twice is insufficient
        assert(r.tx.find(p.from,p.id));
        assert(!hear(r,forwarded(p,13)));
        const bool cancel=active && depth>=TEST_DEPTH;
        assert(RadioTxHooks::cancelled==before+cancel);
        assert(r.tx.find(p.from,p.id)==!cancel);
        if(!cancel && depth<4) {
            // Threshold is checked when the duplicate arrives. Crossing
            // it cannot itself discard the packet. The first witness stays.
            fill(4);
            assert(!hear(r,forwarded(p,12)) && r.tx.find(p.from,p.id));
            assert(!hear(r,forwarded(p,14)));
            assert(r.tx.find(p.from,p.id)==!active);
        }
        assert(RadioTxHooks::cancelled==before+active);
    }
    // Two pending broadcasts and six unrelated jobs. The first withdrawal
    // takes the queue below eight. The other entry needs two witnesses again.
    NextHopRouter r;
    Packet a=message(), b=a;
    ++b.id;
    assert(hear(r,a) && hear(r,b));
    for(unsigned i=2;i<8;i++) {
        auto *other=new Packet(a);
        other->id+=i;
        assert(r.tx.enqueue(other));
    }
    auto bad=forwarded(a,12);
    bad.encrypted.bytes[0]++;
    assert(!hear(r,bad) && !hear(r,forwarded(a,12),false));
    assert(!hear(r,forwarded(forwarded(a,12),13))); // too few hops
    assert(!r.txRelayCanceled);
    assert(!hear(r,forwarded(a,12)));
    assert(r.txRelayCanceled==unsigned(TEST_SINGLE_AT>0));
    assert(r.tx.find(a.from,a.id)==(TEST_SINGLE_AT==0));
    assert(!hear(r,forwarded(b,12)) && r.tx.find(b.from,b.id));
    assert(!hear(r,forwarded(b,13)) && r.tx.find(b.from,b.id)==!active);
    assert(r.txRelayCanceled==unsigned(TEST_SINGLE_AT>0)+active);
}

void backlog() {
    Packet p=message();
    for(unsigned intervening:{0u,31u,32u}) {
        NextHopRouter r;
        assert(hear(r,p));
        for(unsigned i=1;i<=intervening;i++) {
            auto another=p; another.id+=i;
            assert(hear(r,another)==(i<MAX_TX_QUEUE));
        }
        // A genuine origin retry protects a pending copy even after FIFO
        // turnover or if the retry itself is refused by a full queue.
        assert(hear(r,p)==(intervening==0));
        const auto free=r.tx.getFree();
        echoes(r,p);
        assert(r.tx.getFree()==free && r.tx.find(p.from,p.id));
    }
    // All four replacement paths must preserve the incoming marker, even
    // with the queue's existing late-packet priority and eviction machinery.
    Time::now=4800;
    for(unsigned kind:{0u,1u,2u,3u}) {
        NextHopRouter r;
        for(unsigned i=1;i<=MAX_TX_QUEUE;i++) {
            auto *filler=new Packet(p);
            filler->id+=i; filler->priority=10;
            if(i==MAX_TX_QUEUE && kind) {
                filler->tx_after=kind==1 ? Time::now-50 : Time::now+50;
                if(kind!=2) filler->priority=100;
            }
            assert(r.tx.enqueue(filler));
        }
        assert(hear(r,p) && r.radio.txDrop==1 && r.tx.getFront()->id==p.id);
        echoes(r,p);
        assert(r.tx.getFree()==unsigned(active) && r.tx.find(p.from,p.id)==!active);
        // A higher-priority future late packet survives. Only in that case
        // does the last normal packet go instead.
        const unsigned victim=MAX_TX_QUEUE-(kind==3);
        for(unsigned i=1;i<=MAX_TX_QUEUE;i++)
            assert(r.tx.find(p.from,p.id+i)==(i!=victim));
    }
}

void compareStudy() {
    unsigned wave,a,b,size,tag,first,expected,rows=0;
    while(scanf("%u%u%u%u%u%u%u",&wave,&a,&b,&size,&tag,&first,&expected)==7) {
        NextHopRouter r;
        auto frame=[](unsigned w,unsigned relay) {
            Packet p=message();
            p.hop_limit-=w;
            if(w) p.relay_node=relay;
            return p;
        };
        assert(hear(r,frame(wave-1,8)));
        for(unsigned i=1;i<size;i++) {
            auto *other=new Packet(message());
            other->id+=i;
            assert(r.tx.enqueue(other));
        }
        hear(r,frame(a,12));
        assert(r.txRelayCanceled==first);
        hear(r,frame(b,tag));
        assert(r.txRelayCanceled==expected);
        ++rows;
    }
    assert(rows==1680);
    printf("  PASS %u matching pairs of decisions from scripts/ef_airtime.mjs\n",rows);
}

#if EF_OPAQUE_BROADCAST_EXPERIMENT
void overlap() {
    NextHopRouter r;
    Packet p=message(), other=p;
    ++other.id;
    for(unsigned i=0;i<4;i++) {
        Packet item=p; item.id+=i;
        assert(hear(r,item));
        assert(!hear(r,forwarded(item,12)));
    }
    // Inject an overlap only during observation. A missed origin retry
    // must also protect the copy for a different message already waiting.
    ++r.radio.txIngressDepth;
    assert(!hear(r,forwarded(p,13)));
    assert(!r.iface->observeOpaqueBroadcast(other));
    assert(r.radio.staleWitnesses && !suspended);
    --r.radio.txIngressDepth;
    for(auto item:{p,other}) {
        for(auto tag:{13,14}) assert(!hear(r,forwarded(item,tag)));
        assert(!r.radio.staleWitnesses && r.tx.find(item.from,item.id));
    }
    assert(r.tx.getFree()==MAX_TX_QUEUE-4 && !r.txRelayCanceled);
    Packet fresh=p; fresh.id+=4;
    assert(hear(r,fresh));
    echoes(r,fresh);
    assert(r.txRelayCanceled==1 && !r.tx.find(fresh.from,fresh.id));
    puts("  PASS simulated send overlap, disarm and recovery");
}
#endif

int main() {
    matrix();
    timing(1000);
    timing(UINT32_MAX-500);
    identity();
    pressure();
    backlog();
    compareStudy();
#if EF_OPAQUE_BROADCAST_EXPERIMENT
    overlap();
#endif
    printf("  Late relay at queue depth 1 %s\n", canWithdrawLone ? "withdrawn" : "queued");
    puts("  PASS queue depths 1/2/3/4/7/8/16, DM, retry, identity, FIFO, eviction, backoff and rollover");
}
"""


def check(base, read, path, depth=0, single_at=0):
    flags = f"#define TEST_DEPTH {depth}\n#define TEST_SINGLE_AT {single_at}\n"
    if depth:
        flags += ("#define EF_OPAQUE_BROADCAST_EXPERIMENT 1\n"
                  "#define ARDUINO_NRF52_ADAFRUIT 1\n#define HAS_FREE_RTOS 1\n")
    if depth > 1:
        flags += f"#define EF_OPAQUE_MIN_QUEUE {depth}\n"
    label = "original" if read is base else "patch off" if not depth else f"patch on, threshold {depth}"
    if single_at:
        flags += f"#define EF_OPAQUE_SINGLE_AT_QUEUE {single_at}\n"
        label += f", one witness at {single_at}"
    print(f"Testing {label}", flush=True)
    host.compile_host(path, flags + source(base, read))
    vectors = subprocess.check_output(
        ["node", "--input-type=module", "--eval", VECTORS, str(depth), str(single_at)], cwd=host.SCRIPTS
    )
    subprocess.run([path], input=vectors, cwd=path.parent, check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ef27", type=Path)
    parser.add_argument("--patch", type=Path, default=host.SCRIPTS.parent / "experiments/ef27-airtime.patch")
    args = parser.parse_args()
    base = host.source_reader(args.ef27, host.EF27)
    print(f"EF27 {host.EF27}", flush=True)
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        exe = root / "check"
        check(base, base, exe)
        patched = candidate(base, args.ef27, args.patch.resolve(), root)
        for depth in (0, 1, 4):
            check(base, patched, exe, depth)
        check(base, patched, exe, depth=2, single_at=8)
