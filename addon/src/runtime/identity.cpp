// Auteur - Identity: how a script finds again what an earlier one made.
//
// A script ends, and its variables with it. What it spawned lives on in the game, known to the ledger by an id
// ("veh:2"), by the tags it was given, and by a name a script chose ("getaway car"). These operations give names and
// tags and search the ledger, so "the car I spawned a minute ago" is one request and never a scan of the
// neighbourhood for a remembered handle.
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"
#include "engine/pools.h"

#include <algorithm>

namespace ks {
namespace {

bool always(std::string*) { return true; }

Json viewJson(const LedgerView& v, const Vec3* pos, float distanceM) {
    Json tags = Json::array();
    for (const auto& t : v.tags) tags.push(t);
    Json j = Json::object()
                 .set("id", v.id)
                 .set("handle", entStr(v.ent))
                 .set("kind", v.kind)
                 .set("model", hex(v.model))
                 .set("owner", v.owner)
                 .set("source", v.source)
                 .set("tags", std::move(tags))
                 .set("ageS", std::floor((nowMs() - v.createdAtMs) / 100.0) / 10.0);
    if (!v.name.empty()) j.set("name", v.name);
    if (pos) j.set("pos", Json::array().push(pos->x).push(pos->y).push(pos->z));
    if (distanceM >= 0) j.set("distanceM", std::round(double(distanceM) * 10.0) / 10.0);
    return j;
}

bool readPos(Ent e, Vec3& out) {
    const uint64_t a3[3] = {e.a, e.b, 0};
    return callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &out);
}

// { entity, name }: the name now means this entity. A name another entity held moves here, and the answer says so.
Json opEntityName(const Json& req, int, uint64_t, std::string& err) {
    Ent e{};
    if (!parseReqEnt(req, "entity", e, err)) return {};
    if (!entityExists(e)) {
        ledgerMarkGone(e, "stale_reference");
        return envelope("failed", "engine.identity", entStr(e), Json::object().set("exists", false), {}, {}, "the entity no longer exists");
    }
    const std::string name = req.str("name");
    // An entity a script names is one it cares about: it goes into the ledger even if Auteur did not create it.
    uint64_t a2[2] = {e.a, e.b}, rModel[16] = {};
    uint64_t model = 0;
    if (rawCall(b1794606036::nat::kGetEntityModel, a2, 2, rModel) == 0) model = rModel[0];
    ledgerRecordSpawn(e, entityKind(e), model, "adopted", "user", {});
    std::string previous;
    if (!ledgerSetName(e, name, previous, err)) { err = "entity.name: " + err; return {}; }
    Ent back{};
    const bool readBack = ledgerLookup(name, back) && back == e;
    Json value = Json::object().set("id", ledgerIdOf(e)).set("handle", entStr(e)).set("name", name);
    if (!previous.empty()) value.set("movedFrom", previous);
    return envelope(readBack ? "verified" : "failed", "engine.identity", ledgerIdOf(e), std::move(value),
                    Json::object().set("method", "the name resolves to this entity"), {}, readBack ? "" : "the name did not resolve back");
}

// { entity, add: [..], remove: [..] }
Json opEntityTag(const Json& req, int, uint64_t, std::string& err) {
    Ent e{};
    if (!parseReqEnt(req, "entity", e, err)) return {};
    if (!entityExists(e)) {
        ledgerMarkGone(e, "stale_reference");
        return envelope("failed", "engine.identity", entStr(e), Json::object().set("exists", false), {}, {}, "the entity no longer exists");
    }
    auto list = [&](const char* field) {
        std::vector<std::string> out;
        if (const Json* v = req.get(field)) {
            if (v->isStr()) out.push_back(v->s);
            else if (v->isArr())
                for (const Json& t : v->a) if (t.isStr() && t.s.size() <= 64) out.push_back(t.s);
        }
        return out;
    };
    uint64_t a2[2] = {e.a, e.b}, rModel[16] = {};
    uint64_t model = 0;
    if (rawCall(b1794606036::nat::kGetEntityModel, a2, 2, rModel) == 0) model = rModel[0];
    ledgerRecordSpawn(e, entityKind(e), model, "adopted", "user", {});
    ledgerTag(e, list("add"), list("remove"));
    Json tags = Json::array();
    ledgerForEach([&](const LedgerView& v) { if (v.ent == e) for (const auto& t : v.tags) tags.push(t); });
    return envelope("verified", "engine.identity", ledgerIdOf(e),
                    Json::object().set("id", ledgerIdOf(e)).set("handle", entStr(e)).set("tags", std::move(tags)),
                    Json::object().set("method", "ledger readback"));
}

// { name?, tag?, tags?: [all of these], kind?, model?: "0x..." | name, owner?: "auteur" | "user" | "ambient" | "any"
//   (default: what Auteur created or a script named: auteur and user), near?: [x, y, z] | entity, within?: metres,
//   sort?: "newest" (default) | "nearest" | "oldest", limit?: 1..512 (default 64) }
// Searches the ledger, which holds what Auteur created, what scripts named or tagged, and what scans have seen.
// It is not a search of the world: an entity nobody spawned through Auteur and no scan touched is not in it.
Json opEntityFind(const Json& req, int, uint64_t, std::string& err) {
    const std::string name = lowerStr(req.str("name"));
    std::vector<std::string> wantTags;
    if (const Json* t = req.get("tag"); t && t->isStr()) wantTags.push_back(t->s);
    if (const Json* t = req.get("tags"); t && t->isArr())
        for (const Json& x : t->a) if (x.isStr()) wantTags.push_back(x.s);
    std::string kind = lowerStr(req.str("kind"));
    if (kind == "veh" || kind == "vehicles") kind = "vehicle";
    if (kind == "peds") kind = "ped";
    if (kind == "objects" || kind == "prop" || kind == "props") kind = "object";
    if (!kind.empty() && kind != "ped" && kind != "vehicle" && kind != "object" && kind != "entity" && kind != "any") {
        err = "entity.find: kind is \"ped\", \"vehicle\", \"object\" or \"any\", not \"" + kind + "\"";
        return {};
    }
    if (kind == "any") kind.clear();
    uint64_t model = 0;
    bool hasModel = false;
    if (const Json* m = req.get("model"); m && m->isStr() && !m->s.empty()) {
        hasModel = true;
        if (!parseCell(m->s, model)) model = modelKey(m->s);
    }
    const std::string owner = lowerStr(req.str("owner"));
    if (!owner.empty() && owner != "auteur" && owner != "user" && owner != "ambient" && owner != "any") {
        err = "entity.find: owner is \"auteur\", \"user\", \"ambient\" or \"any\"";
        return {};
    }
    Vec3 origin{};  // "near" is a macro of windows.h
    bool hasNear = false;
    if (const Json* n = req.get("near")) {
        if (n->isArr()) {
            if (!parseReqVec3(req, "near", origin, err)) return {};
            hasNear = true;
        } else if (n->isStr()) {
            Ent ne{};
            Json tmp = Json::object().set("entity", *n);
            if (!parseReqEnt(tmp, "entity", ne, err) || !readPos(ne, origin)) { err = "entity.find: \"near\" is a position or an existing entity"; return {}; }
            hasNear = true;
        }
    }
    const double within = req.num("within", 0);
    if (within > 0 && !hasNear) {  // "within 50 m" with no origin means: of the player
        Ent me{};
        if (callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &me) && readPos(me, origin)) hasNear = true;
    }
    const std::string sort = lowerStr(req.str("sort", hasNear ? "nearest" : "newest"));
    const size_t limit = size_t(std::max(1.0, std::min(512.0, req.num("limit", 64))));

