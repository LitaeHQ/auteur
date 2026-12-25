// Auteur - The game's particle effects: smoke, sparks, steam, fireworks, banknotes in the air, and 2,800 more.
//
// An effect belongs to an asset (a file of effects) that has to be loaded first. There are two kinds. One goes on until it
// is stopped: its start gives a handle, by which it is asked for, stopped and removed. The other is over by itself (a burst,
// a puff): the first start makes nothing of it, a second native does. Which kind an effect is, only trying tells. Every
// effect has an end here: its seconds, fx.stop, or the addon's unloading. What stopped fades by itself: neither stopping
// nor removing its handle takes away what is already in the air. Clearing the place it comes from does, for a burst too,
// which has no handle. An asset is let go when nothing of it is left.
#include "engine/builds/b1794606036.h"
#include "engine/perception.h"
#include "runtime/runtime.h"

#include <algorithm>
#include <cmath>
#include <map>

namespace ks {
namespace {

constexpr uint64_t kNatRequest = 0x43F2B1700D4DCAC4ull;    // REQUEST_NAMED_PTFX_ASSET(asset)
constexpr uint64_t kNatLoaded = 0x6EC70A299A448D0Dull;     // HAS_NAMED_PTFX_ASSET_LOADED(asset)
constexpr uint64_t kNatLetGo = 0x61E37E5D0DF7997Dull;      // REMOVE_NAMED_PTFX_ASSET(asset)
constexpr uint64_t kNatUse = 0x3DCB22ED5EF24F80ull;        // USE_PARTICLE_FX_ASSET(asset): for the next start
constexpr uint64_t kNatAt = 0x98DF1D7AC33CD18Cull;         // _START_PTFX_LOOPED_AT_COORD(effect, pos, rot, scale, x, y, z, true, 0) -> handle
constexpr uint64_t kNatOn = 0x5841BD5608DDAE5Full;         // _START_PTFX_LOOPED_ON_ENTITY(effect, entity, offset, rot, scale, x, y, z, true, 0)
constexpr uint64_t kNatOnBone = 0x4F8D9BFB6F7973B3ull;     // _START_PTFX_LOOPED_ON_ENTITY_BONE(effect, entity, bone, offset, rot, scale, ...)
constexpr uint64_t kNatBurstAt = 0xAEF262DAD70A4BA1ull;     // _TRIGGER_PARTICLE_FX_NON_LOOPED_AT_COORD, the cells of kNatAt -> made
constexpr uint64_t kNatBurstOn = 0xECCBF9DEA3198DF7ull;     // _START_PARTICLE_FX_NON_LOOPED_ON_ENTITY
constexpr uint64_t kNatBurstOnBone = 0x57CE79C1E5D77DA6ull; // _START_PARTICLE_FX_NON_LOOPED_ON_ENTITY_BONE
constexpr uint64_t kNatBurstColour = 0x9A885CA49F47A412ull; // SET_PARTICLE_FX_NON_LOOPED_COLOUR(r, g, b): for the next one
constexpr uint64_t kNatBurstAlpha = 0x58FD9315175CA6C7ull;  // SET_PARTICLE_FX_NON_LOOPED_ALPHA(alpha)
constexpr uint64_t kNatExists = 0x9E1770D5622A500Aull;     // DOES_PARTICLE_FX_LOOPED_EXIST(handle)
constexpr uint64_t kNatStop = 0xF774ECC4DD68F0C5ull;       // STOP_PARTICLE_FX_LOOPED(handle, false)
constexpr uint64_t kNatRemove = 0x863676D6BA6A670Aull;     // REMOVE_PARTICLE_FX(handle, false)
constexpr uint64_t kNatClearAt = 0x359DC497784A6FA1ull;    // REMOVE_PARTICLE_FX_IN_RANGE(pos, metres): by where an effect comes from
constexpr uint64_t kNatBonePos = 0xCB97E35A7D305AF1ull;    // GET_WORLD_POSITION_OF_ENTITY_BONE(entity, bone)
constexpr uint64_t kNatColour = 0x9E39EF33DC678603ull;     // SET_PARTICLE_FX_LOOPED_COLOUR(handle, r, g, b, false)
constexpr uint64_t kNatAlpha = 0xDCB08FAB77879189ull;      // SET_PARTICLE_FX_LOOPED_ALPHA(handle, alpha)

constexpr size_t kMaxEffects = 48;
constexpr double kFadeMs = 6000;  // what stopped keeps its last smoke this long

double r2(double v) { return std::round(v * 100.0) / 100.0; }

struct Fx {
    int id = 0;
    std::string name;
    uint32_t asset = 0, effect = 0;
    bool onEntity = false;
    Ent ent{};
    int bone = -1;
    Vec3 at{}, rot{};
    float scale = 1;
    double seconds = 6, every = 0;     // every > 0: a short effect again after that many seconds
    bool haveColour = false;
    float r = 1, g = 1, b = 1, alpha = -1;
    bool burst = false;  // over by itself: made once, or again every few seconds
    int64_t handle = 0;
    Vec3 from{};         // where it last started, in the world
    double startedMs = 0, againMs = 0, stoppedMs = 0, endedMs = 0;
    int times = 0;
};
std::map<int, Fx> g_fx;
int g_next = 1;
std::map<uint32_t, bool> g_assets;  // asked for by this addon

bool loaded(uint32_t asset) {
    const uint64_t a[1] = {asset};
    bool yes = false;
    return callBool(kNatLoaded, a, 1, &yes) && yes;
}
bool alive(int64_t handle) {
    const uint64_t a[1] = {uint64_t(handle)};
    bool yes = false;
    return handle && callBool(kNatExists, a, 1, &yes) && yes;
}
void stopHandle(int64_t h) { const uint64_t a[2] = {uint64_t(h), 0}; if (h) callVoid(kNatStop, a, 2); }
void removeHandle(int64_t h) { const uint64_t a[2] = {uint64_t(h), 0}; if (h) callVoid(kNatRemove, a, 2); }

// Where the effect comes from now: its point, or that offset or bone of its entity.
Vec3 originOf(const Fx& f) {
    if (!f.onEntity) return f.at;
    Vec3 p{};
    if (f.bone >= 0) {
        const uint64_t a[3] = {f.ent.a, f.ent.b, uint64_t(uint32_t(f.bone))};
        return callVec3(kNatBonePos, a, 3, &p) ? p : f.from;
    }
    uint64_t p0 = 0, p1 = 0;
    packVec3(f.at, p0, p1);
    const uint64_t a[4] = {f.ent.a, f.ent.b, p0, p1};
    return callVec3(b1794606036::nat::kGetOffsetFromEntityInWorldCoords, a, 4, &p) ? p : f.from;
}
void clearAt(Vec3 p, float metres) {
    uint64_t p0 = 0, p1 = 0;
    packVec3(p, p0, p1);
    const uint64_t a[3] = {p0, p1, fCell(metres)};
    callVoid(kNatClearAt, a, 3);
}
// Takes the effect away with all that is in the air of it. The radius is about where effects come from, not how far they
// reach, so it stays small: the game's own effects next to it are left alone.
void takeAway(const Fx& f) {
    stopHandle(f.handle);
    removeHandle(f.handle);
    const bool there = !f.onEntity || entityExists(f.ent);
    const float offset = f.bone >= 0 ? std::sqrt(f.at.x * f.at.x + f.at.y * f.at.y + f.at.z * f.at.z) : 0.0f;
    if (there) clearAt(originOf(f), (f.onEntity ? 0.6f : 0.3f) + offset);
    if (f.onEntity && f.burst) clearAt(f.from, 0.6f + offset);  // a burst stays where it was made
}

// The cells both kinds of start take: effect, [entity, [bone]], place or offset, rotation, scale, and the flags.
bool startWith(const Fx& f, bool burst, int64_t& result) {
    const uint64_t use[1] = {f.asset};
    if (!callVoid(kNatUse, use, 1)) return false;
    if (burst && f.haveColour) {
        const uint64_t a[3] = {fCell(f.r), fCell(f.g), fCell(f.b)};
        callVoid(kNatBurstColour, a, 3);
    }
    if (burst && f.alpha >= 0) {
        const uint64_t a[1] = {fCell(f.alpha)};
        callVoid(kNatBurstAlpha, a, 1);
    }
    uint64_t p0 = 0, p1 = 0, q0 = 0, q1 = 0;
    packVec3(f.at, p0, p1);
    packVec3(f.rot, q0, q1);
    result = 0;
    if (f.onEntity && f.bone >= 0) {
        const uint64_t a[14] = {f.effect, f.ent.a, f.ent.b, uint64_t(uint32_t(f.bone)), p0, p1, q0, q1, fCell(f.scale), 0, 0, 0, 1, 0};
        return callInt(burst ? kNatBurstOnBone : kNatOnBone, a, 14, &result);
    }
    if (f.onEntity) {
        const uint64_t a[13] = {f.effect, f.ent.a, f.ent.b, p0, p1, q0, q1, fCell(f.scale), 0, 0, 0, 1, 0};
        return callInt(burst ? kNatBurstOn : kNatOn, a, 13, &result);
    }
    const uint64_t a[11] = {f.effect, p0, p1, q0, q1, fCell(f.scale), 0, 0, 0, 1, 0};
    return callInt(burst ? kNatBurstAt : kNatAt, a, 11, &result);
}

bool startOne(Fx& f) {
    int64_t r = 0;
    f.from = originOf(f);
    if (!f.burst) {
        f.handle = startWith(f, false, r) ? int64_t(int32_t(r)) : 0;
        if (!f.handle) f.burst = true;
    }
    if (f.burst) {
        if (!startWith(f, true, r)) return false;  // its answer is 0 for a burst that shows, too
        ++f.times;
        return true;
    }
    if (f.haveColour) {
        const uint64_t a[5] = {uint64_t(f.handle), fCell(f.r), fCell(f.g), fCell(f.b), 0};
        callVoid(kNatColour, a, 5);
    }
    if (f.alpha >= 0) {
        const uint64_t a[2] = {uint64_t(f.handle), fCell(f.alpha)};
        callVoid(kNatAlpha, a, 2);
    }
    ++f.times;
    return true;
}

Json fxJson(const Fx& f) {
    const double now = nowMs();
    Json j = Json::object().set("fx", f.id).set("effect", f.name).set("playing", f.stoppedMs == 0 && f.endedMs == 0).set("times", f.times).set("forS", r2(((f.endedMs ? f.endedMs : f.stoppedMs ? f.stoppedMs : now) - f.startedMs) / 1000));
    if (f.onEntity) j.set("entity", entStr(f.ent));
    else j.set("at", vec3Json(f.at));
    if (f.seconds > 0) j.set("seconds", r2(f.seconds));
    j.set("kind", f.burst ? "burst" : "lasting");
    if (f.burst && f.every > 0) j.set("every", r2(f.every));
    return j;
}

bool available(std::string* why) {
    if (hasNative(kNatRequest) && hasNative(kNatAt) && hasNative(kNatExists) && !simAdapter()) return true;
    if (why) *why = simAdapter() ? "the simulator has no particle effects" : "this game build has no particle effect natives";
    return false;
}

// { asset, effect: hashes; name; at | entity [bone, offset]; rot, scale, seconds (0: until fx.stop), every, colour: [r,g,b] 0..1, alpha }
Json opStart(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Fx f;
    f.asset = uint32_t(std::strtoul(req.str("asset").c_str(), nullptr, 16));
    f.effect = uint32_t(std::strtoul(req.str("effect").c_str(), nullptr, 16));
    f.name = req.str("name", req.str("effect").c_str());
    if (!f.asset || !f.effect) { err = "fx.start: asset and effect are 32-bit hashes, \"0x...\""; return {}; }
    if (req.has("entity")) {
        if (!parseReqEnt(req, "entity", f.ent, err)) return {};
        f.onEntity = true;
        f.bone = int(req.num("bone", -1));
        if (req.has("offset") && !parseReqVec3(req, "offset", f.at, err)) return {};
    } else if (!parseReqVec3(req, "at", f.at, err)) {
        return {};
    }
    if (req.has("rot") && !parseReqVec3(req, "rot", f.rot, err)) return {};
    f.scale = float(req.num("scale", 1));
    f.seconds = req.num("seconds", 6);
    f.every = req.num("every", 0);
    f.alpha = float(req.num("alpha", -1));
    if (!(f.scale > 0 && f.scale <= 50) || !(f.seconds >= 0 && f.seconds <= 3600) || !(f.every == 0 || (f.every >= 0.05 && f.every <= 600))) { err = "fx.start: scale is 0 to 50, seconds 0 to 3600 (0: until fx.stop), every 0.05 to 600 s"; return {}; }
    if (const Json* c = req.get("colour"); c && c->isArr() && c->a.size() >= 3) f.haveColour = true, f.r = float(c->a[0].n), f.g = float(c->a[1].n), f.b = float(c->a[2].n);
    size_t playing = 0;
    for (const auto& e : g_fx) playing += !e.second.stoppedMs && !e.second.endedMs;
    if (playing >= kMaxEffects) { err = "fx.start: " + std::to_string(kMaxEffects) + " effects are playing already: fx.stop() some first"; return {}; }
    f.id = g_next++;
    const uint64_t ask[1] = {f.asset};
    if (!callVoid(kNatRequest, ask, 1)) { err = "fx.start: the game refused the asset"; return {}; }
    g_assets[f.asset] = true;

    AsyncOp op;
    op.op = "fx.start";
    op.provider = "engine.effects";
    op.connId = connId;
    op.connGen = connGen;
    const double t0 = nowMs();
    op.step = [f, t0](AsyncOp& self, double now) mutable {
        if (!loaded(f.asset)) {
            if (now - t0 < 6000) return false;
            return finishOperation(self, envelope("failed", "engine.effects", "", Json::object().set("effect", f.name), Json(), {}, "the effect's file did not load within 6 s"));
        }
        if (f.onEntity && !entityExists(f.ent)) return finishOperation(self, envelope("failed", "engine.effects", "", Json::object().set("effect", f.name), Json(), {}, "the entity is gone"));
        f.startedMs = now;
        if (!startOne(f)) return finishOperation(self, envelope("failed", "engine.effects", "", Json::object().set("effect", f.name), Json(), {}, "the game made no effect of that name there"));
        g_fx[f.id] = f;
        return finishOperation(self, envelope("verified", "engine.effects", std::to_string(f.id), fxJson(f).set("loadedMs", r2(now - t0)), Json::object().set("method", "the game gave the effect a handle")));
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(op)));
}

// Which one, or "all". Effects of other clients count among all of them, so a number that got lost is refused.
bool judgeStop(const Json& req, std::string& err) {
    const Json* fx = req.get("fx");
    if (!fx) {
        if (req.boolean("all", false)) return true;
        err = "fx.stop: fx is the number fx.start gave, or all: true";
        return false;
    }
    if (fx->isNum() && fx->n >= 1 && fx->n < 2147483647.0 && fx->n == std::floor(fx->n)) return true;
    std::string on;
    for (const auto& e : g_fx) on += (on.empty() ? "" : ", ") + std::to_string(e.first);
    err = "fx.stop: fx is the number fx.start gave, not " + fx->dump().substr(0, 80) + " (" + (on.empty() ? "none is playing" : "there are " + on) + "); all: true stops every effect";
    return false;
}

// { fx: id } or { all: true }. now: true takes away what is still in the air too.
Json opStop(const Json& req, int, uint64_t, std::string& err) {
    const int id = int(req.num("fx", 0));
    const bool now = req.boolean("now", false);
    if (id && !g_fx.count(id)) {
        if (id > 0 && id < g_next) return envelope("verified", "engine.effects", "", Json::object().set("stopped", 0).set("over", true), Json::object().set("method", "it was over already"));
        err = "fx.stop: there is no effect " + std::to_string(id) + " (fx.playing lists them)";
        return {};
    }
    int stopped = 0, still = 0;
    for (auto it = g_fx.begin(); it != g_fx.end();) {
        Fx& f = it->second;
        if (id && it->first != id) { ++it; continue; }
        stopped += !f.stoppedMs && !f.endedMs;
        if (now) takeAway(f);
        else stopHandle(f.handle);
        still += alive(f.handle);
        if (now && !alive(f.handle)) { it = g_fx.erase(it); continue; }
        if (!f.stoppedMs) f.stoppedMs = nowMs();
        ++it;
    }
    return envelope(still ? "partial" : "verified", "engine.effects", "", Json::object().set("stopped", stopped), Json::object().set("method", "the game no longer knows their handles"), {},
                    still ? std::to_string(still) + " of them the game still plays" : "");
}

Json opList(const Json&, int, uint64_t, std::string&) {
    Json l = Json::array();
    for (const auto& e : g_fx) l.push(fxJson(e.second));
    return envelope("verified", "engine.effects", "", Json::object().set("effects", std::move(l)));
}

void tick(double) {
    if (g_fx.empty() && g_assets.empty()) return;
    static double last = 0;
    const double now = nowMs();
    if (now - last < 50) return;
    last = now;
    for (auto it = g_fx.begin(); it != g_fx.end();) {
        Fx& f = it->second;
        const bool on = !f.stoppedMs && !f.endedMs;
        if (on && f.seconds > 0 && now - f.startedMs >= f.seconds * 1000) {
            stopHandle(f.handle);
            f.stoppedMs = now;
        } else if (on && f.burst) {
            if (f.every <= 0) f.endedMs = now;
            else if (!f.againMs) f.againMs = f.startedMs + f.every * 1000;
            else if (now >= f.againMs) f.againMs = now + f.every * 1000, startOne(f);
        } else if (on && !alive(f.handle)) {
            f.endedMs = now;  // its entity is gone, or the game took it away
        }
        const double since = f.endedMs ? f.endedMs : f.stoppedMs;
        if (since && (now - since > kFadeMs)) {
            if (f.stoppedMs) removeHandle(f.handle);
            it = g_fx.erase(it);
        } else {
            ++it;
        }
    }
    static double empty = 0;
    if (!g_fx.empty()) { empty = 0; return; }
    if (!empty) empty = now;
    if (now - empty < 20000) return;  // kept for a while: the next effect often comes from the same file
    empty = 0;
    for (const auto& a : g_assets) {
        const uint64_t c[1] = {a.first};
        callVoid(kNatLetGo, c, 1);
    }
    g_assets.clear();
}

void shutdown() {
    for (auto& e : g_fx) stopHandle(e.second.handle), removeHandle(e.second.handle);
    g_fx.clear();
    for (const auto& a : g_assets) {
        const uint64_t c[1] = {a.first};
        callVoid(kNatLetGo, c, 1);
    }
    g_assets.clear();
}

const OpModule kEffects{"engine.effects", available, {
    {"fx.start", opStart, "asset, effect: '0x...'; name?; at: [x,y,z] or entity, bone?, offset?; rot?: [x,y,z]; scale?: 1; seconds?: 6 (0: until fx.stop); every?: s; colour?: [r,g,b] 0..1; alpha?", "the handle the game gave the effect", true},
    {"fx.stop", opStop, "fx: id, or all: true; now?: false (true: what is in the air goes too)", "the game no longer knows the handles", false, judgeStop},
    {"fx.status", opList, "", "read from the handles", false},
}, {tick, nullptr, shutdown}};

}  // namespace
}  // namespace ks
