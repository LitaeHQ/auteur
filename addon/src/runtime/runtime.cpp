// Auteur - Protocol 4 runtime core: instance identity, envelopes, capabilities, leases,
// evidence, async operation scheduler, and operation dispatch.
#include "runtime/runtime.h"
#include "runtime/borrowed.h"
#include "engine/builds/b1794606036.h"
#include "engine/hooks_mem.h"
#include "engine/pause.h"
#include "engine/pools.h"
#include "engine/weapons.h"

#include <algorithm>
#include <cstdio>
#include <cctype>
#include <iterator>
#include <list>
#include <map>
#include <unordered_map>

namespace ks {
namespace {

std::string g_instanceId;
double g_startedMs = 0;
double g_lastFrameMs = 16.0;
size_t g_activeRuns = 0;
size_t g_runningJobs = 0;
uint64_t g_opSeq = 0;
uint64_t g_totalOps = 0;
uint64_t g_failedOps = 0;

struct Lease {
    std::string key;
    int connId = -1;
    uint64_t connGen = 0;
    std::string owner;
    double acquiredMs = 0;
};
std::map<std::string, Lease> g_leases;
std::map<Ent, AppearancePolicy> g_policies;

struct EvidenceItem {
    std::string id;
    std::string level;
    std::string detail;
    uint32_t build = 0;
    double atMs = 0;
};
std::map<std::string, EvidenceItem> g_evidence;

std::list<AsyncOp> g_ops;
std::unordered_map<std::string, std::list<AsyncOp>::iterator> g_opsById;
size_t g_runningOps = 0;
constexpr size_t kMaxStoredOps = 128;

}  // namespace

// ---- Op registry ----------------------------------------------------------------------------
// Filled by static OpModule objects in other files, so it lives in functions: it must exist before any of them runs.
namespace {
struct RegisteredModule {
    std::string provider;
    bool (*available)(std::string*);
    std::vector<OpInfo> ops;
    OpHooks hooks;
};
std::vector<RegisteredModule>& registeredModules() {
    static std::vector<RegisteredModule> v;
    return v;
}
std::map<std::string, std::pair<size_t, size_t>>& registeredOps() {  // op -> (module, index in it)
    static std::map<std::string, std::pair<size_t, size_t>> m;
    return m;
}
}  // namespace

OpModule::OpModule(const char* provider, bool (*available)(std::string* why), std::initializer_list<OpInfo> ops, OpHooks hooks) {
    auto& mods = registeredModules();
    mods.push_back(RegisteredModule{provider, available, std::vector<OpInfo>(ops), hooks});
    for (size_t i = 0; i < mods.back().ops.size(); ++i) registeredOps()[mods.back().ops[i].name] = {mods.size() - 1, i};
}

const OpInfo* findRegisteredOp(const std::string& op) {
    auto it = registeredOps().find(op);
    return it == registeredOps().end() ? nullptr : &registeredModules()[it->second.first].ops[it->second.second];
}

Json envelope(const std::string& state, const std::string& provider, const std::string& target,
              Json value, Json verification, std::vector<std::string> warnings, const std::string& reason) {
    Json out = Json::object();
    const bool ok = (state == "verified" || state == "dispatched" || state == "partial");
    out.set("ok", ok);
    out.set("state", state);
    out.set("provider", provider);
    if (!target.empty()) out.set("target", target);
    if (!value.isNull()) out.set("value", std::move(value));
    if (!verification.isNull()) out.set("verification", std::move(verification));
    if (!reason.empty()) out.set("reason", reason);
    Json w = Json::array();
    for (const std::string& s : warnings) w.push(s);
    out.set("warnings", std::move(w));
    return out;
}

void runtimeInit() {
    g_startedMs = nowMs();
    LARGE_INTEGER qpc{};
    QueryPerformanceCounter(&qpc);
    char buf[64];
    snprintf(buf, sizeof buf, "auteur-%lu-%08llX", static_cast<unsigned long>(GetCurrentProcessId()),
             static_cast<unsigned long long>(qpc.QuadPart & 0xFFFFFFFFull));
    g_instanceId = buf;
    g_leases.clear();
    g_policies.clear();
    g_ops.clear();
    g_opsById.clear();
    g_runningOps = 0;
    g_evidence.clear();
    g_totalOps = 0;
    g_failedOps = 0;
    ledgerRestore();
}

void runtimeShutdown() {
    pauseShutdown();
    // Stop observers before cleanup can dispatch further native calls.
    hooksMemShutdown();
    for (auto& op : g_ops) {
        if (op.state == "running" && op.cleanup) op.cleanup(op);
        op.state = "cancelled";
    }
    g_ops.clear();
    g_opsById.clear();
    g_runningOps = 0;
    ledgerFlush();
    for (auto& m : registeredModules())
        if (m.hooks.shutdown) m.hooks.shutdown();
    scriptObjectsReleaseAll();
    cameraForceReleaseAll();
    groupsClearAll();
    leaseReleaseAll();
    policyResetAll();
}

void runtimeOnClientDisconnect(int connId, uint64_t connGen) {
    if (g_runningOps > 0) {
        for (auto& op : g_ops) {
            if (op.state == "running" && op.connId == connId && op.connGen == connGen) {
                if (op.cleanup) op.cleanup(op);
                op.state = "cancelled";
                op.error = "client disconnected";
                if (g_runningOps > 0) --g_runningOps;
            }
        }
    }
    for (auto& m : registeredModules())
        if (m.hooks.disconnect) m.hooks.disconnect(connId, connGen);
    cameraReleaseForConn(connId, connGen);
    traceReleaseForConn(connId, connGen);
    hooksReleaseForConn(connId, connGen);
    leaseReleaseForConn(connId, connGen);
    runtimeStaysGone(connId, connGen);
}

// The world stands still: an operation that waits for it is left exactly where it is, and its clock stands still too
// (nowMs). Those of engine/pause.cpp are about the pause itself and go on.
void runtimeTickPaused(double deadlineMs) {
    for (size_t left = g_runningOps ? g_ops.size() : 0; left && nowMs() < deadlineMs; --left) {
        auto it = g_ops.begin();
        g_ops.splice(g_ops.end(), g_ops, it);
        if (it->state != "running" || it->provider != "engine.pause" || !it->step) continue;
        if (!it->step(*it, deadlineMs)) continue;
        if (it->state == "running") it->state = it->error.empty() ? "verified" : "failed";
        if (g_runningOps > 0) --g_runningOps;
    }
}

void ownMaterialsTick();  // materials.cpp

void runtimeTick(double deadlineMs) {
    // Advance resumable async operations fairly within the frame budget. Skip scanning completed ops when idle.
    static std::string lastFlight;
    if (g_runningOps > 0) {
        for (size_t left = g_ops.size(); left && g_runningOps > 0; --left) {
            auto it = g_ops.begin();
            if (it->state != "running") {
                g_ops.splice(g_ops.end(), g_ops, it);
                continue;
            }
            const double now = nowMs();
            if (now >= deadlineMs) break;
            if (!it->step) {
                g_ops.splice(g_ops.end(), g_ops, it);
                continue;
            }
            it->updatedMs = now;
            setMarkerContext(it->op.c_str(), "step", it->target.c_str());
            bool done;
            {
                // What it makes in a later frame is the work of the client that asked, like what it made at once.
                RequestClientScope client(it->connId, it->connGen);
                BorrowScope who({it->connId, it->connGen, it->script});
                done = it->step(*it, deadlineMs);
            }
            clearMarkerContext();
            if (done) {
                if (it->state == "running") it->state = it->error.empty() ? "verified" : "failed";
                if (g_runningOps > 0) --g_runningOps;
            }
            g_ops.splice(g_ops.end(), g_ops, it);
        }
    }
    // What is still running when this frame's work is done stays written in the marker while the game does its own
    // work: if the game dies there, that is the only record of what Auteur had under way.
    if (g_runningOps > 0) {
        std::string flight;
        for (const auto& op : g_ops) {
            if (op.state != "running") continue;
            const std::string one = op.op + (op.target.empty() ? "" : " " + op.target);
            if (flight.size() + one.size() + 2 >= 150) { flight += ", ..."; break; }
            flight += (flight.empty() ? "" : ", ") + one;
        }
        if (flight != lastFlight) { setMarkerFlight(flight); lastFlight = std::move(flight); }
    } else if (!lastFlight.empty()) {
        setMarkerFlight("");
        lastFlight.clear();
    }
    if (nowMs() < deadlineMs) tickAppearancePolicies();
    ledgerTick();
    ownMaterialsTick();  // whatever the time: a frame without it could end the game
    for (auto& m : registeredModules())
        if (m.hooks.tick && (m.hooks.always || nowMs() < deadlineMs)) m.hooks.tick(deadlineMs);
    hooksMemTick();
}

std::string runtimeInstanceId() { return g_instanceId; }

void runtimeRecordStats(double frameMs, size_t activeRuns, size_t runningJobs) {
    g_lastFrameMs = frameMs;
    g_activeRuns = activeRuns;
    g_runningJobs = runningJobs;
}

// ---- Leases & Policies ----------------------------------------------------------------------
bool leaseAcquire(const std::string& key, int connId, uint64_t connGen, const std::string& ownerLabel, std::string& conflictErr) {
    auto it = g_leases.find(key);
    if (it != g_leases.end()) {
        if (it->second.connId == connId && it->second.connGen == connGen &&
            (ownerLabel.empty() || it->second.owner == ownerLabel)) {
            it->second.acquiredMs = nowMs();
            return true;
        }
        conflictErr = "resource \"" + key + "\" is already leased by " + it->second.owner;
        return false;
    }
    g_leases[key] = Lease{key, connId, connGen, ownerLabel, nowMs()};
    return true;
}

void leaseRelease(const std::string& key, int connId) {
    auto it = g_leases.find(key);
    if (it == g_leases.end()) return;
    if (connId >= 0 && it->second.connId != connId) return;
    g_leases.erase(it);
}

void leaseReleaseForConn(int connId, uint64_t connGen) {
    for (auto it = g_leases.begin(); it != g_leases.end();) {
        if (it->second.connId == connId && it->second.connGen == connGen) it = g_leases.erase(it);
        else ++it;
    }
}

void leaseReleaseAll() { g_leases.clear(); }

Json leaseList() {
    Json arr = Json::array();
    for (const auto& kv : g_leases) {
        arr.push(Json::object()
                     .set("key", kv.second.key)
                     .set("owner", kv.second.owner)
                     .set("conn", kv.second.connId)
                     .set("ageMs", std::floor(nowMs() - kv.second.acquiredMs)));
    }
    return arr;
}

AppearancePolicy& policyFor(Ent e) { return g_policies[e]; }
void policyResetAll() { g_policies.clear(); }

// ---- Evidence Registry ----------------------------------------------------------------------
void evidenceRecord(const std::string& id, const std::string& level, const std::string& detail) {
    g_evidence[id] = EvidenceItem{id, level, detail, gameBuild(), nowMs()};
}

Json evidenceList() {
    Json arr = Json::array();
    for (const auto& kv : g_evidence) {
        arr.push(Json::object()
                     .set("id", kv.second.id)
                     .set("level", kv.second.level)
                     .set("detail", kv.second.detail)
                     .set("build", double(kv.second.build))
                     .set("ageMs", std::floor(nowMs() - kv.second.atMs)));
    }
    return Json::object().set("build", double(gameBuild())).set("items", std::move(arr));
}

// ---- Async Operation Scheduler --------------------------------------------------------------
std::string operationStart(AsyncOp op) {
    op.id = "op-" + std::to_string(++g_opSeq);
    op.startedMs = nowMs();
    op.updatedMs = op.startedMs;
    op.state = "running";
    op.script = borrower().script;
    while (g_ops.size() >= kMaxStoredOps) {
        auto old = std::find_if(g_ops.begin(), g_ops.end(), [](const AsyncOp& a) { return a.state != "running"; });
        if (old == g_ops.end()) break;
        g_opsById.erase(old->id);
        g_ops.erase(old);
    }
    g_ops.push_back(std::move(op));
    auto it = std::prev(g_ops.end());
    g_opsById[it->id] = it;
    ++g_runningOps;
    return it->id;
}

bool finishOperation(AsyncOp& self, Json env) {
    const std::string s = env.str("state");
    self.state = (s == "verified" || s == "partial" || s == "timed_out") ? s : (s == "dispatched" ? "partial" : "failed");
    if (self.state == "failed") self.error = env.str("reason", "failed");
    self.result = std::move(env);
    return true;
}

Json settleLater(const std::string& op, const std::string& provider, const std::string& target, int connId, uint64_t connGen,
                 int frames, std::function<Json()> verify) {
    AsyncOp a;
    a.op = op;
    a.provider = provider;
    a.target = target;
    a.connId = connId;
    a.connGen = connGen;
    // The first step runs later in the frame that started the operation: that one does not count.
    int left = std::max(1, frames) + 1;
    a.step = [left, verify = std::move(verify)](AsyncOp& self, double) mutable {
        if (--left > 0) return false;
        return finishOperation(self, verify());
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(a)));
}