    struct Hit { Json j; float dist; double created; };
    std::vector<Hit> hits;
    size_t examined = 0, gone = 0;
    std::vector<Ent> stale;
    ledgerForEach([&](const LedgerView& v) {
        if (!v.alive) return;
        if (owner.empty() ? (v.owner == "ambient" && v.name.empty() && v.tags.empty()) : (owner != "any" && v.owner != owner)) return;
        if (!name.empty() && lowerStr(v.name) != name) return;
        if (!kind.empty() && v.kind != kind) return;
        if (hasModel && v.model != model) return;
        for (const auto& t : wantTags)
            if (std::find(v.tags.begin(), v.tags.end(), t) == v.tags.end()) return;
        ++examined;
        if (!entityExists(v.ent)) { ++gone; stale.push_back(v.ent); return; }
        Vec3 pos{};
        const bool havePos = readPos(v.ent, pos);
        const float d = hasNear && havePos ? dist3(pos, origin) : -1.0f;
        if (within > 0 && (d < 0 || d > within)) return;
        hits.push_back(Hit{viewJson(v, havePos ? &pos : nullptr, d), d, v.createdAtMs});
    });
    for (Ent e : stale) ledgerMarkGone(e, "missing_in_world");
    if (sort == "nearest" && hasNear) std::stable_sort(hits.begin(), hits.end(), [](const Hit& a, const Hit& b) { return a.dist < b.dist; });
    else if (sort == "oldest") std::stable_sort(hits.begin(), hits.end(), [](const Hit& a, const Hit& b) { return a.created < b.created; });
    else std::stable_sort(hits.begin(), hits.end(), [](const Hit& a, const Hit& b) { return a.created > b.created; });
    const size_t matched = hits.size();
    Json list = Json::array();
    for (size_t i = 0; i < hits.size() && i < limit; ++i) list.push(std::move(hits[i].j));
    return envelope("verified", "engine.identity", "ledger",
                    Json::object()
                        .set("entities", std::move(list))
                        .set("matched", double(matched))
                        .set("returned", double(std::min(matched, limit)))
                        .set("truncated", matched > limit)
                        .set("limit", double(limit))
                        .set("goneSinceLastSeen", double(gone))
                        .set("searched", owner.empty() ? "the ledger: what Auteur created and what scripts named or tagged" : "the ledger, owner " + owner)
                        .set("sort", sort),
                    Json::object().set("method", "ledger filter, each hit confirmed with DOES_ENTITY_EXIST").set("examined", double(examined)));
}

