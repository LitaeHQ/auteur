// Auteur - Authoritative Session Entity Ledger & Handle-Addressed Entity Primitives.
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"

#include <algorithm>
#include <cmath>
#include <map>
#include <set>

namespace ks {
namespace {

constexpr float kRadToDeg = 57.29577951308232f;
constexpr float kDegToRad = 0.017453292519943295f;

struct LedgerEntry {
    std::string id;       // stable session id, e.g. "ped:1", "veh:2", "obj:3"
    Ent ent;
    std::string kind;     // ped | vehicle | object | entity
    uint64_t model = 0;
    uint32_t generation = 1;
    std::string source;   // direct_spawn | native | discovery | adopted | scenario
    std::string owner;    // auteur | ambient | user
    std::string client;   // the label of the client that made it (its connection's hello), "" when it gave none
    double createdAt = 0;
    double lastSeenAt = 0;
    uint64_t seq = 0;
    std::vector<std::string> tags;
    bool alive = true;
    std::string expiredReason;
    std::string name;     // a name a script gave it ("getaway car"): unique, and what a later script asks for
};

std::map<Ent, LedgerEntry> g_byEnt;
std::map<std::string, Ent> g_byId;
std::map<std::string, Ent> g_byName;  // lower-cased name -> entity
uint64_t g_nextId = 0;
uint64_t g_deltaSeq = 0;
bool g_dirty = false;       // the ledger changed since it was last written to its file
double g_savedAt = 0;

std::string prefixFor(const std::string& kind) {
    if (kind == "ped") return "ped";
    if (kind == "vehicle") return "veh";
    if (kind == "object") return "obj";
    return "ent";
}

Json entryJson(const LedgerEntry& e) {
    Json tags = Json::array();
    for (const auto& t : e.tags) tags.push(t);
    Json j = Json::object()
                 .set("id", e.id)
                 .set("handle", entStr(e.ent))
                 .set("cells", entJson(e.ent))
                 .set("kind", e.kind)
                 .set("model", hex(e.model))
                 .set("generation", double(e.generation))
                 .set("source", e.source)
                 .set("owner", e.owner)
                 .set("alive", e.alive)
                 .set("seq", double(e.seq))
                 .set("tags", std::move(tags));
    if (!e.name.empty()) j.set("name", e.name);
    if (!e.client.empty()) j.set("client", e.client);
    if (!e.expiredReason.empty()) j.set("expiredReason", e.expiredReason);
    return j;
}

// ---- the ledger's file -----------------------------------------------------------------------------
// Auteur.ledger beside ViceHook.dll: what the ledger holds, for the game process that wrote it. A reload of the
// plugins (Insert, or a new build of the addon) unloads this DLL while the game and everything spawned in it live
// on; without the file, every id, name and tag would be gone and the entities would be strangers. Entity handles
// mean nothing in another game process, so a file written by another pid is ignored.
std::wstring ledgerFilePath() {
    HMODULE vh = GetModuleHandleW(L"ViceHook.dll");
    wchar_t path[MAX_PATH * 2];
    if (!vh || !GetModuleFileNameW(vh, path, DWORD(std::size(path)))) return {};
    std::wstring p = path;
    const size_t slash = p.find_last_of(L"\\/");
    return (slash == std::wstring::npos ? std::wstring() : p.substr(0, slash + 1)) + L"Auteur.ledger";
}

void ledgerSave() {
    const std::wstring file = ledgerFilePath();
    if (file.empty()) return;
    Json entries = Json::array();
    for (const auto& kv : g_byEnt) {
        const LedgerEntry& e = kv.second;
        // What Auteur made or a script named or tagged is worth remembering; the thousands of ambient entities a
        // scan touched are found again by the next scan.
        if (!e.alive || (e.owner != "auteur" && e.owner != "user" && e.name.empty() && e.tags.empty())) continue;
        Json tags = Json::array();
        for (const auto& t : e.tags) tags.push(t);
        entries.push(Json::object().set("id", e.id).set("a", hex(e.ent.a)).set("b", hex(e.ent.b)).set("kind", e.kind)
                         .set("model", hex(e.model)).set("source", e.source).set("owner", e.owner).set("name", e.name)
                         .set("client", e.client).set("tags", std::move(tags)));
    }
    const std::string text = Json::object().set("pid", double(GetCurrentProcessId())).set("nextId", double(g_nextId))
                                 .set("entries", std::move(entries)).dump();
    HANDLE f = CreateFileW(file.c_str(), GENERIC_WRITE, FILE_SHARE_READ, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (f == INVALID_HANDLE_VALUE) return;
    DWORD wrote = 0;
    WriteFile(f, text.data(), DWORD(text.size()), &wrote, nullptr);
    CloseHandle(f);
    g_dirty = false;
    g_savedAt = nowMs();
}

}  // namespace

bool entityExists(Ent e) {
    if (!e.valid()) return false;
    const uint64_t a[2] = {e.a, e.b};
    bool ex = false;
    return callBool(b1794606036::nat::kDoesEntityExist, a, 2, &ex) && ex;
}

std::string entityKind(Ent e) {
    if (!e.valid()) return "entity";
    const uint64_t a[2] = {e.a, e.b};
    bool ok = false;
    if (callBool(b1794606036::nat::kIsEntityAPed, a, 2, &ok) && ok) return "ped";
    if (callBool(b1794606036::nat::kIsEntityAVehicle, a, 2, &ok) && ok) return "vehicle";
    if (callBool(b1794606036::nat::kIsEntityAnObject, a, 2, &ok) && ok) return "object";
    return "entity";
}

void ledgerRecordSpawn(Ent e, const std::string& kind, uint64_t model, const std::string& source,
                       const std::string& owner, const std::vector<std::string>& tags) {
    if (!e.valid()) return;
    const double t = nowMs();
    auto it = g_byEnt.find(e);
    if (it != g_byEnt.end()) {
        it->second.lastSeenAt = t;
        it->second.alive = true;
        it->second.expiredReason.clear();
        if (model) it->second.model = model;
        if (!kind.empty() && it->second.kind == "entity") it->second.kind = kind;
        if (owner == "auteur") {
            // A handle the game gave out again: what is made now is this client's, whatever stood here before.
            if (it->second.owner != "auteur") it->second.client = runtimeRequestClient();
            it->second.owner = owner;
        }
        for (const auto& tg : tags)
            if (std::find(it->second.tags.begin(), it->second.tags.end(), tg) == it->second.tags.end())
                it->second.tags.push_back(tg);
        it->second.seq = ++g_deltaSeq;
        if (owner == "auteur" || !tags.empty()) g_dirty = true;
        return;
    }
    const std::string k = kind.empty() ? entityKind(e) : kind;
    LedgerEntry entry{};
    entry.id = prefixFor(k) + ":" + std::to_string(++g_nextId);
    entry.ent = e;
    entry.kind = k;
    entry.model = model;
    entry.generation = 1;
    entry.source = source;
    entry.owner = owner;
    if (owner == "auteur") entry.client = runtimeRequestClient();
    entry.createdAt = t;
    entry.lastSeenAt = t;
    entry.seq = ++g_deltaSeq;
    entry.tags = tags;
    entry.alive = true;
    g_byId[entry.id] = e;
    if (entry.owner != "ambient") g_dirty = true;
    g_byEnt[e] = std::move(entry);
}

void ledgerTouch(Ent e, const std::string& kind, uint64_t model, const std::string& source) {
    ledgerRecordSpawn(e, kind, model, source, "ambient", {});
}

// An id of the ledger ("veh:2"), or a name a script gave ("getaway car", "@getaway car"). Names are matched
// without regard to case.
bool ledgerLookup(const std::string& idOrHandle, Ent& out) {
    auto it = g_byId.find(idOrHandle);
    if (it != g_byId.end()) {
        out = it->second;
        return true;
    }
    const std::string key = lowerStr(!idOrHandle.empty() && idOrHandle[0] == '@' ? idOrHandle.substr(1) : idOrHandle);
    auto byName = g_byName.find(key);
    if (byName != g_byName.end()) {
        out = byName->second;
        return true;
    }
    return false;
}

bool ledgerSetName(Ent e, const std::string& name, std::string& previousHolder, std::string& err) {
    auto it = g_byEnt.find(e);
    if (it == g_byEnt.end()) { err = "the entity is not in the ledger"; return false; }
    const std::string key = lowerStr(name);
    // A name that parses as a handle, a ledger id or a number could never be told apart from one.
    Ent asHandle{};
    if (key.empty() || key.size() > 64 || parseEntStr(name, asHandle) || g_byId.count(name) ||
        key.find_first_not_of("0123456789.-") == std::string::npos) {
        err = "a name is 1 to 64 characters and must not look like a handle, a ledger id or a number";
        return false;
    }
    if (!it->second.name.empty()) g_byName.erase(lowerStr(it->second.name));
    auto held = g_byName.find(key);
    if (held != g_byName.end() && held->second != e) {  // the name moves: it now means this entity
        auto old = g_byEnt.find(held->second);
        if (old != g_byEnt.end()) { previousHolder = old->second.id; old->second.name.clear(); old->second.seq = ++g_deltaSeq; }
    }
    g_byName[key] = e;
    it->second.name = name;
    it->second.seq = ++g_deltaSeq;
    g_dirty = true;
    return true;
}

bool ledgerTag(Ent e, const std::vector<std::string>& add, const std::vector<std::string>& remove) {
    auto it = g_byEnt.find(e);
    if (it == g_byEnt.end()) return false;
    auto& tags = it->second.tags;
    for (const auto& t : remove) tags.erase(std::remove(tags.begin(), tags.end(), t), tags.end());
    for (const auto& t : add)
        if (!t.empty() && std::find(tags.begin(), tags.end(), t) == tags.end()) tags.push_back(t);
    it->second.seq = ++g_deltaSeq;
    g_dirty = true;
    return true;
}

void ledgerForEach(const std::function<void(const LedgerView&)>& fn) {
    for (const auto& kv : g_byEnt) {
        const LedgerEntry& e = kv.second;
        fn(LedgerView{e.id, e.ent, e.kind, e.model, e.source, e.owner, e.name, e.tags, e.alive, e.createdAt, e.client});
    }
}

// Reads the ledger's file back after a reload of the plugins, when it was written by this same game process.
// Entities that are gone by now are dropped here; the rest keep their ids, names and tags.
void ledgerRestore() {
    const std::wstring file = ledgerFilePath();
    if (file.empty() || !g_byEnt.empty()) return;
    HANDLE f = CreateFileW(file.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (f == INVALID_HANDLE_VALUE) return;
    std::string text;
    char buf[8192];
    DWORD got = 0;
    while (ReadFile(f, buf, sizeof buf, &got, nullptr) && got) text.append(buf, got);
    CloseHandle(f);
    Json doc;
    std::string perr;
    if (!Json::parse(text, doc, perr) || !doc.isObj()) return;
    if (uint64_t(doc.num("pid", 0)) != GetCurrentProcessId()) return;
    const Json* entries = doc.get("entries");
    if (!entries || !entries->isArr()) return;
    const double t = nowMs();
    for (const Json& j : entries->a) {
        LedgerEntry e{};
        if (!parseCell(j.str("a"), e.ent.a) || !parseCell(j.str("b"), e.ent.b) || !e.ent.valid()) continue;
        if (!entityExists(e.ent)) continue;
        e.id = j.str("id");
        e.kind = j.str("kind", "entity");
        parseCell(j.str("model"), e.model);
        e.source = j.str("source");
        e.owner = j.str("owner", "auteur");
        e.name = j.str("name");
        e.client = j.str("client");
        if (const Json* tags = j.get("tags"); tags && tags->isArr())
            for (const Json& tg : tags->a) if (tg.isStr()) e.tags.push_back(tg.s);
        e.createdAt = e.lastSeenAt = t;
        e.seq = ++g_deltaSeq;
        if (e.id.empty() || g_byId.count(e.id)) continue;
        g_byId[e.id] = e.ent;
        if (!e.name.empty()) g_byName[lowerStr(e.name)] = e.ent;
        g_byEnt[e.ent] = std::move(e);
    }
    g_nextId = std::max<uint64_t>(g_nextId, uint64_t(doc.num("nextId", 0)));
}

// Once a second at most, and only when something changed.
void ledgerTick() {
    if (g_dirty && nowMs() - g_savedAt > 1000) ledgerSave();
}
void ledgerFlush() {
    if (g_dirty) ledgerSave();
}

std::string ledgerIdOf(Ent e) {
    auto it = g_byEnt.find(e);
    return it != g_byEnt.end() ? it->second.id : entStr(e);
}

void ledgerMarkGone(Ent e, const std::string& reason) {
    auto it = g_byEnt.find(e);
    if (it == g_byEnt.end()) return;
    if (it->second.alive) {
        it->second.alive = false;
        it->second.expiredReason = reason;
        it->second.seq = ++g_deltaSeq;
        if (!it->second.name.empty()) { g_byName.erase(lowerStr(it->second.name)); }
        g_dirty = true;
    }
}

std::vector<Ent> ledgerActive(const std::string& kindFilter) {
    std::vector<Ent> out;
    for (auto& kv : g_byEnt) {
        if (!kv.second.alive) continue;
        if (!kindFilter.empty() && kindFilter != "all" && kv.second.kind != kindFilter) continue;
        if (!entityExists(kv.first)) {
            kv.second.alive = false;
            kv.second.expiredReason = "missing_in_world";
            kv.second.seq = ++g_deltaSeq;
            continue;
        }
        kv.second.lastSeenAt = nowMs();
        out.push_back(kv.first);
    }
    return out;
}

Json inspectEntityData(Ent e) {
    const bool ex = entityExists(e);
    if (!ex) {
        ledgerMarkGone(e, "missing_in_world");
        return Json::object()
            .set("id", ledgerIdOf(e))
            .set("handle", entStr(e))
            .set("exists", false);
    }
    const std::string k = entityKind(e);
    uint64_t a2[2] = {e.a, e.b};
    uint64_t a3[3] = {e.a, e.b, 0};

    Vec3 pos{};
    callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &pos);
    float headingRad = 0;
    callFloat(b1794606036::nat::kGetEntityHeading, a2, 2, &headingRad);
    float speed = 0;
    callFloat(b1794606036::nat::kGetEntitySpeed, a2, 2, &speed);
    int64_t hp = 0, maxHp = 0;
    callInt(b1794606036::nat::kGetEntityHealth, a2, 2, &hp);
    callInt(b1794606036::nat::kGetEntityMaxHealth, a3, 3, &maxHp);
    uint64_t rModel[16] = {};
    uint64_t model = 0;
    if (rawCall(b1794606036::nat::kGetEntityModel, a2, 2, rModel) == 0) model = rModel[0];
    bool dead = false, visible = true, inAir = false, attached = false;
    callBool(b1794606036::nat::kIsEntityDead, a2, 2, &dead);
    callBool(b1794606036::nat::kIsEntityVisible, a2, 2, &visible);
    callBool(b1794606036::nat::kIsEntityInAir, a2, 2, &inAir);
    callBool(b1794606036::nat::kIsEntityAttached, a2, 2, &attached);
    float height = 0;
    callFloat(b1794606036::nat::kGetEntityHeightAboveGround, a3, 3, &height);

    auto it = g_byEnt.find(e);
    if (it != g_byEnt.end()) {
        it->second.lastSeenAt = nowMs();
        if (model) it->second.model = model;
        it->second.alive = true;
    }

    float deg = std::fmod(headingRad * kRadToDeg, 360.0f);
    if (deg < 0) deg += 360.0f;

    Json j = Json::object()
                 .set("id", ledgerIdOf(e))
                 .set("handle", entStr(e))
                 .set("cells", entJson(e))
                 .set("exists", true)
                 .set("kind", k)
                 .set("model", hex(model))
                 .set("pos", Json::array().push(pos.x).push(pos.y).push(pos.z))
                 .set("headingDeg", std::round(deg * 10.0) / 10.0)
                 .set("speedKmh", std::round(double(speed) * 3.6 * 10.0) / 10.0)
                 .set("health", double(hp))
                 .set("maxHealth", double(maxHp))
                 .set("dead", dead)
                 .set("visible", visible)
                 .set("inAir", inAir)
                 .set("attached", attached)
                 .set("heightAboveGroundM", std::round(double(height) * 10.0) / 10.0);
    if (it != g_byEnt.end()) {
        j.set("owner", it->second.owner).set("source", it->second.source);
        if (!it->second.client.empty()) j.set("client", it->second.client);
        if (!it->second.name.empty()) j.set("name", it->second.name);
        Json tags = Json::array();
        for (const auto& t : it->second.tags) tags.push(t);
        j.set("tags", std::move(tags));
    }
    if (k == "ped") {
        Ent veh{};
        callEnt(b1794606036::nat::kGetVehiclePedIsUsing, a3, 3, &veh);
        bool isPl = false, isHum = true;
        callBool(b1794606036::nat::kIsPedAPlayer, a2, 2, &isPl);
        callBool(b1794606036::nat::kIsPedHuman, a2, 2, &isHum);
        j.set("isPlayer", isPl).set("isHuman", isHum);
        if (veh.valid()) j.set("vehicle", entStr(veh));
    } else if (k == "vehicle") {
        uint64_t seatArgs[3] = {e.a, e.b, uint64_t(int64_t(-1))};
        Ent drv{};
        callEnt(b1794606036::nat::kGetPedInVehicleSeat, seatArgs, 3, &drv);
        j.set("occupied", drv.valid());
        if (drv.valid()) j.set("driver", entStr(drv));
    }
    return j;
}

bool deleteEntitySafe(Ent e, std::string& why) {
    if (!entityExists(e)) {
        ledgerMarkGone(e, "already_gone");
        return true;
    }
    Ent me{};
    callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &me);
    if (e == me) {
        why = "refusing to delete the player ped";
        return false;
    }
    const std::string k = entityKind(e);
    uint64_t missionArgs[4] = {e.a, e.b, 1, 1};
    callVoid(b1794606036::nat::kSetEntityAsMissionEntity, missionArgs, 4);

