// What was answered as done and may still be undone: a watch that goes on after the answer. A call that needs a longer look than its
// effect takes to show answers at once and leaves one of these behind; when the conditions stop holding, every client is told with its
// next answer (lateNotice), and when they held to the end nothing is said.
//
// late.stars says how long ago the player's last stars ended. Just after a police visit has ended the game takes new stars away again
// within a second, and only then does law.setWanted have to wait and see.
#include <algorithm>
#include <cmath>
#include <list>

#include "../runtime/runtime.h"
#include "builds/b1794606036.h"  // the player's ped

namespace ks {
namespace {

constexpr const char* kProv = "engine.late";
constexpr uint64_t kNatGetPlayerWantedLevel = 0xF6740262543ACD06ull;  // GET_PLAYER_WANTED_LEVEL
constexpr size_t kMost = 32;
constexpr double kMostMs = 10000;

struct Late { std::string key, text; Json req; double until; };
std::list<Late> g_late;
struct Fall { Ent e; Vec3 at; double until; };
std::list<Fall> g_falls;
constexpr float kFellM = 3.0f, kNearM = 15.0f;  // so far down is a fall; further off to the side it went or was put elsewhere
double g_starsAt = -1;   // when the player was last seen with stars
double g_nextStars = 0;
bool g_starsKnown = false;

bool where(Ent e, Vec3& p) {
    const uint64_t a[3] = {e.a, e.b, 0};
    return callVec3(b1794606036::nat::kGetEntityCoords, a, 3, &p);
}

Json opWatch(const Json& req, int, uint64_t, std::string& err) {
    const std::string key = req.str("key"), text = req.str("text");
    if (key.empty()) { err = "late.watch: \"key\" names what is watched: a new watch with it takes the place of the old one, and without conds it only ends it"; return {}; }
    const size_t before = g_late.size();
    g_late.remove_if([&](const Late& l) { return l.key == key; });
    const bool ended = g_late.size() < before;
    if (!req.has("conds")) return envelope("verified", kProv, key, Json::object().set("ended", ended));
    if (text.empty()) { err = "late.watch: \"text\" is what is told when it does not last"; return {}; }
    int missing = -1;
    if (!condsHold(req, missing, err)) return {};
    if (missing >= 0) return envelope("failed", kProv, key, Json::object().set("missing", missing), {}, {}, "it does not hold now");
    if (g_late.size() >= kMost) return envelope("refused", kProv, key, {}, {}, {}, "too many watches at once");
    const double ms = std::max(50.0, std::min(kMostMs, req.num("ms", 1000)));
    g_late.push_back({key, text, req, nowMs() + ms});
    return envelope("verified", kProv, key, Json::object().set("watchingMs", ms));
}

Json opStars(const Json&, int, uint64_t, std::string&) {
    return envelope(g_starsKnown ? "verified" : "unsupported", kProv, "", Json::object().set("endedMsAgo", g_starsAt < 0 ? Json() : Json(std::floor(nowMs() - g_starsAt))),
                    Json::object().set("method", "GET_PLAYER_WANTED_LEVEL ten times a second"), {}, g_starsKnown ? "" : "the player's stars could not be read");
}

void tick(double) {
    const double now = nowMs();
    if (now >= g_nextStars) {
        g_nextStars = now + 100;
        Ent me{};
        int64_t stars = 0;
        if (callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &me) && me.valid()) {
            const uint64_t a[2] = {me.a, me.b};
            g_starsKnown = callInt(kNatGetPlayerWantedLevel, a, 2, &stars);
            if (g_starsKnown && stars > 0) g_starsAt = now;
        }
    }
    for (auto it = g_falls.begin(); it != g_falls.end();) {
        Vec3 p{};
        const bool read = entityExists(it->e) && where(it->e, p), close = read && std::hypot(p.x - it->at.x, p.y - it->at.y) < kNearM;
        const bool fell = close && p.z < it->at.z - kFellM;
        if (fell) {
            char text[260];
            snprintf(text, sizeof text, "%s stood at [%.1f, %.1f, %.1f] when the teleport answered, and fell from there right after: it was at [%.1f, %.1f, %.1f] and falling. Look where it is now, and teleport again.",
                     ledgerIdOf(it->e).c_str(), it->at.x, it->at.y, it->at.z, p.x, p.y, p.z);
            lateNotice(text);
        }
        if (fell || !close || now >= it->until) it = g_falls.erase(it);
        else ++it;
    }
    for (auto it = g_late.begin(); it != g_late.end();) {
        int missing = -1;
        std::string err;
        const bool read = condsHold(it->req, missing, err);
        if (read && missing >= 0) lateNotice(it->text);
        if (!read || missing >= 0 || now >= it->until) it = g_late.erase(it);
        else ++it;
    }
}

const OpModule kLate{kProv, nullptr, {
    {"late.watch", opWatch, "key: its name; conds: 1 to 16 conditions that hold now; ms: how long (1000, at most 10000); text: what to tell when one stops holding | key alone ends it", "every condition in every frame", false},
    {"late.stars", opStars, "", "read only: ms since the player last had stars", false},
}, OpHooks{tick, nullptr, [] { g_late.clear(); g_falls.clear(); }}};

}  // namespace

void lateFall(Ent e, Vec3 at, double ms) {
    g_falls.remove_if([&](const Fall& f) { return f.e.a == e.a && f.e.b == e.b; });
    if (ms > 0 && g_falls.size() < kMost) g_falls.push_back({e, at, nowMs() + ms});
}

}  // namespace ks
