#!/usr/bin/env python3
"""Exercise EF27's fresh GPS callback before and after the optional position patch.

    python3 -B scripts/check_ef_position.py /path/to/ef27

Compile the real callback, smart send checks, primary/secondary dispatch and
AirTime policy from the pinned git objects. The host supplies the position,
motion, elapsed time, channel choice, meter reading and queue acceptance.
It does not simulate a GPS chip, run the periodic thread or transmit packets.
"""
import argparse
from pathlib import Path
import subprocess
import tempfile

from check_ef27_queue import EF27, compile_host, source_reader


PATCH = Path(__file__).resolve().parents[1] / "experiments" / "ef27-smart-position.patch"
POSITION = "src/modules/PositionModule.cpp"
HEADER = "src/modules/PositionModule.h"

STUBS = r"""
struct {
    struct { meshtastic_Config_DeviceConfig_Role role; } device;
    struct { bool position_broadcast_smart_enabled; } position;
} config;
struct meshtastic_PositionLite { int latitude_i, longitude_i; };
struct meshtastic_NodeInfoLite { int num = 1; };
struct {
    meshtastic_NodeInfoLite node;
    meshtastic_PositionLite latest;
    bool valid = true, available = true;
    int getNodeNum() { return node.num; }
    const meshtastic_NodeInfoLite *getMeshNode(int) { return &node; }
    bool hasValidPosition(const meshtastic_NodeInfoLite *) { return valid; }
    bool copyNodePosition(int, meshtastic_PositionLite &p) {
        p = latest;
        return available;
    }
} db;
auto *nodeDB = &db;
struct {
    unsigned refreshes = 0;
    const meshtastic_NodeInfoLite *refreshLocalMeshNode() { ++refreshes; return &db.node; }
} mesh;
auto *service = &mesh;
namespace Time {
    uint32_t stampMillis() { return 400000; }
    uint32_t skipZero(uint32_t t) { return t ? t : 1; }
}
namespace Throttle {
    bool hasElapsed(uint32_t last, uint32_t period) { return Time::stampMillis() - last >= period; }
}
constexpr int meshtastic_PortNum_POSITION_APP = 3, NODENUM_BROADCAST = -1;
struct {
    unsigned stamps = 0;
    void setLastSentToMesh(int) { ++stamps; }
} history;
auto *transmitHistory = &history;
struct PositionModule {
    unsigned attempts = 0, secondaryChecks = 0;
    uint32_t lastGpsSend = 100000, minimumTimeThreshold = 300000;
    int currentGeneration = 1, radioGeneration = 1;
    int lastGpsLatitude = 0, lastGpsLongitude = 0;
    bool sharing = true, sharingOffAnnounced = false, moved = true, accepted = true;
    bool findPositionChannel(uint8_t &index) { index = 1; return sharing; }
    bool findBestPositionChannel(uint8_t &index) { return findPositionChannel(index); }
    SmartPosition getDistanceTraveledSinceLastSend(const meshtastic_PositionLite &) { return {0, 0, moved}; }
    bool sendOurPosition(int, bool, uint8_t) { ++attempts; return accepted; }
    void sendSecondaryPositions(uint8_t) { ++secondaryChecks; }
    bool sendOurPosition();
    bool positionSharingEnabled(bool);
    // SMART_DECLARATION
    void handleNewPosition();
};
"""