    alignas(16) uint64_t ref[2] = {e.a, e.b};
    uint64_t ptrArg[1] = {reinterpret_cast<uint64_t>(ref)};
    if (k == "ped" && hasNative(b1794606036::nat::kDeletePed))
        callVoid(b1794606036::nat::kDeletePed, ptrArg, 1);
    else if (k == "vehicle" && hasNative(b1794606036::nat::kDeleteVehicle))
        callVoid(b1794606036::nat::kDeleteVehicle, ptrArg, 1);
    else if (k == "object" && hasNative(b1794606036::nat::kDeleteObject))
        callVoid(b1794606036::nat::kDeleteObject, ptrArg, 1);
    else
        callVoid(b1794606036::nat::kDeleteEntity, ptrArg, 1);

    if (entityExists(e)) {
        ref[0] = e.a; ref[1] = e.b;
        callVoid(b1794606036::nat::kDeleteEntity, ptrArg, 1);
    }
    const bool gone = !entityExists(e);
    if (gone) ledgerMarkGone(e, "deleted");
    else why = "game retained entity after DELETE_* call";
    return gone;
}

// ---- Pipe Operations ------------------------------------------------------------------------
Json opEntityResolve(const Json& req, std::string& err) {
    Ent e{};
    if (!parseReqEnt(req, "entity", e, err)) return {};
    const bool ex = entityExists(e);
    if (!ex) {
        ledgerMarkGone(e, "stale_reference");
        return envelope("failed", "engine.ledger", ledgerIdOf(e),
                        Json::object().set("exists", false).set("handle", entStr(e)),
                        Json::object().set("method", "DOES_ENTITY_EXIST"), {}, "entity no longer exists (stale reference)");
    }
    return envelope("verified", "engine.ledger", ledgerIdOf(e), inspectEntityData(e),
                    Json::object().set("method", "DOES_ENTITY_EXIST"));
}

Json opEntityInspect(const Json& req, std::string& err) {
    Ent e{};
    if (!parseReqEnt(req, "entity", e, err)) return {};
    Json data = inspectEntityData(e);
    const bool ex = data.boolean("exists", false);
    return envelope(ex ? "verified" : "failed", "engine.ledger", ledgerIdOf(e), std::move(data),
                    Json::object().set("method", "native-readback"), {}, ex ? "" : "entity does not exist");
}

Json opEntityInspectMany(const Json& req, std::string& err) {
    const Json* list = req.get("entities");
    if (!list || !list->isArr()) { err = "entity.inspectMany: \"entities\" array required"; return {}; }
    Json out = Json::array();
    int alive = 0;
    for (const Json& item : list->a) {
        Json tmp = Json::object().set("entity", item);
        Ent e{};
        std::string eErr;
        if (!parseReqEnt(tmp, "entity", e, eErr)) {
            out.push(Json::object().set("exists", false).set("error", eErr));
            continue;
        }
        Json d = inspectEntityData(e);
        if (d.boolean("exists", false)) ++alive;
        out.push(std::move(d));
    }
    return envelope("verified", "engine.ledger", "many",
                    Json::object().set("entities", std::move(out)).set("alive", alive).set("total", int(list->a.size())),
                    Json::object().set("method", "batch-readback"));
}

Json opEntityTrack(const Json& req, std::string& err) {
    Ent e{};
    if (!parseReqEnt(req, "entity", e, err)) return {};
    if (!entityExists(e)) {
        return envelope("failed", "engine.ledger", entStr(e), Json::object().set("exists", false), {}, {}, "entity does not exist");
    }
    std::vector<std::string> tags;
    if (const Json* t = req.get("tags"); t && t->isArr())
        for (const auto& s : t->a) if (s.isStr()) tags.push_back(s.s);
    const std::string owner = req.str("owner", "user");
    uint64_t a2[2] = {e.a, e.b}, rModel[16] = {};
    uint64_t model = 0;
    if (rawCall(b1794606036::nat::kGetEntityModel, a2, 2, rModel) == 0) model = rModel[0];
    ledgerRecordSpawn(e, entityKind(e), model, "adopted", owner, tags);
    return envelope("verified", "engine.ledger", ledgerIdOf(e), entryJson(g_byEnt[e]), Json::object().set("method", "ledger-track"));
}

Json opEntityRelease(const Json& req, std::string& err) {
    Ent e{};
    if (!parseReqEnt(req, "entity", e, err)) return {};
    auto it = g_byEnt.find(e);
    if (it != g_byEnt.end()) {
        it->second.owner = "ambient";
        it->second.seq = ++g_deltaSeq;
    }
    if (entityExists(e)) {
        alignas(16) uint64_t ref[2] = {e.a, e.b};
        uint64_t ptrArg[1] = {reinterpret_cast<uint64_t>(ref)};
        callVoid(b1794606036::nat::kSetEntityAsNoLongerNeeded, ptrArg, 1);
    }
    return envelope("verified", "engine.ledger", ledgerIdOf(e), Json::object().set("released", true));
}

Json opEntityDelete(const Json& req, std::string& err) {
    Ent e{};
    if (!parseReqEnt(req, "entity", e, err)) return {};
    const bool forceAmbient = req.boolean("force", false);
    auto it = g_byEnt.find(e);
    if (!forceAmbient && it != g_byEnt.end() && it->second.owner == "ambient" && req.boolean("ownedOnly", false)) {
        return envelope("refused", "engine.ledger", ledgerIdOf(e), Json::object().set("deleted", false),
                        {}, {}, "refusing to delete ambient entity without force: true");
    }
    if (!forceAmbient && it != g_byEnt.end() && entityExists(e))
        if (const std::string stays = runtimeStaysFor(it->second.client); !stays.empty())
            return envelope("refused", "engine.ledger", ledgerIdOf(e), Json::object().set("deleted", false), {}, {},
                            "it belongs to " + stays + ", which stays in the game without an agent. routines.stop(name) ends that and takes back what it made; force: true deletes only this");
    std::string why;
    const bool gone = deleteEntitySafe(e, why);
    return envelope(gone ? "verified" : "failed", "engine.ledger", ledgerIdOf(e),
                    Json::object().set("deleted", gone),
                    Json::object().set("method", "DOES_ENTITY_EXIST"), {}, why);
}

// Why the game may be keeping an entity it was asked to delete, as far as can be read.
static std::string whyKept(Ent e) {
    Ent me{};
    callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &me);
    const std::string k = entityKind(e);
    if (k == "vehicle") {
        uint64_t using3[3] = {me.a, me.b, 0};
        Ent mine{};
        if (callEnt(b1794606036::nat::kGetVehiclePedIsUsing, using3, 3, &mine) && mine == e) return "the player is in it";
        uint64_t seat[3] = {e.a, e.b, uint64_t(int64_t(-1))};
        Ent drv{};
        if (callEnt(b1794606036::nat::kGetPedInVehicleSeat, seat, 3, &drv) && drv.valid()) return "someone is driving it";
    }
    return "the game keeps it (a vehicle or character of the story, or one a running script of the game owns)";
}