Json settleSoon(const std::string& op, const std::string& provider, const std::string& target, int connId, uint64_t connGen,
                int frames, std::function<Json()> verify) {
    AsyncOp a;
    a.op = op;
    a.provider = provider;
    a.target = target;
    a.connId = connId;
    a.connGen = connGen;
    int left = std::max(1, frames) + 1;
    a.step = [left, first = true, verify = std::move(verify)](AsyncOp& self, double) mutable {
        --left;
        if (first) { first = false; return false; }  // still the frame that asked
        Json answer = verify();
        if (left > 0 && answer.str("state") != "verified") return false;
        return finishOperation(self, std::move(answer));
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(a)));
}

static Json opToJson(const AsyncOp& a) {
    Json j = Json::object();
    j.set("id", a.id)
        .set("op", a.op)
        .set("provider", a.provider)
        .set("target", a.target)
        .set("state", a.state)
        .set("elapsedMs", std::floor(nowMs() - a.startedMs));
    if (!a.error.empty()) j.set("error", a.error);
    if (!a.result.isNull()) j.set("result", a.result);
    return j;
}

Json operationGet(const std::string& id, std::string& err) {
    auto it = g_opsById.find(id);
    if (it != g_opsById.end()) return opToJson(*it->second);
    err = "operation.get: unknown operation \"" + id + "\"";
    return {};
}

Json operationCancel(const std::string& id, std::string& err) {
    auto it = g_opsById.find(id);
    if (it != g_opsById.end()) {
        AsyncOp& a = *it->second;
        if (a.state == "running") {
            if (a.cleanup) a.cleanup(a);
            a.state = "cancelled";
            a.error = "cancelled";
            if (g_runningOps > 0) --g_runningOps;
        }
        return opToJson(a);
    }
    err = "operation.cancel: unknown operation \"" + id + "\"";
    return {};
}