CASES = r"""
int main() {
    unsigned checks = 0;
    for (int role = 0; role <= meshtastic_Config_DeviceConfig_Role_CLIENT_BASE; ++role)
    for (bool smart : {false, true})
    for (float pct : {0.f, 24.99f, 25.f, 39.99f, 40.f, 90.f})
    for (int failure = 0; failure <= 6; ++failure) {
        PositionModule m;
        config.device.role = static_cast<meshtastic_Config_DeviceConfig_Role>(role);
        config.position.position_broadcast_smart_enabled = smart;
        meter.w.reading = pct;
        meter.locks = warnings = 0;
        db.latest = {11, 22};
        db.valid = failure != 1;
        db.available = failure != 2;
        m.sharing = failure != 3;
        m.moved = failure != 4;
        if (failure == 5) ++m.lastGpsSend; // one ms early
        m.accepted = failure != 6;
        const auto before = m.lastGpsSend;
        history.stamps = mesh.refreshes = 0;
        m.handleNewPosition();

        const bool tracker = role == meshtastic_Config_DeviceConfig_Role_TRACKER ||
                             role == meshtastic_Config_DeviceConfig_Role_TAK_TRACKER;
        const bool allowed = !expectGate || (smart && pct < (tracker ? 40 : 25));
        const bool sent = allowed && failure == 0;
        const bool checked = expectGate && smart && (failure == 0 || failure == 6);
        assert(meter.locks == checked && warnings == (checked && !allowed));
        assert(mesh.refreshes == 1);
        assert(m.attempts == (allowed && (failure == 0 || failure == 6)));
        assert(m.secondaryChecks == sent && history.stamps == sent);
        assert(m.lastGpsSend == (sent ? Time::stampMillis() : before));
        assert(m.lastGpsLatitude == (sent ? 11 : 0) && m.lastGpsLongitude == (sent ? 22 : 0));

        // An eligible fix can still send after a veto or rejection. An
        // accepted one must not send again on another immediate callback.
        if (failure == 0 || failure == 6) {
            meter.w.reading = 0;
            config.position.position_broadcast_smart_enabled = m.accepted = true;
            db.latest = {33, 44};
            m.handleNewPosition();
            assert(m.secondaryChecks == 1 && history.stamps == 1);
            assert(m.lastGpsLatitude == (sent ? 11 : 33) && m.lastGpsLongitude == (sent ? 22 : 44));
            assert(meter.locks == unsigned(checked) + unsigned(expectGate && !sent));
        }
        ++checks;
    }
    // runOnce() gates the scheduled path before calling this helper. No
    // second lock or warning here, even if the meter has changed meanwhile.
    PositionModule scheduled;
    meter.w.reading = 90;
    meter.locks = warnings = 0;
    scheduled.trySmartBroadcast({55, 66}, Time::stampMillis());
    assert(!meter.locks && !warnings && scheduled.attempts == 1);
    assert(scheduled.lastGpsLatitude == 55 && scheduled.lastGpsLongitude == 66);
    printf("PASS %u callback cases + scheduled helper\n", checks);
}
"""


def fixture(read):
    return (
        "#include <cassert>\n#include <cstdint>\n#include <cstdio>\n#include <initializer_list>\n"
        "unsigned warnings;\n#define LOG_WARN(...) ++warnings\n"
        "#define LOG_INFO(...)\n#define LOG_DEBUG(...)\n#define LOG_DEBUG_GPS(...)\n"
        "#define USERPREFS_EF_POSITION_ALL_CHANNELS 1\n"
        + read("src/mesh/generated/meshtastic/config.pb.h", 16, 75)
        + read(HEADER, 153, 157)
        + "struct AirTime {\n"
        + read("src/airtime.h", 250, 251)
        + """
    unsigned locks;
    struct Held { explicit Held(AirTime *owner) { ++owner->locks; } };
    struct { float reading; float channelUtilizationPercent(Held &) { return reading; } } w;
    bool isTxAllowedChannelUtil(bool);
} meter;
auto *airTime = &meter;
"""
        + read("src/airtime.cpp", 334, 347)
        + STUBS
        + read(POSITION, 377, 402)
        + read(POSITION, 823, 836)
    )


def check(repo):
    read = source_reader(repo, EF27)
    base = fixture(read)
    with tempfile.TemporaryDirectory() as tmp:
        target = Path(tmp) / POSITION
        target.parent.mkdir(parents=True)
        target.write_text(read(POSITION))
        (Path(tmp) / HEADER).write_text(read(HEADER))
        subprocess.run(["git", "apply", "--no-index", PATCH], cwd=tmp, check=True)

        def changed(path, original):
            patched = (Path(tmp) / path).read_text()
            prefix, suffix = read(path).split(original)
            if not patched.startswith(prefix) or not patched.endswith(suffix):
                raise ValueError(f"Patch changes code outside the Smart helper or callback in {path}")
            return patched[len(prefix):-len(suffix)]

        declaration = read(HEADER, 124, 124)
        methods = read(POSITION, 837, 877)
        stock = base.replace("// SMART_DECLARATION", declaration) + methods
        trial = base.replace("// SMART_DECLARATION", changed(HEADER, declaration)) + changed(POSITION, methods)
        for name, event, flag, source, expected in [
            ("reference", 1, None, stock, False),
            ("unset", 1, None, trial, False),
            ("disabled", 1, 0, trial, False),
            ("non-event", 0, 1, trial, False),
            ("enabled", 1, 1, trial, True),
        ]:
            defines = f"#define USERPREFS_EVENT_MODE {event}\nconstexpr bool expectGate = {int(expected)};\n"
            if flag is not None:
                defines += f"#define USERPREFS_EF_GATE_SMART_POSITION {flag}\n"
            exe = Path(tmp) / name
            print(f"{EF27[:7]} {name}", end=" ", flush=True)
            compile_host(exe, defines + source + CASES)
            subprocess.run([exe], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ef27", type=Path)
    check(parser.parse_args().ef27)