// What a client gets: the game removes an entity a frame or two after it is asked to, so asking "does it exist" in
// the same frame says "it does" of something that is already going. The answer comes as soon as it is gone, three frames later at most.
Json opEntityDeleteSettled(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Ent e{};
    if (!parseReqEnt(req, "entity", e, err)) return {};
    Json first = opEntityDelete(req, err);
    if (!err.empty() || !first.isObj() || first.str("state") != "failed") return first;  // gone at once, refused, or an error
    const std::string target = ledgerIdOf(e);
    return settleSoon("entity.delete", "engine.ledger", target, connId, connGen, 3, [e, target] {
        const bool gone = !entityExists(e);
        if (gone) ledgerMarkGone(e, "deleted");
        return envelope(gone ? "verified" : "failed", "engine.ledger", target, Json::object().set("deleted", gone),
                        Json::object().set("method", "DOES_ENTITY_EXIST in the frames after DELETE_*"), {},
                        gone ? "" : "still in the world three frames after it was deleted: " + whyKept(e));
    });
}

// The heading of a tilted thing is the third number of its rotation: GET_ENTITY_HEADING says 53 for 60 there, and 315 for 45
// upside down (live, 2026-12-31). The game answers in radians, the simulator in degrees.
constexpr uint64_t kNatGetRotation = 0x3CD34B701F635079ull;  // GET_ENTITY_ROTATION
constexpr uint64_t kNatSetRotation = 0x0121BBE16337CEB2ull;  // SET_ENTITY_ROTATION
static bool readRotationRad(Ent e, Vec3& rot) {
    const uint64_t a[3] = {e.a, e.b, 2};
    if (!callVec3(kNatGetRotation, a, 3, &rot)) return false;
    if (simAdapter()) rot = Vec3{rot.x * kDegToRad, rot.y * kDegToRad, rot.z * kDegToRad};
    return true;
}
static bool readHeadingDeg(Ent e, float& deg) {
    Vec3 rot{};
    if (!readRotationRad(e, rot)) return false;
    deg = std::fmod(rot.z * kRadToDeg, 360.0f);
    if (deg < 0) deg += 360.0f;
    return true;
}
// SET_ENTITY_HEADING stands a thing upright. What is held in a tilt was put so, and only its heading was asked for: it keeps
// the tilt. What is loose stands up, as it always did here.
static void writeHeadingDeg(Ent e, float deg, bool held) {
    constexpr float kTiltRad = 1.0f * kDegToRad;
    Vec3 rot{};
    if (held && readRotationRad(e, rot) && (std::fabs(rot.x) > kTiltRad || std::fabs(rot.y) > kTiltRad)) {
        rot.z = deg * kDegToRad;
        uint64_t a[6] = {e.a, e.b, 0, 0, 2, 1};
        packVec3(rot, a[2], a[3]);
        callVoid(kNatSetRotation, a, 6);
        return;
    }
    const uint64_t h[3] = {e.a, e.b, fCell(deg * kDegToRad)};
    callVoid(b1794606036::nat::kSetEntityHeading, h, 3);
}
static bool isFrozen(Ent e) {
    const uint64_t a[2] = {e.a, e.b};
    bool frozen = false;
    return callBool(0xA848BFF0F7C2B682ull /* _IS_ENTITY_FROZEN */, a, 2, &frozen) && frozen;
}

