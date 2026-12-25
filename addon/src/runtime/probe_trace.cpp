// Auteur - Structured Capability Probes & Operation/ViceHook Trace Recorder.
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"

#include <deque>
#include <fstream>
#include <sstream>

namespace ks {
namespace {

struct TraceEvent {
    double tMs = 0;
    std::string op;
    Json req;
    std::string state;
    bool ok = true;
};

struct TraceSession {
    bool active = false;
    int connId = -1;
    uint64_t connGen = 0;
    double startedMs = 0;
    double durationMs = 15000;
    std::vector<std::string> nativeNamespaces;
    bool vicehookTraceArmed = false;
    std::deque<TraceEvent> ops;
};
TraceSession g_trace;

std::wstring modsDirW() {
    HMODULE vh = GetModuleHandleW(L"ViceHook.dll");
    wchar_t path[MAX_PATH * 2] = {};
    if (!vh || !GetModuleFileNameW(vh, path, DWORD(std::size(path)))) return {};
    std::wstring p = path;
    const size_t slash = p.find_last_of(L"\\/");
    return slash == std::wstring::npos ? std::wstring() : p.substr(0, slash + 1);
}

bool sendViceConsoleCommand(const std::string& cmd) {
    if (simAdapter()) return false;
    const std::wstring dir = modsDirW();
    if (dir.empty()) return false;
    const std::wstring file = dir + L"ViceConsole.run";
    HANDLE f = CreateFileW(file.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (f == INVALID_HANDLE_VALUE) return false;
    const std::string payload = cmd + "\n# auteur trace " + std::to_string(uint64_t(nowMs())) + "\n";
    DWORD wrote = 0;
    WriteFile(f, payload.data(), DWORD(payload.size()), &wrote, nullptr);
    CloseHandle(f);
    return wrote == payload.size();
}

}  // namespace

void traceRecordOp(const std::string& op, const Json& req, const Json& res, bool ok) {
    if (!g_trace.active) return;
    if (g_trace.ops.size() >= 512) g_trace.ops.pop_front();
    TraceEvent ev;
    ev.tMs = std::floor(nowMs() - g_trace.startedMs);
    ev.op = op;
    ev.req = req;
    ev.state = res.isObj() ? res.str("state", ok ? "ok" : "failed") : (ok ? "ok" : "failed");
    ev.ok = ok;
    g_trace.ops.push_back(std::move(ev));
}

void traceReleaseForConn(int connId, uint64_t connGen) {
    if (g_trace.active && g_trace.connId == connId && g_trace.connGen == connGen) {
        if (g_trace.vicehookTraceArmed) sendViceConsoleCommand("untrace");
        leaseRelease("trace:active", connId);
        g_trace = TraceSession{};
    }
}

Json opTraceStart(const Json& req, int connId, uint64_t connGen, std::string& /*err*/) {
    std::string conflict;
    if (!leaseAcquire("trace:active", connId, connGen, "trace.start", conflict)) {
        return envelope("refused", "engine.discovery", "trace", {}, {}, {}, conflict);
    }
    g_trace = TraceSession{};
    g_trace.active = true;
    g_trace.connId = connId;
    g_trace.connGen = connGen;
    g_trace.startedMs = nowMs();
    g_trace.durationMs = std::max(500.0, std::min(300000.0, req.num("duration", 15000.0)));

    std::vector<std::string> warnings;
    if (const Json* inc = req.get("include"); inc && inc->isArr() && !inc->a.empty()) {
        std::string cmd;
        for (const auto& s : inc->a) {
            if (!s.isStr() || s.s.empty()) continue;
            g_trace.nativeNamespaces.push_back(s.s);
            if (!cmd.empty()) cmd += "\n";
            cmd += "trace " + s.s;
        }
        if (!cmd.empty() && !simAdapter()) {
            g_trace.vicehookTraceArmed = sendViceConsoleCommand(cmd);
            if (g_trace.vicehookTraceArmed) {
                warnings.push_back("ViceHook built-in tracer deduplicates calls (cap 40 distinct calls/native) and omits plugin-originated calls; Auteur high-level ops are recorded losslessly separately");
            }
        }
    }
    return envelope("verified", "engine.discovery", "trace",
                    Json::object()
                        .set("active", true)
                        .set("durationMs", g_trace.durationMs)
                        .set("vicehookTraceArmed", g_trace.vicehookTraceArmed),
                    Json::object().set("method", "trace-session"), std::move(warnings));
}

bool traceIsOf(int connId, uint64_t connGen) { return g_trace.connId == connId && g_trace.connGen == connGen; }

Json opTraceStatus(const Json& /*req*/, int connId, uint64_t connGen) {
    return envelope("verified", "engine.discovery", "trace",
                    Json::object()
                        .set("active", g_trace.active)
                        .set("mine", g_trace.active && traceIsOf(connId, connGen))
                        .set("owner", g_trace.active ? Json(runtimeWho(g_trace.connId, g_trace.connGen)) : Json())
                        .set("recordedOps", double(g_trace.ops.size()))
                        .set("elapsedMs", g_trace.active ? std::floor(nowMs() - g_trace.startedMs) : 0.0)
                        .set("vicehookTraceArmed", g_trace.vicehookTraceArmed));
}

// There is one trace at a time. It ends for the client that began it, or for anybody who says force: true.
Json opTraceStop(const Json& req, int connId, uint64_t connGen, std::string& err) {
    if (const Json* f = req.get("force"); f && f->t != Json::Bool) { err = "trace.stop: force is true or false"; return {}; }
    if (!g_trace.active) {
        return envelope("verified", "engine.discovery", "trace", Json::object().set("active", false).set("events", Json::array()));
    }
    if (!traceIsOf(connId, connGen) && !req.boolean("force", false)) {
        const std::string who = runtimeWho(g_trace.connId, g_trace.connGen);
        return envelope("refused", "engine.discovery", "trace", Json::object().set("active", true).set("owner", who), {}, {},
                        "this trace is of " + who + ", and what it recorded would be lost to it; force: true ends it all the same");
    }
    if (g_trace.vicehookTraceArmed) sendViceConsoleCommand("untrace");
    Json events = Json::array();
    for (const auto& ev : g_trace.ops) {
        events.push(Json::object()
                        .set("tMs", ev.tMs)
                        .set("op", ev.op)
                        .set("state", ev.state)
                        .set("ok", ev.ok)
                        .set("req", ev.req));
    }
    const int count = int(events.a.size());  // before the list is moved into the answer
    const bool vhArmed = g_trace.vicehookTraceArmed;
    const double elapsed = std::floor(nowMs() - g_trace.startedMs);
    leaseRelease("trace:active", g_trace.connId);
    g_trace = TraceSession{};
    return envelope("verified", "engine.discovery", "trace",
                    Json::object()
                        .set("active", false)
                        .set("elapsedMs", elapsed)
                        .set("vicehookTraceArmed", vhArmed)
                        .set("events", std::move(events))
                        .set("count", count),
                    Json::object().set("method", "trace-capture"));
}

// ---- Structured Bounded Probes --------------------------------------------------------------
Json opProbePlan(const Json& req, std::string& err) {
    const std::string name = req.str("name");
    Json catalog = Json::array();
    auto add = [&](const char* id, const char* risk, const char* prereq, const char* check, const char* cleanup) {
        catalog.push(Json::object()
                         .set("name", id)
                         .set("risk", risk)
                         .set("prerequisites", prereq)
                         .set("verification", check)
                         .set("cleanup", cleanup));
    };
    add("script_thread_iter", "low", "SCRIPT_THREAD_ITERATOR_* natives", "bounded thread list readback", "none (read-only)");
    add("ground_probe", "low", "GET_GROUND_Z_AND_NORMAL_FOR_3D_COORD", "finite ground z at player pos", "none (read-only)");
    add("metaped_inspect_me", "low", "build 1794606036 MetaPed signatures", "non-empty component readback on player", "none (read-only)");
    add("looks_list_me", "low", "build 1794606036 Looks signatures", "look count & ids on player model", "none (read-only)");
    add("camera_render", "medium", "CREATE_CAMERA + RENDER_SCRIPT_CAMS", "IS_CAM_RENDERING true then restored", "destroy camera + RENDER_SCRIPT_CAMS(false)");
    add("anim_dict_load", "low", "DOES_ANIM_DICT_EXIST + REQUEST_ANIM_DICT", "existence & resident check", "REMOVE_ANIM_DICT");
    add("script_types_reflect", "low", "build 1794606036 TLS script program", "read-only reflection type count", "none (read-only)");
    add("animscene_state_me", "low", "IS_ENTITY_PLAYING_ANIM_SCENE", "boolean state readback", "none (read-only)");

    if (!name.empty()) {
        for (const auto& item : catalog.a) {
            if (item.str("name") == name) return envelope("verified", "engine.discovery", name, item);
        }
        err = "probe.plan: unknown probe \"" + name + "\"";
        return {};
    }
    return envelope("verified", "engine.discovery", "probes", Json::object().set("probes", std::move(catalog)));
}

Json opProbeRun(const Json& req, std::string& err) {
    const std::string name = req.str("name");
    if (name.empty()) { err = "probe.run: \"name\" required (call probe.plan to list supported probes)"; return {}; }

    Ent me{};
    callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &me);