Json operationList() {
    Json arr = Json::array();
    for (const auto& a : g_ops) arr.push(opToJson(a));
    return Json::object().set("operations", std::move(arr)).set("leases", leaseList());
}

bool pollRuntimeOp(const std::string& opId, Json& resultOut, std::string& errOut) {
    auto it = g_opsById.find(opId);
    if (it == g_opsById.end()) {
        errOut = "operation vanished";
        return true;
    }
    const AsyncOp& a = *it->second;
    if (a.state == "running") return false;
    if (a.state == "failed" || a.state == "cancelled") {
        if (!a.result.isNull()) resultOut = a.result;
        else errOut = a.error.empty() ? ("operation " + a.state) : a.error;
        return true;
    }
    resultOut = a.result;
    return true;
}

void cancelRuntimeOp(const std::string& opId) {
    std::string ignored;
    operationCancel(opId, ignored);
}

// ---- Request Parsing Helpers ----------------------------------------------------------------
bool parseReqEnt(const Json& req, const char* field, Ent& out, std::string& err) {
    const Json* v = req.get(field);
    if (!v && std::strcmp(field, "entity") != 0) v = req.get("entity");
    if (!v) { err = std::string("missing entity field \"") + field + "\""; return false; }
    if (v->isStr()) {
        if (ledgerLookup(v->s, out)) return true;
        if (parseEntStr(v->s, out)) return true;
        if (v->s == "player" || v->s == "me") {
            if (callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &out) && out.valid()) return true;
            err = "no player ped right now";
            return false;
        }
        err = "invalid entity handle \"" + v->s + "\"";
        return false;
    }
    if (v->isArr() && v->a.size() == 2) {
        uint64_t a = 0, b = 0;
        bool okA = v->a[0].isStr() ? parseCell(v->a[0].s, a) : (v->a[0].isNum() ? (a = uint64_t(v->a[0].n), true) : false);
        bool okB = v->a[1].isStr() ? parseCell(v->a[1].s, b) : (v->a[1].isNum() ? (b = uint64_t(v->a[1].n), true) : false);
        if (okA && okB && (a || b)) { out = Ent{a, b}; return true; }
    }
    err = std::string("bad entity in \"") + field + "\" (use \"0xA:0xB\", [\"0xA\",\"0xB\"], or ledger id)";
    return false;
}

bool parseReqVec3(const Json& req, const char* field, Vec3& out, std::string& err) {
    const Json* v = req.get(field);
    if (!v || !v->isArr() || v->a.size() < 2 || v->a.size() > 3) {
        err = std::string("field \"") + field + "\" must be [x, y] or [x, y, z]";
        return false;
    }
    for (const Json& c : v->a)
        if (!c.isNum()) { err = std::string("field \"") + field + "\" must hold numbers"; return false; }
    out.x = float(v->a[0].n);
    out.y = float(v->a[1].n);
    out.z = v->a.size() == 3 ? float(v->a[2].n) : 0.0f;
    return true;
}

// ---- Capabilities & Describe & Stats --------------------------------------------------------
Json opCapabilities() {
    Json providers = Json::object();
    auto add = [&](const char* name, bool avail, const std::string& level, const std::string& why, std::initializer_list<const char*> ops) {
        Json opArr = Json::array();
        for (const char* o : ops) opArr.push(o);
        Json p = Json::object()
                     .set("available", avail)
                     .set("level", level)
                     .set("ops", std::move(opArr));
        if (!avail && !why.empty()) p.set("reason", why);
        providers.set(name, std::move(p));
    };

    std::string why;
    add("runtime.core", true, "implemented", "", {"capabilities", "describe", "operation.get", "operation.cancel", "operation.list", "evidence.list", "runtime.stats"});
    add("engine.ledger", true, "implemented", "", {"entity.resolve", "entity.inspect", "entity.inspectMany", "entity.track", "entity.release", "entity.delete", "entity.move", "entity.face", "entity.freeze", "entity.heal", "ledger.list", "ledger.delta", "ledger.prune"});
    add("engine.spawn", true, "implemented", "", {"spawn.create", "spawn.many", "spawn.list"});
    add("engine.world", true, "implemented", "", {"world.discover", "world.ground", "world.teleport", "world.scenarios", "world.pools"});

    why.clear();
    const bool mpOk = metapedAvailable(&why);
    add("engine.metaped", mpOk, "implemented", why, {"metaped.inspect", "metaped.components", "metaped.probe", "metaped.equip", "metaped.remove", "metaped.strip", "metaped.restore", "metaped.batch", "policy.set", "policy.get"});

    why.clear();
    const bool lkOk = looksAvailable(&why);
    add("engine.looks", lkOk, "implemented", why, {"looks.list", "looks.apply", "looks.copy"});

    why.clear();
    const bool bdOk = bodyAvailable(&why);
    add("engine.body", bdOk, "implemented", why, {"body.schema", "body.read", "body.apply", "body.reset"});

    why.clear();
    const bool pgOk = protagonistAvailable(&why);
    add("engine.protagonist", pgOk, "experimental", why, {"protagonist.switch"});

    why.clear();
    const bool vmOk = vmodsAvailable(&why);
    add("engine.vehiclemods", vmOk, "implemented", why, {"vehicle.parts", "vehicle.slots", "vehicle.fit", "vehicle.removePart", "vehicle.paint", "vehicle.snapshot", "vehicle.restore"});

    why.clear();
    const bool prOk = presetsAvailable(&why);
    add("engine.presets", prOk, "implemented", why, {"vehicle.presets", "vehicle.applyPreset"});

    add("engine.tasks", true, "implemented", "", {"ped.hold", "ped.release", "ped.face", "ped.scenario", "ped.scenarioState", "ped.stop", "ped.drive", "ped.fly", "ped.behavior", "ped.calm", "ped.suspicion", "stealth.set", "entity.attach", "entity.detach", "entity.attachments"});
    why.clear();
    const bool wpOk = weaponsAvailable(&why);
    add("engine.weapons", wpOk, "implemented", why, {"ped.giveWeapon"});

    why.clear();
    const bool blOk = blipsAvailable(&why);
    add("engine.blips", blOk, "implemented", why, {"blip.add", "blip.update", "blip.remove"});

    why.clear();
    const bool camOk = cameraAvailable(&why);
    add("engine.camera", camOk, camOk && simAdapter() ? "implemented" : "experimental", why, {"camera.acquire", "camera.lookAt", "camera.status", "camera.release"});

    add("engine.groups", true, "implemented", "", {"group.create", "group.apply", "group.layout", "group.inspect", "group.destroy", "scene.start", "scene.status", "scene.stop"});
    add("engine.rules", true, "implemented", "", {"job.start", "job.list", "job.stop"});

    why.clear();
    const bool scOk = scriptVmAvailable(&why);
    add("engine.scriptvm", scOk, "experimental", why, {"script.threads", "script.describe", "script.start", "script.status", "script.stop"});

    why.clear();
    const bool soOk = scriptObjectsAvailable(&why);
    add("engine.scriptobjects", soOk, "experimental", why, {"script.types", "script.type", "object.describe", "object.release", "object.methods", "call.method"});

    add("engine.animation", true, "experimental", "", {"anim.dictionary", "anim.play", "anim.state", "animscene.describe", "animscene.create", "animscene.find", "animscene.bind", "animscene.start", "animscene.state", "animscene.stop", "scenario.find", "scenario.inspect", "scenario.use"});
    add("engine.discovery", true, "implemented", "", {"probe.plan", "probe.run", "trace.start", "trace.status", "trace.stop"});
    why.clear();
    const bool plOk = poolsAvailable(&why);
    add("engine.pools", plOk, "implemented", why, {"world.pools", "pools.walk"});
    why.clear();
    const bool hkOk = hooksMemAvailable(&why);
    add("engine.hooks", hkOk, "implemented", why, {"hook.status", "hook.watch", "hook.unwatch", "hook.stop", "hook.override", "hook.events", "hook.read", "hook.list", "hook.clear", "native.callDirect"});
    add("engine.mem", true, "implemented", "", {"mem.base", "mem.module", "mem.read", "mem.write", "mem.scan", "mem.deref"});

    // What registered modules provide (several may add to one provider).
    for (const auto& m : registeredModules()) {
        why.clear();
        const bool avail = !m.available || m.available(&why);
        const Json* had = providers.get(m.provider.c_str());
        Json opArr = had && had->get("ops") ? *had->get("ops") : Json::array();
        for (const OpInfo& o : m.ops) opArr.push(o.name);
        Json p = Json::object().set("available", avail && (!had || had->boolean("available", true))).set("level", "implemented").set("ops", std::move(opArr));
        if (!avail && !why.empty()) p.set("reason", why);
        providers.set(m.provider.c_str(), std::move(p));
    }

    return Json::object()
        .set("instance", g_instanceId)
        .set("protocol", kProtocolVersion)
        .set("version", kRuntimeVersion)
        .set("capabilityRev", kCapabilityRevision)
        .set("build", double(gameBuild()))
        .set("simulator", simAdapter() != nullptr)
        .set("providers", std::move(providers));
}