// entity.move { entity, pos, heading? }: puts an entity at a point and reads back where the game left it. verified
// means it is there: within 0.35 m on the ground plane, 0.15 m in height and, when a heading was asked for, 3 degrees.
// Anything else is partial, with the errors, so a caller can tell "placed" from "dropped a floor lower".
// entity.move in two halves: placing, and reading back where the entity is. A client's request reads back a frame
// later (opEntityMoveSettled); the addon's own callers, which place many entities in one frame, read back at once.
struct MoveAsked {
    Ent e{};
    Vec3 pos{};
    bool wantHeading = false;
    float wantDeg = 0;
};
static bool moveApply(const Json& req, MoveAsked& m, Json& early, std::string& err) {
    // [x, y] with no height is the floor there: the one nearest to the height the entity has now.
    const Json* where = req.get("pos");
    const bool flat = where && where->isArr() && where->a.size() == 2 && where->a[0].isNum() && where->a[1].isNum();
    if (!parseReqEnt(req, "entity", m.e, err) || (!flat && !parseReqVec3(req, "pos", m.pos, err))) return false;
    if (!entityExists(m.e)) { early = envelope("failed", "engine.ledger", ledgerIdOf(m.e), {}, {}, {}, "entity does not exist"); return false; }
    const std::string kind = entityKind(m.e);
    if (flat) {
        const uint64_t a3[3] = {m.e.a, m.e.b, 0};
        Vec3 now{};
        callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &now);
        float floorZ = 0;
        m.pos = Vec3{float(where->a[0].n), float(where->a[1].n), now.z};
        if (!simAdapter() && !floorNear(m.pos, floorZ)) {
            early = envelope("failed", "engine.ledger", ledgerIdOf(m.e), {}, {}, {}, "no floor could be read at [x, y] (nothing is loaded there, or it is far above or below): give the height too");
            return false;
        }
        if (!simAdapter()) m.pos.z = floorZ + standHeight(m.e);
    } else if (kind == "ped" && !simAdapter() && !req.boolean("exact", false)) {
        Vec3 on = m.pos;
        if (feetOnFloor(on)) m.pos.z = on.z + standHeight(m.e);
    }
    uint64_t c0 = 0, c1 = 0;
    packVec3(m.pos, c0, c1);
    uint64_t args[8] = {m.e.a, m.e.b, c0, c1, 0, 0, 0, fCell(-1.0f)};
    callVoid(b1794606036::nat::kSetEntityCoordsNoOffset, args, 8);
    m.wantHeading = req.has("heading");
    if (m.wantHeading) {
        m.wantDeg = std::fmod(float(req.num("heading", 0)), 360.0f);
        if (m.wantDeg < 0) m.wantDeg += 360.0f;
        writeHeadingDeg(m.e, m.wantDeg, isFrozen(m.e));
    }
    return true;
}
static Json moveVerify(const MoveAsked& m, const char* method);

