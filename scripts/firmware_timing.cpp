// Host template for check_ef27_queue.py. The script inserts source from
// the pinned revision at the marked lines. US settings, explicit header,
// payload CRC and known encoded lengths. No SPI or radio state simulation.
#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
using std::max;
using NodeNum = uint32_t;
using PacketId = uint32_t;
// MODEMS
using Preset = meshtastic_Config_LoRaConfig_ModemPreset;
static_assert(sizeof(PacketHeader)==MESHTASTIC_HEADER_LENGTH);
struct DataRate { struct {uint8_t spreadingFactor; float bandwidth; uint8_t codingRate;} lora; };
struct PacketConfig { struct {uint16_t preambleLength; bool implicitHeader, crcEnabled, ldrOptimize;} lora; };
// LR_TIMING

struct {
    struct {
        bool use_preset = true;
        Preset modem_preset;
        uint8_t spread_factor, bandwidth;
    } lora;
} config;
uint32_t pow_of_2(unsigned n) {return 1u << n;}
float bwCodeToKHz(uint8_t) {assert(false); return 0;}
uint8_t clampSpreadFactor(uint8_t sf) {assert(sf>=7 && sf<=12); return sf;}
float clampBandwidthKHz(float bw) {assert(bw>=125 && bw<=500); return bw;}
// INTERVAL_SCALING

// Arduino integer map. Feed a fixed meter value and already encoded size
// into getRetransmissionMsec instead of reproducing protobuf encoding.
long map(long x,long lo,long hi,long outLo,long outHi) {
    return (x-lo)*(outHi-outLo)/(hi-lo)+outLo;
}
struct { bool wideLora=false; } region;
auto *myRegion=&region;
struct {float pct; float channelUtilizationPercent() const {return pct;}} meter;
auto *airTime=&meter;
constexpr int meshtastic_MeshPacket_decoded_tag=1;
struct meshtastic_MeshPacket {
    int which_payload_variant = meshtastic_MeshPacket_decoded_tag;
    unsigned decoded;
    struct {size_t size=0;} encrypted;
};
unsigned pb_encode_to_bytes(void *, size_t, const void *, const unsigned *n) {return *n;}
char bytes[MAX_LORA_PAYLOAD_LEN], meshtastic_Data_msg;

struct RadioInterface {
    // RADIO_DEFAULTS
    uint32_t computeSlotTimeMsec();
    uint8_t getCadSymbolCount() const;
    uint32_t computeTimeOnAirMsec(uint32_t pl) const;
    uint32_t getRetransmissionMsec(const meshtastic_MeshPacket *p);
    uint32_t getPacketTime(uint32_t n) const {
#ifdef CHECK_LR
        return lrMicros({{sf,bw,cr}},{{preambleLength,false,true,(1<<sf)/bw>=16}},n)/1000;
#else
        return computeTimeOnAirMsec(n);
#endif
    }
};
// RADIO_METHODS

Preset lookup(const char *label) {
#define MATCH(id) if (std::strcmp(label, #id)==0) return PRESET(id)
    MATCH(SHORT_TURBO); MATCH(SHORT_FAST); MATCH(SHORT_SLOW);
    MATCH(MEDIUM_TURBO); MATCH(MEDIUM_FAST); MATCH(MEDIUM_SLOW);
    MATCH(LONG_TURBO); MATCH(LONG_FAST); MATCH(LONG_MODERATE); MATCH(LONG_SLOW);
#undef MATCH
    assert(false && "unknown preset");
    return PRESET(LONG_FAST);
}

int main() {
    char label[32];
    unsigned sf,bw,cr,slot,count=0;
    while (scanf("%31s",label)==1) {
        assert(scanf("%u%u%u%u",&sf,&bw,&cr,&slot)==4);
        config.lora.modem_preset=lookup(label);
        RadioInterface radio;
        modemPresetToParams(config.lora.modem_preset,false,radio.bw,radio.sf,radio.cr);
        radio.slotTimeMsec=radio.computeSlotTimeMsec();
        assert(radio.bw==bw && radio.sf==sf && radio.cr==cr);
        assert(radio.slotTimeMsec==slot && radio.preambleLength==radio.preambleLengthDefault);
        for (unsigned online : {0,40,41,80,120}) {
            double scale;
            assert(scanf("%lf",&scale)==1);
            assert(std::abs(congestionScalingCoefficient(online)-scale) < 1e-5);
        }
        for (unsigned n=sizeof(PacketHeader); n<=MAX_LORA_PAYLOAD_LEN; ++n) {
            unsigned micros;
            assert(scanf("%u",&micros)==1);
            if (radio.computeTimeOnAirMsec(n)!=micros/1000) {
                fprintf(stderr,"%s %u bytes: %u firmware ms vs %u simulated us\n",
                        label,n,radio.computeTimeOnAirMsec(n),micros);
                return 1;
            }
#ifdef CHECK_LR
            const auto real=lrMicros({{radio.sf,radio.bw,radio.cr}},
                                     {{radio.preambleLength,false,true,(1<<sf)/radio.bw>=16}},n);
            assert(real==micros);
#endif
        }
        for (unsigned trial=0; trial<80; trial++) {
            meshtastic_MeshPacket p;
            unsigned delay;
            assert(scanf("%u%f%u",&p.decoded,&meter.pct,&delay)==3);
            assert(radio.getRetransmissionMsec(&p)==delay);
        }
        count++;
    }
    assert(count==10);
    puts("PASS 10 presets and slot lengths, 50 interval multipliers, 2400 airtime values, 800 retry timers");
#ifdef CHECK_LR
    puts("PASS 2400 matching LR11x0/LR2021 RadioLib airtimes to the microsecond");
#endif
}