Json opDescribe(const Json& req, std::string& err) {
    const std::string op = req.str("name");
    if (op.empty()) { err = "describe: \"name\" is required"; return {}; }
    Json d = Json::object().set("name", op).set("supported", isRuntimeOp(op));
    if (const OpInfo* info = findRegisteredOp(op)) {
        d.set("provider", registeredModules()[registeredOps()[op].first].provider).set("params", info->params).set("verification", info->verification).set("mayPark", info->mayPark);
        return d;
    }
    if (op == "spawn.create") {
        d.set("provider", "engine.spawn").set("params", Json::object().set("kind", "ped|vehicle|object").set("model", "name or 0x key").set("at", "[x,y,z]").set("heading", "degrees").set("keepPrevious", "bool").set("inside", "bool")).set("verification", "existence, model, visibility, placement");
    } else if (op == "spawn.many") {
        d.set("provider", "engine.spawn")
            .set("params", Json::object()
                               .set("kind", "ped|vehicle|object")
                               .set("slots", "[{ model, look, pos, heading, tags }] (at most 256), or \"models\": [name], or \"model\" + \"count\"")
                               .set("look", "look index, 0x look id or name for every ped; \"looks\": one per slot (cycled)")
                               .set("anchor", "me|camera: where the formation goes when \"at\" is absent")
                               .set("at", "[x,y,z]")
                               .set("heading", "degrees")
                               .set("distance", "meters ahead of the anchor")
                               .set("formation", "line|grid|circle|arc")
                               .set("spacing", "meters")
                               .set("cols", "grid columns")
                               .set("positions", "[[x,y,z]] instead of a formation")
                               .set("facing", "me|camera|oppositeView|[x,y,z]")
                               .set("groundSnap", "bool: each slot stands on the ground under it")
                               .set("calm", "bool: peds neither flee nor panic")
                               .set("hold", "bool: peds stand still, frozen")
                               .set("persistent", "bool")
                               .set("tags", "string[]")
                               .set("async", "bool"))
            .set("verification", "per slot: existence, visibility, placement, heightAboveGroundM, look outcome; in the game a batch of more than 8, or one with looks or groundSnap, runs over frames");
    } else if (op == "ped.calm") {
        d.set("provider", "engine.tasks").set("params", Json::object().set("ped", "ped handle").set("freeze", "bool").set("clearTasks", "bool: also drop a flee or combat task it already has")).set("verification", "IS_PED_FLEEING readback");
    } else if (op == "ped.scenario") {
        d.set("provider", "engine.tasks").set("params", Json::object().set("ped", "ped handle").set("scenario", "name or 0x hash").set("pos", "[x,y,z]").set("heading", "degrees").set("enter", "bool").set("freeze", "bool: frozen once the scenario runs").set("waitMs", "how long to watch for it starting (default 600, at most 3000)")).set("verification", "IS_PED_ACTIVE_IN_SCENARIO or PED_HAS_USE_SCENARIO_TASK within waitMs");
    } else if (op == "entity.move") {
        d.set("provider", "engine.ledger").set("params", Json::object().set("entity", "handle").set("pos", "[x,y,z]").set("heading", "degrees")).set("verification", "horizontalErrorM <= 0.35, verticalErrorM <= 0.15, headingDiffDeg <= 3");
    } else if (op == "entity.face") {
        d.set("provider", "engine.ledger").set("params", Json::object().set("entity", "handle").set("heading", "degrees").set("target", "entity or [x,y,z]").set("toleranceDeg", "degrees (default 3)").set("clearTasks", "bool").set("freeze", "bool")).set("verification", "GET_ENTITY_HEADING within toleranceDeg");
    } else if (op == "group.apply") {
        d.set("provider", "engine.groups").set("params", Json::object().set("name", "group").set("action", "hold|release|face|scenario|stop|freeze|calm|delete|strip")).set("verification", "verified only when every member is; verifiedCount, dispatchedCount, partialCount, failedCount");
    } else if (op == "group.layout") {
        d.set("provider", "engine.groups").set("params", Json::object().set("name", "group").set("formation", "line|grid|circle|arc").set("at", "[x,y,z]").set("heading", "degrees").set("spacing", "meters").set("cols", "grid columns").set("groundSnap", "bool").set("facing", "me|oppositeView")).set("verification", "entity.move readback per member");
    } else if (op == "operation.get" || op == "operation.cancel") {
        d.set("provider", "runtime.core").set("params", Json::object().set("operationId", "the id an op answered with for async: true")).set("verification", "the operation's state, and its result once it ended");
    } else if (op == "world.teleport") {
        d.set("provider", "engine.world").set("params", Json::object().set("pos", "[x,y] or [x,y,z] (z: height hint)").set("exact", "bool").set("layer", "auto|nearest|ground|street|inside|roof|top|water").set("near", "height hint").set("timeoutMs", "500..15000").set("holdMs", "200..8000").set("watchMs", "500..5000").set("rollback", "bool").set("air", "bool: placed at [x,y,z] in the air on purpose, not watched, not rolled back").set("entity", "optional handle")).set("verification", "layered landing: surface stack probed, layer chosen and named, interior pinned, held until collision loads or the floor probes steady, then watched; a fall is failed with the end position and rolled back (held at the origin until it loads); air: held until collision loads, released, height above the surface below reported");
    } else if (op == "metaped.strip" || op == "metaped.batch") {
        d.set("provider", "engine.metaped").set("params", Json::object().set("entities", "handle[]").set("categories", "optional category hashes/names")).set("verification", "shared settling + component readback");
    } else if (op == "looks.list") {
        d.set("provider", "engine.looks").set("params", Json::object().set("ped", "ped handle (its own model's looks)").set("model", "model name or 0x key, instead of a ped")).set("verification", "look table read: ends at id 0, another filing hash or the first id again");
    } else if (op == "looks.apply") {
        d.set("provider", "engine.looks").set("params", Json::object().set("ped", "ped handle").set("index", "look index from looks.list").set("donorModel", "optional model whose look goes on").set("async", "bool")).set("verification", "files requested and polled resident, ped re-resolved per dressing call, component readback");
    } else if (op == "protagonist.switch") {
        d.set("provider", "engine.protagonist").set("params", Json::object().set("to", "jason|lucia|other (default other)").set("async", "bool")).set("verification", "PLAYER_PED_ID + persistent-character ped, position and heading readback");
    } else if (op == "camera.lookAt") {
        d.set("provider", "engine.camera").set("params", Json::object().set("target", "entity or [x,y,z]").set("distance", "meters").set("height", "meters").set("fov", "degrees")).set("verification", "IS_CAM_RENDERING + exclusive camera lease");
    } else {
        d.set("provider", "runtime").set("verification", "envelope state + per-op readback");
    }
    return d;
}