Json opEntityMove(const Json& req, std::string& err) {
    MoveAsked m;
    Json early;
    if (!moveApply(req, m, early, err)) return early;
    return moveVerify(m, "position and heading read back on the same frame");
}

Json opEntityMoveSettled(const Json& req, int connId, uint64_t connGen, std::string& err) {
    MoveAsked m;
    Json early;
    const bool vehicle = !simAdapter() && parseReqEnt(req, "entity", m.e, err) && entityExists(m.e) && entityKind(m.e) == "vehicle";
    err.clear();
    const auto speedOf = [](Ent e, float& v) { const uint64_t a[2] = {e.a, e.b}; return callFloat(b1794606036::nat::kGetEntitySpeed, a, 2, &v); };
    float had = 0;
    const bool knows = vehicle && speedOf(m.e, had);
    if (!moveApply(req, m, early, err)) return early;
    if (knows && had < 1.0f) {
        // A car that sleeps where it was made gets the speed of its own jump from the game: 24 m in a frame were 150 m/s, and it
        // shot off its mark after the answer (2026-12-29). It stood before, so it stands after: put there again and stopped.
        AsyncOp a;
        a.op = "entity.move"; a.provider = "engine.ledger"; a.target = ledgerIdOf(m.e); a.connId = connId; a.connGen = connGen;
        a.step = [m, speedOf, frames = 0, stopped = 0](AsyncOp& self, double) mutable -> bool {
            if (++frames < 2) return false;  // the first runs in the frame that asked
            float now = 0;
            if (entityExists(m.e) && speedOf(m.e, now) && now > 6.0f && stopped < 3) {
                uint64_t c0 = 0, c1 = 0, z0 = 0, z1 = 0;
                packVec3(m.pos, c0, c1);
                packVec3(Vec3{}, z0, z1);
                uint64_t to[8] = {m.e.a, m.e.b, c0, c1, 0, 0, 0, fCell(-1.0f)}, v[4] = {m.e.a, m.e.b, z0, z1};
                callVoid(b1794606036::nat::kSetEntityCoordsNoOffset, to, 8);
                if (m.wantHeading) writeHeadingDeg(m.e, m.wantDeg, isFrozen(m.e));
                callVoid(b1794606036::nat::kSetEntityVelocity, v, 4);
                ++stopped;
                frames = 1;
                return false;
            }
            if (frames < 3) return false;
            Json answer = moveVerify(m, "position and heading read back two frames later, when it has no speed of the jump");
            return finishOperation(self, std::move(answer));
        };
        return Json::object().set("_asyncOpId", operationStart(std::move(a)));
    }
    return settleLater("entity.move", "engine.ledger", ledgerIdOf(m.e), connId, connGen, 1,
                       [m] { return moveVerify(m, "position and heading read back one frame later"); });
}

