// Auteur - Named Groups, Formations, Scene Lifecycle, and Declarative Reactive Rules.
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"

#include <algorithm>
#include <cmath>
#include <map>
#include <memory>

namespace ks {
namespace {

constexpr float kDegToRad = 0.017453292519943295f;
constexpr float kRadToDeg = 57.29577951308232f;

struct Group {
    std::string name;
    std::vector<Ent> members;
    double createdAt = 0;
};
std::map<std::string, Group> g_groups;
uint64_t g_groupSeq = 0;

struct Scene {
    std::string name;
    std::vector<std::string> groups;
    std::vector<Ent> ownedEntities;
    std::vector<std::string> rules;
    std::string state = "running";
    double startedAt = 0;
};
std::map<std::string, Scene> g_scenes;

struct Rule {
    std::string name;
    int connId = -1;
    uint64_t connGen = 0;
    std::string state = "running";  // running, done, stopped, timed_out
    std::string triggerType;        // near | far | dead | native
    Ent subject;
    Vec3 point{};
    float radius = 10.0f;
    uint64_t nativeId = 0;
    std::vector<uint64_t> nativeArgs;
    std::string cmp = "==";
    double targetVal = 1.0;
    std::string edge = "rising";    // rising | falling | level
    bool prevCond = false;
    bool hasPrev = false;
    double cooldownMs = 500.0;
    double debounceMs = 0.0;
    double condTrueSince = 0.0;
    double lastFiredMs = -1e9;
    int maxFires = 1;
    int fires = 0;
    double endAtMs = 0.0;
    Json actions;  // array of {op, ...}
    std::map<std::string, double> vars;
};
std::map<std::string, Rule> g_rules;

bool evalCmp(double lhs, const std::string& cmp, double rhs) {
    if (cmp == "==") return lhs == rhs;
    if (cmp == "!=") return lhs != rhs;
    if (cmp == "<") return lhs < rhs;
    if (cmp == "<=") return lhs <= rhs;
    if (cmp == ">") return lhs > rhs;
    if (cmp == ">=") return lhs >= rhs;
    return false;
}

bool evalRuleCond(Rule& r) {
    if (r.triggerType == "near" || r.triggerType == "far") {
        Ent who = r.subject;
        if (!who.valid()) callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &who);
        if (!entityExists(who)) return false;
        Vec3 pos{};
        uint64_t a3[3] = {who.a, who.b, 0};
        if (!callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &pos)) return false;
        const float d = dist3(pos, r.point);
        return r.triggerType == "near" ? (d <= r.radius) : (d >= r.radius);
    }
    if (r.triggerType == "dead") {
        if (!entityExists(r.subject)) return true;
        bool dead = false;
        uint64_t a2[2] = {r.subject.a, r.subject.b};
        callBool(b1794606036::nat::kIsEntityDead, a2, 2, &dead);
        return dead;
    }
    if (r.triggerType == "native" && r.nativeId) {
        uint64_t out[16] = {};
        if (rawCall(r.nativeId, r.nativeArgs.data(), r.nativeArgs.size(), out) != 0) return false;
        return evalCmp(double(static_cast<int32_t>(out[0] & 0xFFFFFFFFull)), r.cmp, r.targetVal);
    }
    return false;
}

Json ruleJson(const Rule& r) {
    return Json::object()
        .set("name", r.name)
        .set("state", r.state)
        .set("trigger", r.triggerType)
        .set("edge", r.edge)
        .set("fires", r.fires)
        .set("maxFires", r.maxFires);
}

}  // namespace

void groupsClearAll() { g_groups.clear(); g_scenes.clear(); }
void rulesStopAll() {
    for (auto& kv : g_rules) if (kv.second.state == "running") kv.second.state = "stopped";
}

