// Auteur - Lamps for filming: light with a colour and a brightness that stays with a person, a car or a place.
//
// The game's DRAW_LIGHT_WITH_RANGE is there for one frame: a frame in which it is not asked for again is dark. A script
// that asks from outside the game, or a job that waits for room in the frame, misses frames, and that flickers. So the
// lamps are drawn here, in every game frame, whatever else there is to do in it (OpHooks::always).
//
// The game moves its cars after its scripts have had their turn, so a lamp put where the car is trails by a frame: 22 cm at
// 35 km/h, and the face it lights gets nearly twice as bright. Led by the car's speed times the frame it is 3 cm off. The
// frame's length is smoothed: a frame that took long does not move the car as far as it says. How far each lamp was off
// its place is read in the next frame, when the car's place says where it was drawn, and told as offCm.
//
// The lamps of the game's own photo mode are no way: tried on build 1794606036, their records take every setting and
// read it back, and light nothing until the photo mode is switched on, which stops the world.
//
// It ends when its seconds are over, when its client goes away (unless it is to stay), when what it is on is gone, and
// when the addon unloads.
#include "engine/builds/b1794606036.h"
#include "engine/perception.h"
#include "runtime/runtime.h"

#include <algorithm>
#include <cmath>
#include <map>

namespace ks {
namespace {

constexpr char kProvider[] = "engine.lamps";
constexpr uint64_t kNatDraw = 0xF206D80B2D261FB3ull;       // DRAW_LIGHT_WITH_RANGE(pos, r, g, b 0..255, range, intensity): for one frame
// The database names this one by what it guessed; the scripts of the game call it ENTITY.GET_ENTITY_VELOCITY, and a lamp led by it stays with the car.
constexpr uint64_t kNatVelocity = 0x27306B56B7FA2D4Eull;   // VI_GET_ENTITY_BONE_POSITION_PACKED(entity, 0) -> metres a second, in world axes
constexpr uint64_t kNatFrameTime = 0xEB31C3C7A18DFDD6ull;  // GET_FRAME_TIME() -> seconds of game time
constexpr size_t kMostLamps = 8;
constexpr int kLostFrames = 30;   // what it is on may be missing for a moment while the game loads
constexpr const char* kUnread = "the lamp is drawn in every frame; the game keeps no record of such a light to read back: shot() shows it";

struct Lamp {
    int id = 0, conn = -1;
    uint64_t gen = 0;
    bool goes = false, on = true, stay = false;
    Ent with{};
    Vec3 at{};            // a point of the world, or one in the frame of what it goes with: right, ahead, up
    float rgb[3] = {1, 1, 1};
    float intensity = 1, reach = 5;
    double untilMs = 0;
    Vec3 set{};           // where it was drawn last
    int frames = 0, lost = 0;
    int judged = 0;       // frames in which it was read how far it was off its place, in metres: all together, and the most
    double offSum = 0, offWorst = 0;
};
std::map<int, Lamp> g_lamps;
int g_next = 1;

double r3(double v) { return std::round(v * 1000.0) / 1000.0; }

// The length of a frame, smoothed. While time stands still (an exact film settling its picture) it is 0: nothing moves.
float g_frameS = 0;
bool g_moving = false;
void readFrame() {
    float dt = 0;
    g_moving = callFloat(kNatFrameTime, nullptr, 0, &dt) && dt > 0 && dt < 0.2f;
    if (g_moving) g_frameS = g_frameS > 0 ? g_frameS * 0.8f + dt * 0.2f : dt;
}
void draw(Lamp& l) {
    Vec3 at = l.at;
    if (l.goes) {
        uint64_t a[4] = {l.with.a, l.with.b, 0, 0};
        packVec3(l.at, a[2], a[3]);
        if (!entityExists(l.with) || !callVec3(b1794606036::nat::kGetOffsetFromEntityInWorldCoords, a, 4, &at)) { ++l.lost; return; }
        const double off = dist3(at, l.set);
        if (l.frames > 1 && !l.lost && off < 3) ++l.judged, l.offSum += off, l.offWorst = std::max(l.offWorst, off);  // more is no lag: it was put elsewhere
        const uint64_t v[3] = {l.with.a, l.with.b, 0};
        Vec3 speed{};
        if (g_moving && callVec3(kNatVelocity, v, 3, &speed)) at.x += speed.x * g_frameS, at.y += speed.y * g_frameS, at.z += speed.z * g_frameS;
    }
    l.lost = 0;
    l.set = at;
    if (!l.on) return;
    uint64_t a[7] = {0, 0, uint64_t(l.rgb[0] * 255 + 0.5f), uint64_t(l.rgb[1] * 255 + 0.5f), uint64_t(l.rgb[2] * 255 + 0.5f), fCell(l.reach), fCell(l.intensity)};
    packVec3(at, a[0], a[1]);
    if (callVoid(kNatDraw, a, 7)) ++l.frames;
}

bool available(std::string* why) {
    if (hasNative(kNatDraw)) return true;
    if (why) *why = "this game build has no light to draw under the id Auteur knows";
    return false;
}

Json lampJson(const Lamp& l) {
    Json j = Json::object().set("lamp", l.id).set("on", l.on).set("at", vec3Json(l.set)).set("frames", l.frames);
    if (l.goes) j.set("with", entStr(l.with));
    if (l.judged) j.set("offCm", Json::object().set("mean", std::round(l.offSum / l.judged * 1000) / 10).set("worst", std::round(l.offWorst * 1000) / 10));
    j.set("colour", Json::array().push(r3(l.rgb[0])).push(r3(l.rgb[1])).push(r3(l.rgb[2]))).set("intensity", r3(l.intensity)).set("reachM", r3(l.reach));
    if (l.untilMs > 0) j.set("secondsLeft", r3(std::max(0.0, l.untilMs - nowMs()) / 1000));
    return j.set("stay", l.stay);
}

bool parseLamp(const Json& req, Lamp& l, bool fresh, std::string& err) {
    if (fresh && req.has("entity")) {
        if (!parseReqEnt(req, "entity", l.with, err)) return false;
        l.goes = true;
        if (req.has("offset") && !parseReqVec3(req, "offset", l.at, err)) return false;
    } else if (fresh && !parseReqVec3(req, "at", l.at, err)) {
        return false;
    }
    if (const Json* c = req.get("colour")) {
        bool good = c->isArr() && c->a.size() == 3;
        for (int i = 0; good && i < 3; ++i) { good = c->a[i].isNum() && c->a[i].n >= 0 && c->a[i].n <= 1; if (good) l.rgb[i] = float(c->a[i].n); }
        if (!good) { err = "lamp: colour is [r, g, b], each 0 to 1"; return false; }
    }
    l.intensity = float(req.num("intensity", l.intensity));
    l.reach = float(req.num("reach", l.reach));
    l.on = req.boolean("on", l.on);
    l.stay = req.boolean("stay", l.stay);
    if (!(l.intensity >= 0 && l.intensity <= 1e7f) || !(l.reach > 0 && l.reach <= 200)) {
        err = "lamp: intensity 0 to 10,000,000, reach above 0 to 200 m";
        return false;
    }
    if (fresh || req.has("seconds")) {
        const double s = req.num("seconds", 0);
        if (!(s >= 0 && s <= 86400)) { err = "lamp: seconds is 0 (until it is put out) to 86400"; return false; }
        l.untilMs = s > 0 ? nowMs() + s * 1000 : 0;
    }
    return true;
}

// Three frames on: was it drawn in each of them? More the game does not tell.
Json settled(int id, int connId, uint64_t connGen, const char* op) {
    const int before = g_lamps[id].frames;
    return settleLater(op, kProvider, std::to_string(id), connId, connGen, 3, [id, before] {
        const auto it = g_lamps.find(id);
        if (it == g_lamps.end()) return envelope("failed", kProvider, std::to_string(id), Json(), Json(), {}, "the lamp is gone again: what it was on does not exist");
        const Lamp& l = it->second;
        const bool drawn = !l.on || l.frames > before;
        return envelope(!drawn ? "failed" : l.on ? "dispatched" : "verified", kProvider, std::to_string(id), lampJson(l),
                        Json::object().set("method", "the frames it was drawn in").set("frames", l.frames - before), {}, !drawn ? "the game did not take the light" : l.on ? kUnread : "");
    });
}

Json opOn(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Lamp l;
    if (!parseLamp(req, l, true, err)) return {};
    if (g_lamps.size() >= kMostLamps) { err = "lamp.on: " + std::to_string(kMostLamps) + " lamps are on already: lamp.off() one first"; return {}; }
    if (l.goes && !entityExists(l.with)) { err = "lamp.on: what the lamp is to be on does not exist"; return {}; }
    l.conn = connId;
    l.gen = connGen;
    l.id = g_next++;
    draw(l);
    g_lamps[l.id] = l;
    return settled(l.id, connId, connGen, "lamp.on");
}

bool judgeWhich(const Json& req, std::string& err) {
    const Json* n = req.get("lamp");
    if (!n && req.boolean("all", false)) return true;
    if (n && n->isNum() && n->n >= 1 && n->n == std::floor(n->n)) return true;
    err = "lamp is the number lamp.on gave, or all: true";
    return false;
}
std::string whichAre() {
    std::string s;
    for (const auto& e : g_lamps) s += (s.empty() ? "" : ", ") + std::to_string(e.first);
    return s.empty() ? "none is on" : "there are " + s;
}

Json opSet(const Json& req, int connId, uint64_t connGen, std::string& err) {
    const auto it = g_lamps.find(int(req.num("lamp", 0)));
    if (it == g_lamps.end()) { err = "lamp.set: there is no such lamp (" + whichAre() + ")"; return {}; }
    Lamp l = it->second;
    if (!parseLamp(req, l, false, err)) return {};
    it->second = l;
    return settled(l.id, connId, connGen, "lamp.set");
}

Json opOff(const Json& req, int, uint64_t, std::string& err) {
    const int id = int(req.num("lamp", 0));
    if (id && id >= g_next) { err = "lamp.off: there is no such lamp (" + whichAre() + ")"; return {}; }
    const size_t before = g_lamps.size();
    if (id) g_lamps.erase(id); else g_lamps.clear();
    const int out = int(before - g_lamps.size());
    return envelope("verified", kProvider, "", Json::object().set("out", out).set("left", int(g_lamps.size())).set("over", id != 0 && !out), Json::object().set("method", "it is not drawn any more, and a light that is not drawn is gone with its frame"));
}

Json opList(const Json&, int, uint64_t, std::string&) {
    Json list = Json::array();
    for (const auto& e : g_lamps) list.push(lampJson(e.second));
    return envelope("verified", kProvider, "", Json::object().set("lamps", std::move(list)));
}

void tick(double) {
    if (g_lamps.empty()) return;
    readFrame();
    const double now = nowMs();
    for (auto it = g_lamps.begin(); it != g_lamps.end();) {
        draw(it->second);
        if (it->second.lost > kLostFrames || (it->second.untilMs > 0 && now >= it->second.untilMs)) it = g_lamps.erase(it);
        else ++it;
    }
}
void disconnect(int conn, uint64_t gen) {
    for (auto it = g_lamps.begin(); it != g_lamps.end();) {
        if (!it->second.stay && it->second.conn == conn && it->second.gen == gen) it = g_lamps.erase(it);
        else ++it;
    }
}
void shutdown() { g_lamps.clear(); }

constexpr char kFields[] = "at: [x,y,z] | entity, offset?: [right, ahead, up]; colour?: [r,g,b] 0..1; intensity?: 100000 lights a face by day from 0.9 m; reach?: m; seconds?: 0 (until it is put out); stay?: false (true: outlives this client)";

OpHooks hooks() { OpHooks h{tick, disconnect, shutdown}; h.always = true; return h; }
const OpModule kLamps{kProvider, available, {
    {"lamp.on", opOn, kFields, "drawn in the frames that followed; the light itself has no record to read", true},
    {"lamp.set", opSet, "lamp: number; colour?, intensity?, reach?, seconds?, stay?; on?: bool", "the same", true},
    {"lamp.off", opOff, "lamp: number, or all: true", "it is not drawn any more", false, judgeWhich},
    {"lamp.list", opList, "", "none: what Auteur keeps", false},
}, hooks()};

}  // namespace
}  // namespace ks