static Json moveVerify(const MoveAsked& m, const char* method) {
    constexpr float kMaxHorizontalM = 0.35f;
    constexpr float kMaxVerticalM = 0.15f;
    constexpr float kMaxHeadingDeg = 3.0f;
    const Ent e = m.e;
    const Vec3 pos = m.pos;
    const bool wantHeading = m.wantHeading;
    const float wantDeg = m.wantDeg;
    if (!entityExists(e)) return envelope("failed", "engine.ledger", ledgerIdOf(e), {}, {}, {}, "the entity was gone a frame after it was moved");
    Vec3 actual{};
    uint64_t a3[3] = {e.a, e.b, 0};
    const bool readPos = callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &actual);
    const float horizontalErrorM = dist2(pos, actual);
    const float verticalErrorM = std::fabs(actual.z - pos.z);
    float headingDiffDeg = 0;
    float gotDeg = 0;
    bool readHeading = true;
    if (wantHeading) {
        readHeading = readHeadingDeg(e, gotDeg);
        headingDiffDeg = std::fabs(gotDeg - wantDeg);
        if (headingDiffDeg > 180.0f) headingDiffDeg = 360.0f - headingDiffDeg;
    }
    const bool placed = readPos && readHeading && horizontalErrorM <= kMaxHorizontalM && verticalErrorM <= kMaxVerticalM &&
                        headingDiffDeg <= kMaxHeadingDeg;
    Json value = Json::object()
                     .set("pos", Json::array().push(actual.x).push(actual.y).push(actual.z))
                     .set("errorM", dist3(pos, actual))
                     .set("horizontalErrorM", horizontalErrorM)
                     .set("verticalErrorM", verticalErrorM);
    if (wantHeading) value.set("requestedDeg", wantDeg).set("headingDeg", gotDeg).set("headingDiffDeg", headingDiffDeg);
    std::vector<std::string> warnings;
    if (!readPos || !readHeading) warnings.push_back("the position or heading could not be read back");
    if (horizontalErrorM > kMaxHorizontalM) warnings.push_back("off by " + std::to_string(horizontalErrorM) + " m on the ground plane");
    if (verticalErrorM > kMaxVerticalM) warnings.push_back("off by " + std::to_string(verticalErrorM) + " m in height (the game moved it: physics, the ground, or an attachment)");
    if (headingDiffDeg > kMaxHeadingDeg) warnings.push_back("heading off by " + std::to_string(headingDiffDeg) + " deg (an active task or scenario may be overriding orientation)");
    return envelope(placed ? "verified" : "partial", "engine.ledger", ledgerIdOf(e), std::move(value),
                    Json::object()
                        .set("method", wantHeading ? "GET_ENTITY_COORDS+GET_ENTITY_ROTATION" : "GET_ENTITY_COORDS")
                        .set("when", method)
                        .set("maxHorizontalErrorM", kMaxHorizontalM)
                        .set("maxVerticalErrorM", kMaxVerticalM)
                        .set("maxHeadingDiffDeg", kMaxHeadingDeg),
                    std::move(warnings));
}

