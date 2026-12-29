// What the addon reads out of the game's own memory, and the simulator has no such memory: these requests are answered
// here, under the same names and in the same shape. Included by sim.cpp after hook.h. The addon asks auteurSimAnswer
// first (addon/src/runtime/runtime.cpp); what is not here goes the addon's own way.
namespace {
Json said(const char* state, Json value, const char* reason = "") { return Json::object().set("state", state).set("value", std::move(value)).set("reason", reason); }
Json wrong(const std::string& why) { return Json::object().set("err", why); }
std::string hexOf(uint64_t v) { char t[24]; snprintf(t, sizeof t, "0x%llX", static_cast<unsigned long long>(v)); return t; }
double r3(double v) { return std::round(v * 1000) / 1000; }
Json vecOf(double x, double y, double z) { return Json::array().push(r3(x)).push(r3(y)).push(r3(z)); }
bool vecIn(const Json& q, const char* key, float& x, float& y, float& z) {
    const Json* v = q.get(key);
    if (!v || !v->isArr() || v->a.size() < 3) return false;
    x = float(v->a[0].n); y = float(v->a[1].n); z = float(v->a[2].n);
    return true;
}
Ent* entIn(const Json& q, const char* key) {
    const Json* v = q.get(key);
    unsigned long long id = 0, tag = 0;
    if (v && v->isStr()) sscanf(v->s.c_str(), "%llx:%llx", &id, &tag);
    if (v && v->isStr() && !id) return byId(kPlayer);  // "me"
    return byId(id);
}

// ---- doors of buildings ----
Json doorJson(uint64_t id, const float* from) {
    truth::LeafShape s{};
    truth::leafShape(id, s);
    const float x = s.mid[0], y = s.mid[1], z = s.hinge[2];
    const truth::Leaf& l = truth::leaf(id);
    Json j = Json::object().set("id", hexOf(id)).set("hash", Json()).set("entity", Json()).set("model", hexOf(s.model)).set("pos", vecOf(s.hinge[0], s.hinge[1], z)).set("middle", vecOf(x, y, s.mid[2]))
                 .set("sizeM", Json::array().push(r3(s.wide)).push(0.05).push(r3(s.high)));
    if (from) j.set("distanceM", r3(std::hypot(x - from[0], y - from[1], z - from[2])));
    return j.set("loaded", true).set("ratio", r3(l.ratio)).set("swing", r3(l.ratio)).set("target", r3(l.target)).set("automaticM", l.automatic).set("locked", l.locked).set("broken", false).set("stuck", false)
        .set("breachable", false).set("barred", false).set("inUse", false);
}
uint64_t doorIn(const Json& v) { return v.isStr() ? strtoull(v.s.c_str(), nullptr, 16) : 0; }
bool doorThere(uint64_t id) { float x, y, z; const Ent* me = byId(kPlayer); return truth::leafAt(id, x, y, z) && me && std::hypot(me->x - x, me->y - y) < 300; }
Json doorList(const Json& q) {
    Json out = Json::array();
    if (const Json* ids = q.get("ids"); ids && ids->isArr()) {
        for (const Json& v : ids->a) { const uint64_t id = doorIn(v); out.push(doorThere(id) ? doorJson(id, nullptr) : Json()); }
        return said("verified", Json::object().set("doors", std::move(out)));
    }
    float at[3];
    if (!vecIn(q, "center", at[0], at[1], at[2])) return wrong("door.list: center is [x, y, z]");
    const Ent* me = byId(kPlayer);
    const size_t most = size_t(std::clamp(q.num("max", 64), 1.0, 512.0));
    size_t found = 0;
    for (uint64_t id : truth::leavesNear(at[0], at[1], float(std::clamp(q.num("radius", 30), 0.5, 2000.0)))) {
        if (!me || !doorThere(id)) continue;
        if (found++ < most) out.push(doorJson(id, at));
    }
    return said("verified", Json::object().set("doors", std::move(out)).set("found", double(found)));
}
Json doorSet(const Json& q) {
    const uint64_t id = q.get("door") ? doorIn(*q.get("door")) : 0;
    if (!doorThere(id)) return wrong("door.set: no door with that id is loaded (doors are there only around the player)");
    const Json *open = q.get("open"), *lock = q.get("lock"), *far_ = q.get("automaticM");
    if (open && !(open->isNum() && std::fabs(open->n) <= 1)) return wrong("door.set: open is -1 to 1 (0 shuts it)");
    truth::Leaf& l = truth::leaf(id);
    const bool wasLocked = l.locked, instant = q.boolean("instant", false), wide = open && std::fabs(open->n) > 0.001;
    if (lock) l.locked = lock->b; else if (wide) l.locked = false;
    if (far_ && far_->isNum()) l.automatic = float(far_->n);
    if (open) {
        float x, y, z, fx, fy, fz;
        truth::leafAt(id, x, y, z);
        float to = float(open->n);
        truth::LeafShape s{};
        truth::leafShape(id, s);
        float u = 0, v = 0;
        if (vecIn(q, "awayFrom", fx, fy, fz)) { truth::flat(x, y, s.heading, fx, fy, u, v); to = std::copysign(to, v > 0 ? -1.0f : 1.0f); }
        else if (vecIn(q, "toward", fx, fy, fz)) { truth::flat(x, y, s.heading, fx, fy, u, v); to = std::copysign(to, v > 0 ? 1.0f : -1.0f); }
        l.target = to;
        if (instant) l.ratio = to;
    }
    l.touched = true;
    return said(!open || instant ? "verified" : "dispatched", Json::object().set("door", doorJson(id, nullptr)).set("wasLocked", wasLocked));
}
Json doorRelease(const Json& q) {
    int released = 0;
    for (auto& [id, l] : truth::g_leaves) {
        if (!(q.boolean("all", false) ? l.touched : q.get("door") && doorIn(*q.get("door")) == id)) continue;
        l.locked = l.wasLocked; l.touched = false; ++released;
        if (q.boolean("shut", true)) l.target = 0;
    }
    return said("verified", Json::object().set("released", released).set("notLoaded", 0));
}

// ---- lamps, and settings no native reads ----
// The headlights are held by whoever set them until "auto"; a lamp that was never set is the game's own business.
std::map<uint64_t, bool> g_hazard;
Json lampsOf(const Ent& e) {
    const truth::Car& c = car(e);
    const bool head = c.lamps != 0, on = c.lamps == 2, hazard = g_hazard[e.id];
    return Json::object().set("on", Json::object().set("headlights", on).set("headlightsOther", on).set("left", (c.blink & 2) != 0).set("right", (c.blink & 1) != 0).set("hazard", hazard).set("cabin", c.inside))
        .set("held", Json::object().set("headlights", head).set("headlightsOther", head).set("left", false).set("right", false).set("hazard", false).set("cabin", false));
}
Json lamp(const Json& q) {
    Ent* e = entIn(q, "vehicle");
    if (!e || e->kind != 2) return wrong("vehicle.lamp: that is no vehicle");
    truth::Car& c = car(*e);
    const std::string which = q.str("lamp", "");
    const bool on = q.boolean("on", true), hold = q.boolean("hold", false);
    if (which == "headlights" || which == "headlightsOther") c.lamps = hold ? on ? 2 : 1 : 0;
    else if (which == "left" || which == "right") { const int bit = which == "left" ? 2 : 1; c.blink = on ? bit : c.blink & ~bit; }
    else if (which == "hazard") g_hazard[e->id] = on;
    else if (which == "cabin") c.inside = on;
    else return wrong("vehicle.lamp: lamp is headlights, headlightsOther, left, right, hazard or cabin");
    return said("verified", Json::object().set("lamps", lampsOf(*e)));
}
Json settings(const Json& q) {
    if (q.has("blip")) return Json();  // icons are kept by the addon's own list
    Json v = Json::object();
    if (q.boolean("density", false)) {
        for (int i = 0; i < int(std::size(truth::g_density)); ++i) v.set(truth::g_density[i].name, r3(truth::densityNow(i)));
        return said("verified", std::move(v));
    }
    const Ent* e = entIn(q, "entity");
    if (!e) return wrong("that entity is gone");
    v.set("kind", e->kind == 1 ? "ped" : e->kind == 2 ? "vehicle" : "object");
    if (e->kind == 1) {
        auto& kept = truth::g_kept[e->id];
        const auto get = [&](const char* k, double usual) { auto it = kept.find(k); return it == kept.end() ? usual : it->second; };
        v.set("keepTask", get("keepTask", 0) != 0).set("ragdollFromPlayerImpact", get("ragdollFromPlayerImpact", 1) != 0).set("ragdollBlocking", get("ragdollBlocking", 0)).set("canRagdoll", e->ragdoll)
            .set("combatAbility", get("combatAbility", 1)).set("combatRange", get("combatRange", 1)).set("targetLoss", get("targetLoss", 1)).set("knockedOffVehicle", get("knockedOffVehicle", 0))
            .set("driverAbility", r3(get("driverAbility", 0.5))).set("driverAggressiveness", r3(get("driverAggressiveness", 0.5)));
        if (e->id == kPlayer) v.set("policeIgnore", truth::g_policeIgnore);
    }
    if (e->kind == 2) { v.set("lamps", lampsOf(*e)); if (truth::hasSiren(*byId(e->id))) v.set("sirenForTraffic", true); }
    if (auto it = e->ext.find("lights"); it != e->ext.end()) {
        const uint32_t c = uint32_t(it->second);
        v.set("lights", Json::array().push(Json::object().set("rgb", Json::array().push(int(c >> 16 & 255)).push(int(c >> 8 & 255)).push(int(c & 255))).set("own", true)));
    }
    return said("verified", std::move(v));
}
Json person(const Json& q) {
    const Ent* e = entIn(q, "entity");
    if (!e) return wrong("that entity is gone");
    if (e->kind != 1) return wrong("that is not a ped");
    const truth::Mind& m = mind(*e);
    const auto hash = [](uint32_t h) { char t[16]; snprintf(t, sizeof t, "0x%08X", h); return h ? Json(t) : Json(); };
    Json v = Json::object().set("walk", hash(m.walk)).set("limp", m.limp > 0 ? Json(double(m.limp)) : Json()).set("feeling", hash(m.feeling)).set("markCount", double(m.marks.size()));
    if (const Json* list = q.get("marks"); list && list->isArr()) {
        Json on = Json::array();
        for (const Json& x : list->a) {
            const uint32_t h = x.isNum() ? uint32_t(int64_t(x.n)) : x.s.rfind("0x", 0) == 0 ? uint32_t(strtoul(x.s.c_str(), nullptr, 16)) : simJoaat(x.s.c_str());
            if (std::find(m.marks.begin(), m.marks.end(), h) != m.marks.end()) on.push(hash(h));
        }
        v.set("marks", std::move(on)).set("unknown", Json::array());
    }
    return said("verified", std::move(v));
}

// ---- pauses: this game never pauses, and says so ----
Json pauseNow() {
    return Json::object().set("paused", false).set("why", "").set("dialogs", Json::array()).set("answered", Json::array()).set("stoodStillMs", 0)
        .set("policy", Json::object().set("dialogs", "dismiss").set("afterMs", 800).set("menuAfterS", 0).set("serve", true)).set("closesInS", Json());
}
Json answer(const std::string& op, const Json& q) {
    if (op == "door.list") return doorList(q);
    if (op == "door.set") return doorSet(q);
    if (op == "door.release") return doorRelease(q);
    if (op == "vehicle.lamp") return lamp(q);
    if (op == "settings.read") return settings(q);
    if (op == "person.read") return person(q);
    if (op == "pause.status" || op == "pause.policy") return said("verified", pauseNow());
    if (op == "pause.end") return said("verified", Json::object().set("was", Json()).set("paused", false), "the game is not paused");
    if (op == "pause.open" || op == "pause.dialog") return said("unsupported", Json(), "the simulator does not act out a pause: only the game can show it");
    return Json();
}
}  // namespace