void tickRules(double deadlineMs) {
    const double now = nowMs();
    for (auto& kv : g_rules) {
        if (nowMs() >= deadlineMs) break;
        Rule& r = kv.second;
        if (r.state != "running") continue;
        if (r.endAtMs > 0 && now >= r.endAtMs) {
            r.state = "timed_out";
            continue;
        }
        const bool cond = evalRuleCond(r);
        bool trigger = false;
        if (!r.hasPrev) {
            r.hasPrev = true;
            r.prevCond = cond;
            if (cond) r.condTrueSince = now;
            if (cond && r.edge == "level") trigger = true;
        } else {
            if (cond && !r.prevCond) {
                r.condTrueSince = now;
                if (r.edge == "rising") trigger = true;
            } else if (!cond && r.prevCond) {
                if (r.edge == "falling") trigger = true;
            } else if (cond && r.edge == "level") {
                trigger = true;
            }
            r.prevCond = cond;
        }
        if (trigger && r.debounceMs > 0 && (now - r.condTrueSince) < r.debounceMs) trigger = false;
        if (trigger && (now - r.lastFiredMs) < r.cooldownMs) trigger = false;
        if (trigger) {
            r.lastFiredMs = now;
            ++r.fires;
            if (r.actions.isArr()) {
                for (const Json& act : r.actions.a) {
                    const std::string aop = act.str("op");
                    if (aop == "notify") {
                        showNotification(act.str("text", "Rule triggered").c_str());
                    } else if (isRuntimeOp(aop) && aop != "rule.start") {
                        std::string ignored;
                        dispatchRuntimeOp(aop, act, r.connId, r.connGen, ignored);
                    }
                }
            }
            if (r.maxFires > 0 && r.fires >= r.maxFires) r.state = "done";
        }
    }
}

// ---- Groups ---------------------------------------------------------------------------------
Json opGroupCreate(const Json& req, std::string& err) {
    const std::string name = req.str("name").empty() ? ("group-" + std::to_string(++g_groupSeq)) : req.str("name");
    const Json* list = req.get("entities");
    if (!list || !list->isArr()) { err = "group.create: \"entities\" array required"; return {}; }
    Group g;
    g.name = name;
    g.createdAt = nowMs();
    for (const auto& item : list->a) {
        Json tmp = Json::object().set("entity", item);
        Ent e{}; std::string eErr;
        if (parseReqEnt(tmp, "entity", e, eErr) && entityExists(e)) g.members.push_back(e);
    }
    g_groups[name] = g;
    return envelope("verified", "engine.groups", name,
                    Json::object().set("name", name).set("count", int(g.members.size())));
}

Json opGroupInspect(const Json& req, std::string& err) {
    const std::string name = req.str("name");
    auto it = g_groups.find(name);
    if (it == g_groups.end()) { err = "group.inspect: unknown group \"" + name + "\""; return {}; }
    Json members = Json::array();
    int alive = 0;
    for (Ent e : it->second.members) {
        Json info = inspectEntityData(e);
        if (info.boolean("exists", false)) ++alive;
        members.push(std::move(info));
    }
    return envelope("verified", "engine.groups", name,
                    Json::object().set("name", name).set("alive", alive).set("total", int(it->second.members.size())).set("members", std::move(members)));
}