Json opRuntimeStats() {
    return Json::object()
        .set("instance", g_instanceId)
        .set("build", double(gameBuild()))
        .set("uptimeMs", std::floor(nowMs() - g_startedMs))
        .set("frameMs", g_lastFrameMs)
        .set("activeRuns", double(g_activeRuns))
        .set("runningJobs", double(g_runningJobs))
        .set("totalOps", double(g_totalOps))
        .set("failedOps", double(g_failedOps))
        .set("ledgerActive", double(ledgerActive().size()))
        .set("activeLeases", double(g_leases.size()))
        .set("operations", double(g_ops.size()))
        .set("memoryQueries", regionStats());
}

// ---- Protocol 4 Op Classification & Dispatch ------------------------------------------------
bool isRuntimeOp(const std::string& op) {
    static const std::set<std::string> kOps = {
        "capabilities", "describe", "operation.get", "operation.cancel", "operation.list",
        "evidence.list", "runtime.stats",
        "entity.resolve", "entity.inspect", "entity.inspectMany", "entity.track", "entity.release",
        "entity.delete", "entity.move", "entity.face", "entity.freeze", "entity.heal",
        "entity.attach", "entity.detach", "entity.attachments",
        "ledger.list", "ledger.delta", "ledger.prune", "client.addressed",
        "spawn.create", "spawn.many", "spawn.list",
        "world.discover", "world.ground", "world.teleport", "world.scenarios", "world.pools", "pools.walk",
        "metaped.inspect", "metaped.components", "metaped.probe", "metaped.equip",
        "metaped.remove", "metaped.strip", "metaped.restore", "metaped.batch",
        "policy.set", "policy.get",
        "looks.list", "looks.apply", "looks.copy",
        "body.schema", "body.read", "body.apply", "body.reset",
        "protagonist.switch",
        "vehicle.parts", "vehicle.slots", "vehicle.fit", "vehicle.removePart",
        "vehicle.presets", "vehicle.applyPreset", "vehicle.paint", "vehicle.snapshot", "vehicle.restore",
        "ped.hold", "ped.release", "ped.face", "ped.scenario", "ped.scenarioState",
        "ped.stop", "ped.drive", "ped.fly", "ped.behavior", "ped.calm", "ped.suspicion", "stealth.set", "ped.giveWeapon",
        "blip.add", "blip.update", "blip.remove",
        "group.create", "group.apply", "group.layout", "group.inspect", "group.destroy",
        "scene.start", "scene.status", "scene.stop",
        "camera.acquire", "camera.lookAt", "camera.status", "camera.release",
        "script.threads", "script.describe", "script.start", "script.status", "script.stop",
        "script.types", "script.type", "object.describe", "object.release", "object.methods",
        "anim.dictionary", "anim.play", "anim.state",
        "animscene.describe", "animscene.create", "animscene.find", "animscene.bind", "animscene.start", "animscene.state", "animscene.stop",
        "scenario.find", "scenario.inspect", "scenario.use",
        "probe.plan", "probe.run",
        "trace.start", "trace.status", "trace.stop",
        "hook.status", "hook.watch", "hook.unwatch", "hook.stop", "hook.override",
        "hook.events", "hook.read", "hook.list", "hook.clear", "native.callDirect",
        "mem.base", "mem.module", "mem.read", "mem.write", "mem.scan", "mem.deref"
    };
    return kOps.count(op) > 0 || findRegisteredOp(op) != nullptr;
}

bool isAsyncRuntimeOp(const std::string& op) {
    // Ops that return an async operation id when requested with "async": true (or naturally multi-frame).
    return op == "metaped.strip" || op == "metaped.batch" || op == "world.teleport" || op == "looks.apply" ||
           op == "looks.copy" || op == "protagonist.switch" || op == "spawn.many" || op == "ped.scenario" ||
           op == "group.apply" || op == "script.start" || op == "anim.dictionary" || op == "anim.play" || op == "ped.giveWeapon" || op == "spawn.create" ||
           (findRegisteredOp(op) && findRegisteredOp(op)->mayPark);
}

bool startRuntimeOp(const std::string& op, const Json& req, int connId, uint64_t connGen,
                    std::string& opIdOut, Json& immediateOut, std::string& err) {
    // Dispatch synchronously or kick off async op if the handler created one.
    immediateOut = dispatchRuntimeOp(op, req, connId, connGen, err);
    if (!err.empty()) return false;
    if (immediateOut.isObj() && immediateOut.str("_asyncOpId").size() > 0) {
        opIdOut = immediateOut.str("_asyncOpId");
        immediateOut = Json();
    }
    return true;
}