// How everybody a script may have touched is doing, in one answer: what Auteur made, wherever it is, and the people and
// vehicles round the player. The language asks before a script's first act and after its last (mcp/lang/besides.mjs).
Json opEntityAround(const Json& req, int, uint64_t, std::string& err) {
    namespace nat = b1794606036::nat;
    Ent me{};
    Vec3 origin{};
    if (!callEnt(nat::kPlayerPedId, nullptr, 0, &me) || !readPos(me, origin)) { err = "there is no player"; return {}; }
    const float radius = float(std::max(0.0, std::min(150.0, req.num("radius", 40))));
    const size_t most = size_t(std::max(1.0, std::min(256.0, req.num("limit", 200))));
    Json list = Json::array();
    std::vector<Ent> seen;
    size_t made = 0;
    auto add = [&](Ent e, const LedgerView* v, bool vehicle) {
        if (e == me || std::find(seen.begin(), seen.end(), e) != seen.end() || !entityExists(e)) return;
        seen.push_back(e);
        const uint64_t a2[2] = {e.a, e.b}, a3[3] = {e.a, e.b, 0};
        Json j = Json::object().set("handle", entStr(e)).set("kind", v ? v->kind : std::string(vehicle ? "vehicle" : "ped"));
        if (v) {
            j.set("id", v->id).set("model", hex(v->model));
            if (!v->name.empty()) j.set("name", v->name);
        } else {
            int64_t model = 0;
            if (callInt(nat::kGetEntityModel, a2, 2, &model)) j.set("model", hex(uint64_t(model)));
        }
        Vec3 pos{};
        if (readPos(e, pos)) j.set("pos", Json::array().push(pos.x).push(pos.y).push(pos.z));
        int64_t health = 0;
        float speed = 0;
        if (callInt(nat::kGetEntityHealth, a2, 2, &health)) j.set("health", double(health));
        if (callFloat(nat::kGetEntitySpeed, a2, 2, &speed)) j.set("speed", double(speed));
        Ent car{};
        if ((v ? v->kind == "ped" : !vehicle) && callEnt(nat::kGetVehiclePedIsUsing, a3, 3, &car) && car.valid()) j.set("car", entStr(car));
        list.push(std::move(j));
    };
    ledgerForEach([&](const LedgerView& v) {
        if (!v.alive || v.owner != "auteur") return;
        if (++made <= most) add(v.ent, &v, v.kind == "vehicle");
    });
    // The strangers of an earlier answer, wherever they are by now.
    if (const Json* list = req.get("entities"); list && list->isArr()) for (const Json& item : list->a) {
        Json one = Json::object().set("entity", item);
        Ent e{};
        std::string gone;
        bool ped = false, vehicle = false;
        const bool there = seen.size() < 400 && parseReqEnt(one, "entity", e, gone);
        const uint64_t a2[2] = {e.a, e.b};
        if (there && callBool(nat::kIsEntityAPed, a2, 2, &ped) && callBool(nat::kIsEntityAVehicle, a2, 2, &vehicle) && (ped || vehicle)) add(e, nullptr, vehicle);
    }
    std::vector<Ent> around;
    Json stats = Json::object();
    for (int k = 0; k < 2 && radius > 0; ++k) {
        around.clear();
        if (collectPoolEntities(k == 0, k == 1, false, origin, radius, 32, around, stats)) for (Ent e : around) add(e, nullptr, k == 1);
    }
    return envelope("verified", "engine.identity", "around the player", Json::object().set("entities", std::move(list)).set("made", double(made)).set("radius", double(radius)),
                    Json::object().set("method", "ledger and pools, each read from the game"));
}

const OpModule kIdentity{"engine.identity", always, {
    {"entity.name", opEntityName, "entity: handle | id | name; name: 1-64 characters, unique", "the name resolves back to this entity", false},
    {"entity.tag", opEntityTag, "entity; add: tag | [tags]; remove: tag | [tags]", "ledger readback", false},
    {"entity.find", opEntityFind, "name; tag | tags; kind; model; owner (default: created by Auteur or named by a script); near; within (m); sort; limit",
     "each hit confirmed to exist; says how many matched and whether the list was cut", false},
    {"entity.around", opEntityAround, "radius (m, 40; 0: nobody) round the player for what Auteur did not make; entities: [handles] of others to read too; limit (200) of what it made",
     "position, speed, health and vehicle of each, read from the game", false},
}};

}  // namespace
}  // namespace ks