// group.layout { name, formation, at?, heading?, spacing?, cols?, groundSnap?, facing? }: moves the members into a
// formation. groundSnap stands each on the ground under its own slot; facing ("me", "camera", "oppositeView" or a
// point) turns each from where it ends up. verified: every member is where and how it was put (entity.move's readback).
Json opGroupLayout(const Json& req, std::string& err) {
    const std::string name = req.str("name");
    auto it = g_groups.find(name);
    if (it == g_groups.end()) { err = "group.layout: unknown group \"" + name + "\""; return {}; }
    const ViewFrame view = readViewFrame();
    Vec3 origin = view.playerPos;
    if (req.has("at")) {
        if (!parseReqVec3(req, "at", origin, err)) return {};
    }
    Facing facing;
    if (!parseFacing(req.get("facing"), view, facing, err)) { err = "group.layout: " + err; return {}; }
    const bool groundSnap = req.boolean("groundSnap", false);
    const std::string formation = req.str("formation", "line");
    const float spacing = float(std::max(0.4, std::min(50.0, req.num("spacing", 1.2))));
    const float headingDeg = float(req.num("heading", 0.0));
    const float rad = headingDeg * kDegToRad;
    const float rightX = std::cos(rad), rightY = std::sin(rad);
    const float fwdX = -std::sin(rad), fwdY = std::cos(rad);
    const size_t n = it->second.members.size();
    const int cols = int(std::max(1.0, req.num("cols", std::ceil(std::sqrt(double(std::max<size_t>(1, n)))))));

    int moved = 0, partial = 0, failed = 0, groundSnapped = 0, groundMissed = 0;
    Json results = Json::array();
    for (size_t i = 0; i < n; ++i) {
        Ent e = it->second.members[i];
        if (!entityExists(e)) {
            ++failed;
            results.push(Json::object().set("entity", ledgerIdOf(e)).set("state", "failed").set("exists", false));
            continue;
        }
        Vec3 p = origin;
        if (formation == "line") {
            const float off = (float(i) - float(n - 1) * 0.5f) * spacing;
            p.x = origin.x + rightX * off;
            p.y = origin.y + rightY * off;
        } else if (formation == "grid") {
            const int r = int(i) / cols, c = int(i) % cols;
            const float ox = (float(c) - float(cols - 1) * 0.5f) * spacing;
            const float oy = float(r) * spacing;
            p.x = origin.x + rightX * ox + fwdX * oy;
            p.y = origin.y + rightY * ox + fwdY * oy;
        } else if (formation == "circle" || formation == "arc") {
            const float radius = float(std::max(double(spacing), double(n) * double(spacing) / (formation == "circle" ? 6.2831853 : 3.14159265)));
            const float span = (formation == "circle") ? 6.2831853f : 3.14159265f;
            const float ang = rad + (float(i) / float(std::max<size_t>(1, formation == "circle" ? n : n - 1))) * span - (formation == "arc" ? span * 0.5f : 0.0f);
            p.x = origin.x + std::cos(ang) * radius;
            p.y = origin.y + std::sin(ang) * radius;
        }
        Json one = Json::object().set("entity", ledgerIdOf(e));
        bool onGround = true;
        if (groundSnap) {
            float gz = 0;
            onGround = sampleGroundZ(p.x, p.y, &gz, nullptr);
            if (onGround) {
                p.z = gz + groundLift(entityKind(e));
                ++groundSnapped;
                one.set("groundZ", gz);
            } else {
                ++groundMissed;
            }
            one.set("groundSnapped", onGround);
        }
        const float h = facingHeadingDeg(facing, p, headingDeg);
        Json mv = Json::object().set("entity", entStr(e)).set("pos", Json::array().push(p.x).push(p.y).push(p.z)).set("heading", h);
        std::string mErr;
        const Json r = opEntityMove(mv, mErr);
        const std::string state = mErr.empty() ? r.str("state", "failed") : std::string("failed");
        // A member that is where it was put but not on the ground that was asked for is not all the way there.
        const std::string memberState = (state == "verified" && !onGround) ? std::string("partial") : state;
        if (memberState == "verified") ++moved;
        else if (memberState == "partial") ++partial;
        else ++failed;
        one.set("state", memberState);
        if (const Json* v = r.get("value"); v && v->isObj()) {
            for (const char* key : {"pos", "horizontalErrorM", "verticalErrorM", "headingDeg", "headingDiffDeg"})
                if (const Json* field = v->get(key)) one.set(key, *field);
        }
        if (!mErr.empty()) one.set("reason", mErr);
        results.push(std::move(one));
    }
    std::vector<std::string> warnings;
    if (groundMissed > 0) warnings.push_back(std::to_string(groundMissed) + " member(s) could not be put on the ground: its collision is not streamed in there (they keep the layout's height)");
    if (partial > 0) warnings.push_back(std::to_string(partial) + " member(s) are not exactly where they were put (results has each one's errors)");
    if (failed > 0) warnings.push_back(std::to_string(failed) + " member(s) could not be moved");
    Json value = Json::object()
                     .set("formation", formation)
                     .set("moved", moved)
                     .set("partialCount", partial)
                     .set("failedCount", failed)
                     .set("total", int(n))
                     .set("results", std::move(results));
    if (groundSnap) value.set("groundSnap", Json::object().set("snapped", groundSnapped).set("missed", groundMissed));
    return envelope(moved == int(n) ? "verified" : (moved + partial > 0 ? "partial" : "failed"), "engine.groups", name, std::move(value),
                    Json::object().set("method", "entity.move readback per member").set("verifiedCount", moved), std::move(warnings));
}