// entity.face { entity, heading | target, toleranceDeg?, clearTasks?, freeze? }: verified when the heading read back
// is within toleranceDeg (default 3) of the one asked for.
// entity.face in two halves, like entity.move: a heading read on the frame it was set is the value just written,
// whatever a running task does with it on the next frame.
struct FaceAsked {
    Ent e{};
    float targetDeg = 0;
    float toleranceDeg = 3;
};
static bool faceApply(const Json& req, FaceAsked& f, Json& early, std::string& err);
static Json faceVerify(const FaceAsked& f, const char* when);

Json opEntityFace(const Json& req, std::string& err) {
    FaceAsked f;
    Json early;
    if (!faceApply(req, f, early, err)) return early;
    return faceVerify(f, "read back on the same frame");
}

Json opEntityFaceSettled(const Json& req, int connId, uint64_t connGen, std::string& err) {
    FaceAsked f;
    Json early;
    if (!faceApply(req, f, early, err)) return early;
    return settleLater("entity.face", "engine.ledger", ledgerIdOf(f.e), connId, connGen, 2,
                       [f] { return faceVerify(f, "read back two frames later"); });
}

static bool faceApply(const Json& req, FaceAsked& f, Json& early, std::string& err) {
    Ent e{};
    if (!parseReqEnt(req, "entity", e, err)) return false;
    if (!entityExists(e)) { early = envelope("failed", "engine.ledger", ledgerIdOf(e), {}, {}, {}, "entity does not exist"); return false; }
    const float toleranceDeg = float(std::max(0.1, std::min(180.0, req.num("toleranceDeg", 3.0))));
    float targetDeg = float(req.num("heading", 0));
    if (req.has("target")) {
        Vec3 myPos{}, tPos{};
        uint64_t a3[3] = {e.a, e.b, 0};
        callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &myPos);
        Ent targetEnt{};
        std::string tmpErr;
        if (parseReqEnt(req, "target", targetEnt, tmpErr) && entityExists(targetEnt)) {
            uint64_t ta3[3] = {targetEnt.a, targetEnt.b, 0};
            callVec3(b1794606036::nat::kGetEntityCoords, ta3, 3, &tPos);
        } else if (!parseReqVec3(req, "target", tPos, err)) {
            return false;
        }
        // GTA heading: 0 = north (+Y), counter-clockwise (-X = 90 deg)
        targetDeg = std::atan2(-(tPos.x - myPos.x), tPos.y - myPos.y) * kRadToDeg;
    }
    targetDeg = std::fmod(targetDeg, 360.0f);
    if (targetDeg < 0) targetDeg += 360.0f;

    const bool clearTasks = req.boolean("clearTasks", false);
    // Unfreeze before turning so frozen entities actually accept SET_ENTITY_HEADING. What was frozen is frozen again
    // afterwards unless the caller says otherwise: it used to stay loose, and the answer did not say so.
    const bool wasFrozen = isFrozen(e);
    const bool keepFrozen = req.has("freeze") ? req.boolean("freeze", false) : wasFrozen;
    uint64_t unfreeze[3] = {e.a, e.b, 0};
    callVoid(b1794606036::nat::kFreezeEntityPosition, unfreeze, 3);
    if (clearTasks && entityKind(e) == "ped") {
        uint64_t clr[4] = {e.a, e.b, 1, 1};
        callVoid(b1794606036::nat::kClearPedTasksImmediately, clr, 4);
    }
    writeHeadingDeg(e, targetDeg, wasFrozen);
    if (keepFrozen) {
        uint64_t freeze[3] = {e.a, e.b, 1};
        callVoid(b1794606036::nat::kFreezeEntityPosition, freeze, 3);
    }
    f.e = e;
    f.targetDeg = targetDeg;
    f.toleranceDeg = toleranceDeg;
    return true;
}