static bool dispatchRuntimeOpInner(const std::string& op, const Json& req, int connId, uint64_t connGen,
                                   Json& res, std::string& err) {
    // Split into flat checks (no 128+ nested else-if chain -> avoids MSVC C1061).
    if (op == "capabilities") { res = opCapabilities(); return true; }
    if (op == "describe") { res = opDescribe(req, err); return true; }
    if (op == "operation.get") { res = operationGet(req.has("operationId") ? req.str("operationId") : req.str("id"), err); return true; }
    if (op == "operation.cancel") { res = operationCancel(req.has("operationId") ? req.str("operationId") : req.str("id"), err); return true; }
    if (op == "operation.list") { res = operationList(); return true; }
    if (op == "evidence.list") { res = evidenceList(); return true; }
    if (op == "runtime.stats") { res = opRuntimeStats(); return true; }

    // Ledger, Entities, Spawning & World
    if (op == "entity.resolve") { res = opEntityResolve(req, err); return true; }
    if (op == "entity.inspect") { res = opEntityInspect(req, err); return true; }
    if (op == "entity.inspectMany") { res = opEntityInspectMany(req, err); return true; }
    if (op == "entity.track") { res = opEntityTrack(req, err); return true; }
    if (op == "entity.release") { res = opEntityRelease(req, err); return true; }
    if (op == "entity.delete") { res = req.boolean("immediate", false) ? opEntityDelete(req, err) : opEntityDeleteSettled(req, connId, connGen, err); return true; }
    if (op == "entity.move") { res = req.boolean("immediate", false) ? opEntityMove(req, err) : opEntityMoveSettled(req, connId, connGen, err); return true; }
    if (op == "entity.face") { res = req.boolean("immediate", false) ? opEntityFace(req, err) : opEntityFaceSettled(req, connId, connGen, err); return true; }
    if (op == "entity.freeze") { res = opEntityFreeze(req, err); return true; }
    if (op == "entity.heal") { res = opEntityHeal(req, err); return true; }
    if (op == "entity.attach") { res = opEntityAttach(req, err); return true; }
    if (op == "entity.detach") { res = opEntityDetach(req, err); return true; }
    if (op == "entity.attachments") { res = opEntityAttachments(req, err); return true; }
    if (op == "ledger.list") { res = opLedgerList(req); return true; }
    if (op == "ledger.delta") { res = opLedgerDelta(req); return true; }
    if (op == "ledger.prune") { res = opLedgerPrune(); return true; }
    if (op == "client.addressed") { res = opClientAddressed(req, err); return true; }
    if (op == "spawn.create") { res = opSpawnCreate(req, connId, connGen, err); return true; }
    if (op == "spawn.many") { res = opSpawnMany(req, connId, connGen, err); return true; }
    if (op == "spawn.list") { res = opSpawnList(req); return true; }
    if (op == "world.discover") { res = opWorldDiscover(req, err); return true; }
    if (op == "world.ground") { res = opWorldGround(req, err); return true; }
    if (op == "world.teleport") { res = opWorldTeleport(req, connId, connGen, err); return true; }
    if (op == "world.scenarios") { res = opWorldScenarios(req, err); return true; }
    if (op == "world.pools" || op == "pools.walk") { res = opWorldPools(req, err); return true; }

    // MetaPed, Looks, Body ECS, Protagonist, Vehicle Mods
    if (op == "metaped.inspect") { res = opMetaPedInspect(req, err); return true; }
    if (op == "metaped.components") { res = opMetaPedComponents(req, err); return true; }
    if (op == "metaped.probe") { res = opMetaPedProbe(req, err); return true; }
    if (op == "metaped.equip") { res = opMetaPedEquip(req, err); return true; }
    if (op == "metaped.remove") { res = opMetaPedRemove(req, err); return true; }
    if (op == "metaped.strip") { res = opMetaPedStrip(req, err); return true; }
    if (op == "metaped.restore") { res = opMetaPedRestore(req, err); return true; }
    if (op == "metaped.batch") { res = opMetaPedBatch(req, err); return true; }
    if (op == "policy.set") { res = opPolicySet(req, err); return true; }
    if (op == "policy.get") { res = opPolicyGet(req, err); return true; }
    if (op == "looks.list") { res = opLooksList(req, err); return true; }
    if (op == "looks.apply") { res = opLooksApply(req, err); return true; }
    if (op == "looks.copy") { res = opLooksCopy(req, err); return true; }
    if (op == "body.schema") { res = opBodySchema(req, err); return true; }
    if (op == "body.read") { res = opBodyRead(req, err); return true; }
    if (op == "body.apply") { res = opBodyApply(req, err); return true; }
    if (op == "body.reset") { res = opBodyReset(req, err); return true; }
    if (op == "protagonist.switch") { res = opProtagonistSwitch(req, connId, connGen, err); return true; }
    if (op == "vehicle.parts") { res = opVehicleParts(req, err); return true; }
    if (op == "vehicle.slots") { res = opVehicleSlots(req, err); return true; }
    if (op == "vehicle.fit") { res = opVehicleFit(req, err); return true; }
    if (op == "vehicle.removePart") { res = opVehicleRemovePart(req, err); return true; }
    if (op == "vehicle.presets") { res = opVehiclePresets(req, err); return true; }
    if (op == "vehicle.applyPreset") { res = opVehicleApplyPreset(req, err); return true; }
    if (op == "vehicle.paint") { res = opVehiclePaint(req, err); return true; }
    if (op == "vehicle.snapshot") { res = opVehicleSnapshot(req, err); return true; }
    if (op == "vehicle.restore") { res = opVehicleRestore(req, err); return true; }

    // Tasks, Calm, Suspicion, Blips, Groups, Scenes, Camera, Rules
    if (op == "ped.hold") { res = opPedHold(req, err); return true; }
    if (op == "ped.release") { res = opPedRelease(req, err); return true; }
    if (op == "ped.face") { res = req.boolean("immediate", false) ? opPedFace(req, err) : opEntityFaceSettled(req, connId, connGen, err); return true; }
    if (op == "ped.scenario") { res = opPedScenario(req, err); return true; }
    if (op == "ped.scenarioState") { res = opPedScenarioState(req, err); return true; }
    if (op == "ped.stop") { res = opPedStop(req, err); return true; }
    if (op == "ped.drive") { res = opPedDrive(req, err); return true; }
    if (op == "ped.fly") { res = opPedFly(req, err); return true; }
    if (op == "ped.behavior") { res = opPedBehavior(req, err); return true; }
    if (op == "ped.calm") { res = opPedCalm(req, err); return true; }
    if (op == "ped.suspicion") { res = opPedSuspicion(req, err); return true; }
    if (op == "stealth.set") { res = opStealthSet(req, err); return true; }
    if (op == "ped.giveWeapon") { res = opPedGiveWeapon(req, connId, connGen, err); return true; }
    if (op == "blip.add") { res = opBlipAdd(req, connId, connGen, err); return true; }
    if (op == "blip.update") { res = opBlipUpdate(req, connId, connGen, err); return true; }
    if (op == "blip.remove") { res = opBlipRemove(req, connId, connGen, err); return true; }
    if (op == "group.create") { res = opGroupCreate(req, err); return true; }
    if (op == "group.apply") { res = opGroupApply(req, err); return true; }
    if (op == "group.layout") { res = opGroupLayout(req, err); return true; }
    if (op == "group.inspect") { res = opGroupInspect(req, err); return true; }
    if (op == "group.destroy") { res = opGroupDestroy(req, err); return true; }
    if (op == "scene.start") { res = opSceneStart(req, err); return true; }
    if (op == "scene.status") { res = opSceneStatus(req, err); return true; }
    if (op == "scene.stop") { res = opSceneStop(req, err); return true; }
    if (op == "camera.acquire") { res = opCameraAcquire(req, connId, connGen, err); return true; }
    if (op == "camera.lookAt") { res = opCameraLookAt(req, connId, connGen, err); return true; }
    if (op == "camera.status") { res = opCameraStatus(req, err); return true; }
    if (op == "camera.release") { res = opCameraRelease(req, connId, connGen, err); return true; }

    // Script VM, AnimScenes, Scenarios, Probes, Trace
    if (op == "script.threads") { res = opScriptThreads(req, err); return true; }
    if (op == "script.describe") { res = opScriptDescribe(req, err); return true; }
    if (op == "script.start") { res = opScriptStart(req, err); return true; }
    if (op == "script.status") { res = opScriptStatus(req, err); return true; }
    if (op == "script.stop") { res = opScriptStop(req, err); return true; }
    if (op == "script.types") { res = opScriptTypes(req, err); return true; }
    if (op == "script.type") { res = opScriptType(req, err); return true; }
    if (op == "object.describe") { res = opObjectDescribe(req, err); return true; }
    if (op == "object.release") { res = opObjectRelease(req, err); return true; }
    if (op == "object.methods") { res = opObjectMethods(req, err); return true; }
    if (op == "anim.dictionary") { res = opAnimDictionary(req, err); return true; }
    if (op == "anim.play") { res = opAnimPlay(req, err); return true; }
    if (op == "anim.state") { res = opAnimState(req, err); return true; }
    if (op == "animscene.describe") { res = opAnimSceneDescribe(req, err); return true; }
    if (op == "animscene.create") { res = opAnimSceneCreate(req, err); return true; }
    if (op == "animscene.find") { res = opAnimSceneFind(req, err); return true; }
    if (op == "animscene.bind") { res = opAnimSceneBind(req, err); return true; }
    if (op == "animscene.start") { res = opAnimSceneStart(req, err); return true; }
    if (op == "animscene.state") { res = opAnimSceneState(req, err); return true; }
    if (op == "animscene.stop") { res = opAnimSceneStop(req, err); return true; }
    if (op == "scenario.find") { res = opScenarioFind(req, err); return true; }
    if (op == "scenario.inspect") { res = opScenarioInspect(req, err); return true; }
    if (op == "scenario.use") { res = opScenarioUse(req, err); return true; }
    if (op == "probe.plan") { res = opProbePlan(req, err); return true; }
    if (op == "probe.run") { res = opProbeRun(req, err); return true; }
    if (op == "trace.start") { res = opTraceStart(req, connId, connGen, err); return true; }
    if (op == "trace.status") { res = opTraceStatus(req, connId, connGen); return true; }
    if (op == "trace.stop") { res = opTraceStop(req, connId, connGen, err); return true; }

    // VM native wiretap hooks, direct SEH native calls, and memory workbench
    if (op == "hook.status") { res = opHookStatus(req, err); return true; }
    if (op == "hook.watch") { res = opHookWatch(req, connId, connGen, err); return true; }
    if (op == "hook.unwatch" || op == "hook.stop") { res = opHookUnwatch(req, connId, connGen, err); return true; }
    if (op == "hook.override") { res = opHookOverride(req, connId, connGen, err); return true; }
    if (op == "hook.events" || op == "hook.read") { res = opHookEvents(req, connId, connGen, err); return true; }
    if (op == "hook.list") { res = opHookList(req, connId, connGen, err); return true; }
    if (op == "hook.clear") { res = opHookClear(req, connId, connGen, err); return true; }
    if (op == "native.callDirect") { res = opNativeCallDirect(req, err); return true; }
    if (op == "mem.base" || op == "mem.module") { res = opMemBase(req, err); return true; }
    if (op == "mem.read") { res = opMemRead(req, err); return true; }
    if (op == "mem.write") { res = opMemWrite(req, err); return true; }
    if (op == "mem.scan") { res = opMemScan(req, err); return true; }
    if (op == "mem.deref") { res = opMemDeref(req, err); return true; }
    if (const OpInfo* info = findRegisteredOp(op)) {
        const RegisteredModule& mod = registeredModules()[registeredOps()[op].first];
        std::string why;
        if (info->judge && !info->judge(req, err)) return true;
        if (mod.available && !mod.available(&why)) {
            res = envelope("unsupported", mod.provider, "", Json(), Json(), {}, why.empty() ? "not available in this game build" : why);
            return true;
        }
        res = info->fn(req, connId, connGen, err);
        return true;
    }
    return false;
}