namespace {

// The answer of group.apply from its members' answers. Only a member whose own answer is "verified" counts as
// verified: "dispatched" (sent, not confirmed) and "partial" are counted for what they are.
Json groupApplyEnvelope(const std::string& name, const std::string& action, std::vector<Json> members) {
    int verified = 0, dispatched = 0, partial = 0, failed = 0;
    Json results = Json::array();
    for (Json& r : members) {
        const std::string state = r.str("state");
        if (state == "verified") ++verified;
        else if (state == "dispatched") ++dispatched;
        else if (state == "partial") ++partial;
        else ++failed;
        results.push(std::move(r));
    }
    const int total = int(members.size());
    const char* state = verified == total ? "verified"
                        : (verified + dispatched == total ? "dispatched" : (verified + dispatched + partial > 0 ? "partial" : "failed"));
    std::vector<std::string> warnings;
    if (dispatched > 0) warnings.push_back(std::to_string(dispatched) + " member(s): sent, but the game did not confirm it");
    if (partial > 0) warnings.push_back(std::to_string(partial) + " member(s): only partly done");
    if (failed > 0) warnings.push_back(std::to_string(failed) + " member(s): failed");
    return envelope(state, "engine.groups", name,
                    Json::object()
                        .set("action", action)
                        .set("verifiedCount", verified)
                        .set("dispatchedCount", dispatched)
                        .set("partialCount", partial)
                        .set("failedCount", failed)
                        .set("total", total)
                        .set("results", std::move(results)),
                    Json::object().set("method", "per-member state"), std::move(warnings));
}

// A group's scenarios being watched until they run.
struct ScenarioWatch {
    std::string name;
    std::vector<Ent> members;
    std::vector<Json> results;
    std::vector<size_t> pending;  // indexes of members whose scenario the game has not reported running yet
    bool freeze = false;
    double startMs = 0;
    double waitMs = 0;
};

// One look at the pending members. true: nothing left to wait for.
bool stepScenarioWatch(ScenarioWatch& w) {
    const double waited = nowMs() - w.startMs;
    std::vector<size_t> still;
    for (size_t i : w.pending) {
        const Ent e = w.members[i];
        if (!entityExists(e)) {
            w.results[i] = envelope("failed", "engine.tasks", ledgerIdOf(e), {}, {}, {}, "ped disappeared before its scenario started");
            continue;
        }
        std::string sErr;
        const Json now = opPedScenarioState(Json::object().set("ped", entStr(e)), sErr);
        const Json* v = now.get("value");
        const bool active = v && v->boolean("active", false), hasTask = v && v->boolean("hasTask", false);
        if (!active && !hasTask) {
            still.push_back(i);
            continue;
        }
        if (w.freeze) {
            std::string fErr;
            opEntityFreeze(Json::object().set("entity", entStr(e)).set("on", true), fErr);
        }
        Json& r = w.results[i];
        Json value = r.get("value") ? *r.get("value") : Json::object();
        value.set("active", active).set("hasTask", hasTask).set("frozen", w.freeze).set("waitedMs", std::floor(waited));
        if (v && v->has("type")) value.set("activeType", *v->get("type"));
        Json verification = r.get("verification") ? *r.get("verification") : Json::object();
        verification.set("observed", true);
        r.set("state", "verified").set("value", std::move(value)).set("verification", std::move(verification)).set("warnings", Json::array());
    }
    w.pending.swap(still);
    if (!w.pending.empty() && waited < w.waitMs) return false;
    for (size_t i : w.pending) {
        Json& r = w.results[i];
        Json value = r.get("value") ? *r.get("value") : Json::object();
        value.set("waitedMs", std::floor(waited));
        r.set("value", std::move(value))
            .set("warnings", Json::array().push("scenario task sent, but the game did not report it running within " + std::to_string(int(w.waitMs)) + " ms"));
    }
    return true;
}

}  // namespace