    if (name == "script_thread_iter") {
        Json r = opScriptThreads(Json::object(), err);
        evidenceRecord("probe:script_thread_iter", r.boolean("ok", false) ? "effect-verified" : "failed", r.str("state"));
        return r;
    }
    if (name == "ground_probe") {
        Vec3 pos{};
        uint64_t a3[3] = {me.a, me.b, 0};
        callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &pos);
        Json r = opWorldGround(Json::object().set("pos", Json::array().push(pos.x).push(pos.y).push(pos.z)), err);
        evidenceRecord("probe:ground_probe", r.boolean("ok", false) ? "effect-verified" : "failed", r.str("state"));
        return r;
    }
    if (name == "metaped_inspect_me") {
        Json r = opMetaPedInspect(Json::object().set("ped", entStr(me)), err);
        evidenceRecord("probe:metaped_inspect_me", r.boolean("ok", false) ? "effect-verified" : "failed", r.str("state"));
        return r;
    }
    if (name == "looks_list_me") {
        Json r = opLooksList(Json::object().set("ped", entStr(me)), err);
        evidenceRecord("probe:looks_list_me", r.boolean("ok", false) ? "effect-verified" : "failed", r.str("state"));
        return r;
    }
    if (name == "camera_render") {
        Json r = opCameraLookAt(Json::object().set("target", entStr(me)).set("distance", 3.0), -1, 0, err);
        std::string ig;
        opCameraRelease(Json::object(), -1, 0, ig);
        evidenceRecord("probe:camera_render", r.boolean("ok", false) ? "effect-verified" : "failed", r.str("state"));
        return r;
    }
    if (name == "anim_dict_load") {
        const std::string dict = req.str("dict", "gameplay@sports@pool@proto@outro");
        Json r = opAnimDictionary(Json::object().set("dict", dict).set("action", "status"), err);
        evidenceRecord("probe:anim_dict_load", r.boolean("ok", false) ? "returned" : "failed", r.str("state"));
        return r;
    }
    if (name == "script_types_reflect") {
        Json r = opScriptTypes(Json::object().set("limit", 16), err);
        evidenceRecord("probe:script_types_reflect", r.boolean("ok", false) ? "effect-verified" : "failed", r.str("state"));
        return r;
    }
    if (name == "animscene_state_me") {
        Json r = opAnimSceneState(Json::object().set("ped", entStr(me)), err);
        evidenceRecord("probe:animscene_state_me", r.boolean("ok", false) ? "returned" : "failed", r.str("state"));
        return r;
    }
    err = "probe.run: unsupported probe \"" + name + "\" (only explicitly audited probes from probe.plan may run)";
    return {};
}

}  // namespace ks