namespace {
std::map<std::pair<int, uint64_t>, std::string> g_connClients;
std::string g_requestClient;
struct Stay { std::string client, title; };
std::map<std::pair<int, uint64_t>, Stay> g_stays;  // the connections that are there now
}  // namespace

bool runtimeNameConn(int connId, uint64_t connGen, const std::string& label) {
    if (connId < 0) return false;
    const auto key = std::make_pair(connId, connGen);
    if (g_connClients.count(key)) return false;
    // A slot's earlier generations are gone for good: forget them.
    for (auto it = g_connClients.begin(); it != g_connClients.end();)
        it = (it->first.first == connId) ? g_connClients.erase(it) : std::next(it);
    std::string clean;
    for (char ch : label)
        if (clean.size() < 64 && (std::isalnum(static_cast<unsigned char>(ch)) || ch == '-' || ch == '_' || ch == '.' || ch == ':'))
            clean += ch;
    g_connClients[key] = clean;
    return true;
}

std::string runtimeConnClient(int connId, uint64_t connGen) {
    const auto it = g_connClients.find(std::make_pair(connId, connGen));
    return it == g_connClients.end() ? std::string() : it->second;
}

std::string runtimeWho(int connId, uint64_t connGen) {
    if (connId < 0) return "a job of the addon";
    const std::string name = runtimeConnClient(connId, connGen);
    return name.empty() ? "a client without a name (connection " + std::to_string(connId) + ")" : "client \"" + name + "\"";
}

const std::string& runtimeRequestClient() { return g_requestClient; }

void runtimeStaysGone(int connId, uint64_t connGen) { g_stays.erase(std::make_pair(connId, connGen)); }
void runtimeStays(int connId, uint64_t connGen, const std::string& title) {
    const std::string client = runtimeConnClient(connId, connGen);
    if (client.rfind("stay:", 0) == 0) g_stays[std::make_pair(connId, connGen)] = Stay{client, title.substr(0, 120)};
}
std::string runtimeStaysFor(const std::string& owner) {
    // The resident program itself ("stay:resident") tidies up after all of them.
    if (owner.rfind("stay:", 0) != 0 || owner == g_requestClient || g_requestClient == "stay:resident") return {};
    for (const auto& kv : g_stays)
        if (kv.second.client == owner) return kv.second.title.empty() ? "a rule that stays" : "\"" + kv.second.title + "\"";
    return {};
}
std::vector<std::string> runtimeStaying() {
    std::vector<std::string> out;
    for (const auto& kv : g_stays)
        if (!kv.second.title.empty()) out.push_back(kv.second.title);
    return out;
}

namespace {
struct Addressed {
    std::vector<std::string> order;
    std::set<std::string> seen;
    // Per handle, what addressed it: the id of each native ("0x...") and the name of each operation (with its
    // action, "anim.play:status") it appeared in, newest 24 kinds. Reading a thing and directing it are not the
    // same, and whoever asks can tell them apart by these.
    std::map<std::string, std::vector<std::string>> by;
    uint64_t dropped = 0;
};
std::map<std::string, Addressed> g_addressed;
bool hexDigit(char c) { return std::isxdigit(static_cast<unsigned char>(c)) != 0; }
}  // namespace