// group.apply { name, action, ... }: one action on every member. action: hold, release, face, scenario, stop, freeze,
// calm, delete, strip. The answer counts the members by their own state and is verified only when every one is.
Json opGroupApply(const Json& req, std::string& err) {
    const std::string name = req.str("name");
    auto it = g_groups.find(name);
    if (it == g_groups.end()) { err = "group.apply: unknown group \"" + name + "\""; return {}; }
    const std::string action = req.str("action");
    if (action.empty()) { err = "group.apply: \"action\" required"; return {}; }

    // Delegate batched MetaPed strip to the shared-settling operation!
    if (action == "strip" || action == "undress") {
        Json ents = Json::array();
        for (Ent e : it->second.members) ents.push(entStr(e));
        Json sReq = req;
        sReq.set("entities", std::move(ents));
        return opMetaPedStrip(sReq, err);
    }
    static const char* const kActions[] = {"hold", "release", "face", "scenario", "stop", "freeze", "calm", "delete"};
    if (std::find(std::begin(kActions), std::end(kActions), action) == std::end(kActions)) {
        err = "group.apply: unsupported action \"" + action + "\"";
        return {};
    }

    // Scenarios take a frame or more to start. Each member's is sent without its own wait, and the group watches
    // them all together below, so twenty peds cost one wait and not twenty.
    const bool scenario = action == "scenario";
    const double waitMs = std::max(0.0, std::min(3000.0, req.num("waitMs", 600.0)));
    const std::vector<Ent>& members = it->second.members;
    std::vector<Json> results;
    std::vector<size_t> pending;
    for (size_t i = 0; i < members.size(); ++i) {
        const Ent e = members[i];
        Json sub = req;
        sub.set("ped", entStr(e)).set("entity", entStr(e));
        if (scenario) sub.set("waitMs", 0).set("async", false);
        std::string sErr;
        Json r;
        if (action == "hold") r = opPedHold(sub, sErr);
        else if (action == "release") r = opPedRelease(sub, sErr);
        else if (action == "face") r = opPedFace(sub, sErr);
        else if (scenario) r = opPedScenario(sub, sErr);
        else if (action == "stop") r = opPedStop(sub, sErr);
        else if (action == "freeze") r = opEntityFreeze(sub, sErr);
        else if (action == "calm") r = opPedCalm(sub, sErr);
        else r = opEntityDelete(sub, sErr);
        if (!sErr.empty() || !r.isObj() || r.str("state").empty())
            r = envelope("failed", "engine.groups", ledgerIdOf(e), {}, {}, {}, sErr.empty() ? "the action gave no answer for this member" : sErr);
        if (scenario && r.str("state") == "dispatched") pending.push_back(i);
        results.push_back(std::move(r));
    }

    // The simulator starts a scenario in the call that asks for it: nothing to watch there.
    if (pending.empty() || waitMs <= 0 || simAdapter()) return groupApplyEnvelope(name, action, std::move(results));

    auto w = std::make_shared<ScenarioWatch>();
    w->name = name;
    w->members = members;
    w->results = std::move(results);
    w->pending = std::move(pending);
    w->freeze = req.boolean("freeze", false);
    w->startMs = nowMs();
    w->waitMs = waitMs;
    AsyncOp aop;
    aop.op = "group.apply";
    aop.provider = "engine.groups";
    aop.target = name;
    aop.step = [w](AsyncOp& self, double) -> bool {
        return stepScenarioWatch(*w) && finishOperation(self, groupApplyEnvelope(w->name, "scenario", std::move(w->results)));
    };
    const std::string opId = operationStart(std::move(aop));
    if (req.boolean("async", false)) {
        return envelope("dispatched", "engine.groups", name, Json::object().set("operationId", opId).set("action", action));
    }
    return Json::object().set("_asyncOpId", opId);
}

Json opGroupDestroy(const Json& req, std::string& err) {
    const std::string name = req.str("name");
    auto it = g_groups.find(name);
    if (it == g_groups.end()) { err = "group.destroy: unknown group \"" + name + "\""; return {}; }
    int deleted = 0;
    if (req.boolean("deleteEntities", false)) {
        for (Ent e : it->second.members) {
            std::string why;
            if (deleteEntitySafe(e, why)) ++deleted;
        }
    }
    g_groups.erase(it);
    return envelope("verified", "engine.groups", name, Json::object().set("destroyed", true).set("deletedEntities", deleted));
}

// ---- Scenes ---------------------------------------------------------------------------------
Json opSceneStart(const Json& req, std::string& err) {
    const std::string name = req.str("name");
    if (name.empty()) { err = "scene.start: \"name\" required"; return {}; }
    Scene s;
    s.name = name;
    s.startedAt = nowMs();
    if (const Json* gs = req.get("groups"); gs && gs->isArr())
        for (const auto& g : gs->a) if (g.isStr()) s.groups.push_back(g.s);
    if (const Json* es = req.get("entities"); es && es->isArr())
        for (const auto& item : es->a) {
            Json tmp = Json::object().set("entity", item);
            Ent e{}; std::string eErr;
            if (parseReqEnt(tmp, "entity", e, eErr)) s.ownedEntities.push_back(e);
        }
    if (const Json* rs = req.get("rules"); rs && rs->isArr())
        for (const auto& r : rs->a) if (r.isStr()) s.rules.push_back(r.s);
    g_scenes[name] = s;
    return envelope("verified", "engine.groups", "scene:" + name,
                    Json::object().set("name", name).set("state", "running").set("groups", int(s.groups.size())).set("entities", int(s.ownedEntities.size())));
}