static Json faceVerify(const FaceAsked& f, const char* when) {
    const Ent e = f.e;
    const float targetDeg = f.targetDeg, toleranceDeg = f.toleranceDeg;
    if (!entityExists(e)) return envelope("failed", "engine.ledger", ledgerIdOf(e), {}, {}, {}, "the entity was gone before its heading could be read back");
    float gotDeg = 0;
    const bool read = readHeadingDeg(e, gotDeg);
    float diff = std::fabs(gotDeg - targetDeg);
    if (diff > 180.0f) diff = 360.0f - diff;
    const bool matched = read && diff <= toleranceDeg;
    std::vector<std::string> warnings;
    if (!read) warnings.push_back("the heading could not be read back");
    else if (!matched) warnings.push_back("heading off by " + std::to_string(diff) + " deg, more than the " + std::to_string(toleranceDeg) +
                                          " allowed (an active task or scenario may be overriding orientation)");
    return envelope(matched ? "verified" : "partial", "engine.ledger", ledgerIdOf(e),
                    Json::object().set("requestedDeg", targetDeg).set("headingDeg", gotDeg).set("diffDeg", diff).set("toleranceDeg", toleranceDeg),
                    Json::object().set("method", "GET_ENTITY_ROTATION").set("when", when), std::move(warnings));
}

Json opEntityFreeze(const Json& req, std::string& err) {
    Ent e{};
    if (!parseReqEnt(req, "entity", e, err)) return {};
    if (!entityExists(e)) return envelope("failed", "engine.ledger", ledgerIdOf(e), {}, {}, {}, "entity does not exist");
    const bool on = req.boolean("on", true);
    uint64_t args[3] = {e.a, e.b, on ? 1ull : 0ull};
    callVoid(b1794606036::nat::kFreezeEntityPosition, args, 3);
    return envelope("dispatched", "engine.ledger", ledgerIdOf(e), Json::object().set("frozen", on));
}

// Direct health restoration using the game's health natives: clothes and appearance stay as they are.
Json opEntityHeal(const Json& req, std::string& err) {
    Ent e{};
    if (req.has("entity")) {
        if (!parseReqEnt(req, "entity", e, err)) return {};
    } else {
        callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &e);
    }
    if (!entityExists(e)) return envelope("failed", "engine.ledger", ledgerIdOf(e), {}, {}, {}, "entity does not exist");

    uint64_t a2[2] = {e.a, e.b};
    uint64_t a3[3] = {e.a, e.b, 0};
    int64_t maxHp = 0;
    callInt(b1794606036::nat::kGetEntityMaxHealth, a3, 3, &maxHp);
    if (maxHp <= 0) maxHp = 200;
    const int64_t want = req.has("health") ? int64_t(req.num("health", double(maxHp))) : maxHp;
    uint64_t setArgs[7] = {e.a, e.b, uint64_t(want), 0, 0, 0, 0};
    callVoid(b1794606036::nat::kSetEntityHealth, setArgs, 7);
    if (entityKind(e) == "ped") {
        if (hasNative(b1794606036::nat::kClearPedBloodDamage)) callVoid(b1794606036::nat::kClearPedBloodDamage, a2, 2);
        if (hasNative(b1794606036::nat::kClearPedWetness)) callVoid(b1794606036::nat::kClearPedWetness, a2, 2);
    }
    int64_t nowHp = 0;
    callInt(b1794606036::nat::kGetEntityHealth, a2, 2, &nowHp);
    const bool ok = nowHp >= want - 1 || nowHp >= maxHp - 1;
    return envelope(ok ? "verified" : "partial", "engine.ledger", ledgerIdOf(e),
                    Json::object().set("health", double(nowHp)).set("maxHealth", double(maxHp)).set("appearancePreserved", true),
                    Json::object().set("method", "GET_ENTITY_HEALTH"));
}

Json opLedgerList(const Json& req) {
    const std::string kind = req.str("kind", "all");
    const std::string owner = req.str("owner", "");
    const std::string tag = req.str("tag", "");
    const Json* clientv = req.get("client");  // "" asks for what no named client made
    const bool includeGone = req.boolean("includeGone", false);
    Json items = Json::array();
    for (auto& kv : g_byEnt) {
        if (kv.second.alive && !entityExists(kv.first)) {
            kv.second.alive = false;
            kv.second.expiredReason = "missing_in_world";
            kv.second.seq = ++g_deltaSeq;
        }
        if (!includeGone && !kv.second.alive) continue;
        if (kind != "all" && kv.second.kind != kind) continue;
        if (!owner.empty() && kv.second.owner != owner) continue;
        if (clientv && clientv->isStr() && kv.second.client != clientv->s) continue;
        if (!tag.empty() && std::find(kv.second.tags.begin(), kv.second.tags.end(), tag) == kv.second.tags.end()) continue;
        items.push(entryJson(kv.second));
    }
    return Json::object().set("seq", double(g_deltaSeq)).set("entities", std::move(items));
}

Json opLedgerDelta(const Json& req) {
    const uint64_t since = uint64_t(std::max(0.0, req.num("since", 0)));
    Json items = Json::array();
    for (const auto& kv : g_byEnt)
        if (kv.second.seq > since) items.push(entryJson(kv.second));
    return Json::object().set("seq", double(g_deltaSeq)).set("changes", std::move(items));
}

Json opLedgerPrune() {
    int removed = 0;
    for (auto it = g_byEnt.begin(); it != g_byEnt.end();) {
        if (!it->second.alive || !entityExists(it->first)) {
            g_byId.erase(it->second.id);
            it = g_byEnt.erase(it);
            ++removed;
        } else {
            ++it;
        }
    }
    return Json::object().set("pruned", removed).set("remaining", double(g_byEnt.size()));
}

}  // namespace ks