namespace {
void noteHandles(Addressed& a, const std::string& text, const std::vector<std::string>& labels) {
    // A handle in a request is the text 0x<8..16 hex>:0x<1..16 hex> (an operation's own fields), or the two cells of
    // a native call's entity argument, "0x<16 hex>","0x<1..16 hex>". What is not an entity is dropped when the list
    // is read (opClientAddressed keeps the handles that exist).
    for (size_t i = 0; i + 5 < text.size(); ++i) {
        if (text[i] != '0' || (text[i + 1] != 'x' && text[i + 1] != 'X')) continue;
        if (i > 0 && std::isalnum(static_cast<unsigned char>(text[i - 1]))) continue;
        size_t j = i + 2;
        while (j < text.size() && hexDigit(text[j])) ++j;
        const size_t n1 = j - (i + 2);
        // Where the second half starts: after ":0x", or after "," between two quoted cells.
        size_t second = 0;
        if (n1 >= 8 && n1 <= 16 && j + 3 < text.size() && text[j] == ':' && text[j + 1] == '0' && (text[j + 2] == 'x' || text[j + 2] == 'X')) second = j + 3;
        else if (n1 == 16 && j < text.size() && text[j] == '"') {
            size_t q = j + 1;
            while (q < text.size() && (text[q] == ' ' || text[q] == ',')) ++q;
            if (q + 3 < text.size() && text[q] == '"' && text[q + 1] == '0' && (text[q + 2] == 'x' || text[q + 2] == 'X')) second = q + 3;
        }
        if (!second) { i = j; continue; }
        size_t k = second;
        while (k < text.size() && hexDigit(text[k])) ++k;
        const size_t n2 = k - second;
        if (n2 < 1 || n2 > 16) { i = k; continue; }
        std::string h = "0x";
        for (size_t q = i + 2; q < j; ++q) h += static_cast<char>(std::toupper(static_cast<unsigned char>(text[q])));
        h += ":0x";
        for (size_t q = second; q < k; ++q) h += static_cast<char>(std::toupper(static_cast<unsigned char>(text[q])));
        if (a.seen.insert(h).second) {
            a.order.push_back(h);
            if (a.order.size() > 512) { a.seen.erase(a.order.front()); a.by.erase(a.order.front()); a.order.erase(a.order.begin()); ++a.dropped; }
        }
        std::vector<std::string>& by = a.by[h];
        for (const std::string& l : labels) {
            if (l.empty() || std::find(by.begin(), by.end(), l) != by.end()) continue;
            by.push_back(l);
            if (by.size() > 24) by.erase(by.begin());
        }
        i = k;
    }
}
// What a request is, for the record: a native's id, or the operation with its action.
std::string labelOf(const Json& n) {
    const std::string op = n.str("op"), id = n.str("id"), action = n.str("action");
    if ((op.empty() || op == "call") && id.size() > 2 && id[0] == '0' && (id[1] == 'x' || id[1] == 'X')) return id;
    if (op == "call") { const std::string m = n.str("method"); return m.empty() ? std::string("call") : "method:" + m; }
    if (op.empty()) return {};
    return action.empty() ? op : op + ":" + action;
}
void collectLabels(const Json& n, std::vector<std::string>& out, int depth) {
    if (depth > 6 || out.size() >= 24) return;
    if (n.isObj()) {
        const std::string l = labelOf(n);
        if (!l.empty() && std::find(out.begin(), out.end(), l) == out.end()) out.push_back(l);
        for (const auto& kv : n.o) collectLabels(kv.second, out, depth + 1);
    } else if (n.isArr()) for (const Json& c : n.a) collectLabels(c, out, depth + 1);
}
// One request and the requests inside it. A container (batch, multi) passes each step on by itself, so a handle
// carries the name of the step it stands in. Anything else that holds steps of its own (each, until, a job) is one
// unit: its entities are named in one place and its calls in another, so every handle in it carries every label.
void noteRequest(Addressed& a, const Json& n, int depth) {
    if (!n.isObj() || depth > 4) return;
    const std::string op = n.str("op");
    if (op == "batch" || op == "multi") {
        const Json* steps = n.get(op == "batch" ? "steps" : "items");
        if (steps && steps->isArr()) for (const Json& s : steps->a) noteRequest(a, s, depth + 1);
        return;
    }
    // Being shown a list is not addressing what is on it.
    static const std::set<std::string> kListings = {
        "hello", "ping", "capabilities", "describe", "ledger.list", "ledger.delta", "ledger.prune", "spawn.list",
        "client.addressed", "world.discover", "world.pools", "pools.walk", "nearby", "runtime.stats", "evidence.list"};
    if (kListings.count(op)) return;
    std::vector<std::string> labels;
    collectLabels(n, labels, 0);
    noteHandles(a, n.dump(), labels);
}
} // namespace

void runtimeNoteAddressed(int connId, uint64_t connGen, const Json& req) {
    if (connId < 0) return;
    const std::string client = runtimeConnClient(connId, connGen);
    if (client.empty()) return;
    if (!g_addressed.count(client) && g_addressed.size() >= 128) g_addressed.erase(g_addressed.begin());
    noteRequest(g_addressed[client], req, 0);
}

Json opClientAddressed(const Json& req, std::string& err) {
    const std::string client = req.str("client");
    if (client.empty()) { err = "client.addressed: \"client\" is the name a client gave the game"; return {}; }
    Json handles = Json::array(), by = Json::object();
    uint64_t dropped = 0;
    const auto it = g_addressed.find(client);
    int gone = 0;
    if (it != g_addressed.end()) {
        for (const std::string& h : it->second.order) {
            // Only what is an entity now: a pair of cells that only looked like a handle, or an entity since deleted, is left out.
            Ent e{};
            std::string why;
            if (parseReqEnt(Json::object().set("entity", h), "entity", e, why) && entityExists(e)) {
                handles.push(entStr(e));
                Json kinds = Json::array();
                const auto b = it->second.by.find(h);
                if (b != it->second.by.end()) for (const std::string& l : b->second) kinds.push(l);
                by.set(entStr(e).c_str(), std::move(kinds));
            } else ++gone;
        }
        dropped = it->second.dropped;
    }
    return Json::object().set("client", client).set("handles", std::move(handles)).set("by", std::move(by)).set("dropped", double(dropped)).set("gone", gone);
}

RequestClientScope::RequestClientScope(int connId, uint64_t connGen) {
    if (connId < 0) return;
    prev_ = g_requestClient;
    g_requestClient = runtimeConnClient(connId, connGen);
    set_ = true;
}
RequestClientScope::RequestClientScope(const std::string& label) : prev_(g_requestClient), set_(true) { g_requestClient = label; }
RequestClientScope::~RequestClientScope() {
    if (set_) g_requestClient = prev_;
}

// What is read out of the game's memory the simulator has no memory for: its ViceHook.dll answers some of it instead
// (tools/sim/truth/ops.h), in the same shape. Its answers never say "verified" of something it does not act out.
bool simAnswers(const std::string& op, const Json& req, Json& res, std::string& err) {
    if (!simAdapter()) return false;
    using Put = void (*)(const char*, void*);
    static const auto ask = reinterpret_cast<BOOL (*)(const char*, const char*, Put, void*)>(reinterpret_cast<void*>(GetProcAddress(GetModuleHandleW(L"ViceHook.dll"), "auteurSimAnswer")));
    std::string text, bad;
    if (!ask || !ask(op.c_str(), req.dump().c_str(), [](const char* json, void* to) { *static_cast<std::string*>(to) = json; }, &text)) return false;
    Json a;
    if (!Json::parse(text, a, bad)) return false;
    for (const auto& field : req.o) field.second.read = true;
    if (a.has("err")) { err = a.str("err"); return true; }
    const Json* value = a.get("value");
    res = envelope(a.str("state"), "simulator", "", value ? *value : Json(), Json::object().set("method", "simulated"), {}, a.str("reason"));
    return true;
}

Json dispatchRuntimeOp(const std::string& op, const Json& req, int connId, uint64_t connGen, std::string& err) {
    RequestClientScope client(connId, connGen);
    ++g_totalOps;
    setMarkerContext(op.c_str(), "dispatch", "");
    Json res;
    if (!simAnswers(op, req, res, err) && !dispatchRuntimeOpInner(op, req, connId, connGen, res, err)) {
        err = "unknown runtime op \"" + op + "\"";
    }

    clearMarkerContext();
    if (!err.empty()) ++g_failedOps;
    if (op != "trace.start" && op != "trace.status" && op != "trace.stop") {
        traceRecordOp(op, req, res, err.empty());
    }
    return res;
}

}  // namespace ks