Json opSceneStatus(const Json& req, std::string& err) {
    const std::string name = req.str("name");
    auto it = g_scenes.find(name);
    if (it == g_scenes.end()) { err = "scene.status: unknown scene \"" + name + "\""; return {}; }
    return envelope("verified", "engine.groups", "scene:" + name,
                    Json::object().set("name", name).set("state", it->second.state).set("elapsedMs", std::floor(nowMs() - it->second.startedAt)));
}

Json opSceneStop(const Json& req, std::string& err) {
    const std::string name = req.str("name");
    auto it = g_scenes.find(name);
    if (it == g_scenes.end()) { err = "scene.stop: unknown scene \"" + name + "\""; return {}; }
    const bool cleanup = req.boolean("cleanup", true);
    int deleted = 0;
    if (cleanup) {
        for (const std::string& r : it->second.rules) {
            auto rit = g_rules.find(r);
            if (rit != g_rules.end()) rit->second.state = "stopped";
        }
        for (const std::string& g : it->second.groups) {
            Json dr = Json::object().set("name", g).set("deleteEntities", true);
            std::string ig;
            opGroupDestroy(dr, ig);
        }
        for (Ent e : it->second.ownedEntities) {
            std::string why;
            if (deleteEntitySafe(e, why)) ++deleted;
        }
    }
    it->second.state = "stopped";
    return envelope("verified", "engine.groups", "scene:" + name, Json::object().set("stopped", true).set("deletedEntities", deleted));
}

// ---- Declarative Reactive Rules -------------------------------------------------------------
Json opRuleStart(const Json& req, int connId, uint64_t connGen, std::string& err) {
    const std::string name = req.str("name");
    if (name.empty()) { err = "rule.start: \"name\" required"; return {}; }
    Rule r;
    r.name = name;
    r.connId = connId;
    r.connGen = connGen;
    r.triggerType = req.str("trigger", "near");
    r.edge = req.str("edge", "rising");
    r.radius = float(std::max(0.5, req.num("radius", 10.0)));
    r.cooldownMs = std::max(0.0, req.num("cooldownMs", 500.0));
    r.debounceMs = std::max(0.0, req.num("debounceMs", 0.0));
    r.maxFires = int(req.num("maxFires", 1.0));
    const double forMs = std::max(100.0, std::min(3600000.0, req.num("forMs", 60000.0)));
    r.endAtMs = nowMs() + forMs;
    if (req.has("subject")) {
        std::string ig;
        parseReqEnt(req, "subject", r.subject, ig);
    }
    if (req.has("pos")) {
        if (!parseReqVec3(req, "pos", r.point, err)) return {};
    }
    if (req.has("then") && req.get("then")->isArr()) r.actions = *req.get("then");
    else r.actions = Json::array();
    g_rules[name] = r;
    return envelope("verified", "engine.rules", name, ruleJson(g_rules[name]));
}

Json opRuleList(const Json& req) {
    const std::string name = req.str("name");
    Json arr = Json::array();
    for (const auto& kv : g_rules)
        if (name.empty() || kv.first == name) arr.push(ruleJson(kv.second));
    return envelope("verified", "engine.rules", "rules", Json::object().set("rules", std::move(arr)));
}

Json opRuleStop(const Json& req, std::string& err) {
    const std::string name = req.str("name");
    const bool all = req.boolean("all", false);
    if (name.empty() && !all) { err = "rule.stop: \"name\" or \"all\": true required"; return {}; }
    int n = 0;
    for (auto& kv : g_rules) {
        if (kv.second.state == "running" && (all || kv.first == name)) {
            kv.second.state = "stopped";
            ++n;
        }
    }
    return envelope("verified", "engine.rules", all ? "all" : name, Json::object().set("stopped", n));
}

}  // namespace ks