extern "C" __declspec(dllexport) BOOL auteurSimAnswer(const char* op, const char* request, void (*put)(const char* json, void* ctx), void* ctx) {
    Json q;
    std::string bad;
    if (!Json::parse(request, q, bad)) return FALSE;
    const Json a = answer(op, q);
    if (a.isNull()) return FALSE;
    put(a.dump().c_str(), ctx);
    return TRUE;
}

// Every person, vehicle and thing there is, two cells each: what the pools of the game give.
extern "C" __declspec(dllexport) int auteurSimEntities(uint64_t* cells, int cap) {
    int n = 0;
    for (const auto& [id, e] : g_world) { if (n >= cap) break; cells[n * 2] = id; cells[n * 2 + 1] = tagOf(e.kind); ++n; }
    return n;
}

// ---- more scripts of the same plugin: each in a fiber of its own beside the first ----
namespace {
struct Worker { void (*main)(); void* fiber; ULONGLONG wake; };
std::vector<Worker> g_workers;
void CALLBACK workerThunk(void* main) { reinterpret_cast<void (*)()>(main)(); for (;;) { g_workers[g_nowWorker].wake = ~0ull; SwitchToFiber(g_mainFiber); } }
void turnWorkers() {
    for (size_t i = 0; i < g_workers.size(); ++i) {
        if (GetTickCount64() < g_workers[i].wake) continue;
        g_nowWorker = int(i);
        SwitchToFiber(g_workers[i].fiber);
        g_nowWorker = -1;
    }
}
void workerWaits(ULONGLONG until) { g_workers[size_t(g_nowWorker)].wake = until; }
struct Heard { int id; std::string name; VhEventHandler handler; void* ctx; };
std::vector<Heard> g_heard;
std::vector<std::pair<std::string, std::string>> g_told;
int g_nextHeard = 1;
// The events ViceHook raises itself, from what happened to the player.
void raiseEvents() {
    static uint64_t inside = 0; static bool dead = false, first = true;
    const Ent* me = byId(kPlayer);
    if (!me) return;
    if (!first && me->inVeh != inside) g_told.push_back({me->inVeh ? "entered_vehicle" : "left_vehicle", "{}"});
    if (!first && (me->health <= 0) != dead) g_told.push_back({me->health <= 0 ? "player_died" : "player_spawned", "{}"});
    inside = me->inVeh; dead = me->health <= 0; first = false;
    const auto now = std::move(g_told);
    g_told.clear();
    for (const auto& [name, json] : now) for (size_t i = 0; i < g_heard.size(); ++i) if (g_heard[i].name == "*" || g_heard[i].name == name) g_heard[i].handler(name.c_str(), json.c_str(), g_heard[i].ctx);
}
}  // namespace
VH_API void scriptRegisterAdditionalThread(HMODULE, void (*main)()) { if (main) g_workers.push_back({main, CreateFiber(1 << 20, workerThunk, reinterpret_cast<void*>(main)), 0}); }
VH_API int eventSubscribe(HMODULE, const char* name, VhEventHandler handler, void* ctx) { if (!name || !*name || !handler) return 0; g_heard.push_back({g_nextHeard, name, handler, ctx}); return g_nextHeard++; }
VH_API BOOL eventUnsubscribe(int id) { const size_t n = g_heard.size(); g_heard.erase(std::remove_if(g_heard.begin(), g_heard.end(), [&](const Heard& h) { return h.id == id; }), g_heard.end()); return g_heard.size() != n; }
VH_API BOOL eventEmit(const char* name, const char* json) { if (!name || !*name) return FALSE; g_told.push_back({name, json ? json : "null"}); return TRUE; }
