// Auteur - world.clear: remove the vehicles, people or objects around a point, and say what is left and why.
//
// "Despawn everything near me" used to be a scan, a delete per entity from outside, and a second scan whose
// answer depended on the frame it ran in (the game removes an entity a frame or two after it is asked to). Here it is
// one operation: it walks the engine's pools, deletes over as many frames as that takes inside the frame budget,
// waits for the game to act, walks again, and answers with the count that went and each entity that stayed.
#include "engine/pools.h"
#include "engine/builds/b1794606036.h"

#include <algorithm>
#include <cmath>
#include <memory>

namespace ks {
namespace {

bool clearAvailable(std::string* why) { return poolsAvailable(why); }

struct ClearState {
    Vec3 origin{};
    float radius = 100;
    bool peds = false, vehs = true, objs = false;
    bool keepMine = false;
    std::vector<Ent> keep;
    std::vector<Ent> todo;
    std::string staysOf;  // whose those of skippedStays are
    size_t at = 0, found = 0, asked = 0, skippedMine = 0, skippedKept = 0, skippedStays = 0;
    int settle = 0;
    Ent player{}, playerVeh{};
    double startMs = 0;
};

std::string whyStays(Ent e, const ClearState& st) {
    const std::string k = entityKind(e);
    if (k == "vehicle") {
        uint64_t seat[3] = {e.a, e.b, uint64_t(int64_t(-1))};
        Ent drv{};
        if (callEnt(b1794606036::nat::kGetPedInVehicleSeat, seat, 3, &drv) && drv.valid()) return "someone is driving it";
    }
    (void)st;
    return "the game keeps it (a vehicle or character of the story, or one a running script of the game owns)";
}

// { radius?: 100 (m), kinds?: "vehicles" | "peds" | "objects" | "all" | [..], center?: [x, y, z] (default the player),
//   keepMine?: false (true: what Auteur created stays), keep?: [entities] }
// Never removes the player or the vehicle the player is in.
Json opWorldClear(const Json& req, int connId, uint64_t connGen, std::string& err) {
    auto st = std::make_shared<ClearState>();
    st->startMs = nowMs();
    callEnt(b1794606036::nat::kPlayerPedId, nullptr, 0, &st->player);
    if (st->player.valid()) {
        uint64_t a3[3] = {st->player.a, st->player.b, 0};
        callEnt(b1794606036::nat::kGetVehiclePedIsUsing, a3, 3, &st->playerVeh);
        callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &st->origin);
    }
    if (req.has("center") && !parseReqVec3(req, "center", st->origin, err)) return {};
    // An option that is given and cannot be read is refused: read as its default it would delete more than was asked.
    if (const Json* r = req.get("radius"); r && !(r->isNum() && std::isfinite(r->n))) { err = "world.clear: radius is a number of metres, not " + r->dump().substr(0, 80); return {}; }
    if (const Json* m = req.get("keepMine"); m && m->t != Json::Bool) { err = "world.clear: keepMine is true or false, not " + m->dump().substr(0, 80); return {}; }
    const double asked = req.num("radius", 100);
    st->radius = float(std::max(1.0, std::min(2000.0, asked)));
    std::vector<std::string> warnings;
    if (asked != double(st->radius)) warnings.push_back("radius " + std::to_string(int(asked)) + " was clamped to " + std::to_string(int(st->radius)) + " m");
    auto kind = [&](const std::string& k) -> bool {
        if (k == "all") st->peds = st->vehs = st->objs = true;
        else if (k == "vehicles" || k == "vehicle") st->vehs = true;
        else if (k == "peds" || k == "ped" || k == "people") st->peds = true;
        else if (k == "objects" || k == "object" || k == "props") st->objs = true;
        else { err = "world.clear: kinds is \"vehicles\", \"peds\", \"objects\", \"all\" or a list of those, not \"" + k + "\""; return false; }
        return true;
    };
    if (const Json* k = req.get("kinds")) {
        st->vehs = false;
        if (k->isStr()) { if (!kind(lowerStr(k->s))) return {}; }
        else if (k->isArr() && !k->a.empty()) { for (const Json& x : k->a) if (!x.isStr() || !kind(lowerStr(x.s))) { if (err.empty()) err = "world.clear: kinds holds \"vehicles\", \"peds\", \"objects\" or \"all\""; return {}; } }
        else { err = "world.clear: kinds is \"vehicles\", \"peds\", \"objects\", \"all\" or a list of those"; return {}; }
    }
    st->keepMine = req.boolean("keepMine", false);
    if (const Json* keep = req.get("keep")) {
        if (!keep->isArr()) { err = "world.clear: keep is a list of entities, not " + keep->dump().substr(0, 80); return {}; }
        for (const Json& item : keep->a) {
            Ent e{};
            std::string why;
            Json tmp = Json::object().set("entity", item);
            if (!parseReqEnt(tmp, "entity", e, why)) { err = "world.clear: keep holds " + item.dump().substr(0, 80) + ", which is no entity: nothing was deleted"; return {}; }
            st->keep.push_back(e);
        }
    }

    Json stats;
    std::vector<Ent> refs;
    if (!collectPoolEntities(st->peds, st->vehs, st->objs, st->origin, st->radius, 4096, refs, stats))
        return envelope("unsupported", "engine.clear", "world", {}, {}, {}, "the entity pools cannot be walked on this build: " + stats.str("reason", "no pool walker"));
    for (Ent e : refs) {
        if (e == st->player || e == st->playerVeh) continue;
        ++st->found;
        if (std::find(st->keep.begin(), st->keep.end(), e) != st->keep.end()) { ++st->skippedKept; continue; }
        if (st->keepMine) {
            bool mine = false;
            ledgerForEach([&](const LedgerView& v) { if (v.ent == e && v.alive && (v.owner == "auteur" || v.owner == "user")) mine = true; });
            if (mine) { ++st->skippedMine; continue; }
        }
        // What stays in the game without an agent (a mission, a mod) is not swept away with the street.
        std::string stays;
        ledgerForEach([&](const LedgerView& v) { if (v.ent == e && v.alive) stays = runtimeStaysFor(v.client); });
        if (!stays.empty()) {
            ++st->skippedStays;
            if (st->staysOf.find(stays) == std::string::npos) st->staysOf += (st->staysOf.empty() ? "" : ", ") + stays;
            continue;
        }
        st->todo.push_back(e);
    }
    if (st->skippedStays) warnings.push_back(std::to_string(st->skippedStays) + " belong to " + st->staysOf + " and were left alone: that stays in the game without an agent. routines.stop(name) ends it and takes them away");

    AsyncOp op;
    op.op = "world.clear";
    op.provider = "engine.clear";
    op.target = "world";
    op.connId = connId;
    op.connGen = connGen;
    op.step = [st, warnings](AsyncOp& self, double deadlineMs) mutable {
        // Deleting: as many as fit in this frame's share.
        while (st->at < st->todo.size() && nowMs() < deadlineMs) {
            std::string why;
            deleteEntitySafe(st->todo[st->at++], why);
            ++st->asked;
        }
        if (st->at < st->todo.size()) return false;
        // The game removes them over the next frames.
        if (++st->settle < 4) return false;
        Json left = Json::array();
        size_t remaining = 0;
        for (Ent e : st->todo) {
            if (!entityExists(e)) { ledgerMarkGone(e, "deleted"); continue; }
            ++remaining;
            if (left.a.size() >= 40) continue;
            Json d = inspectEntityData(e);
            Vec3 pos{};
            uint64_t a3[3] = {e.a, e.b, 0};
            callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &pos);
            left.push(Json::object().set("handle", entStr(e)).set("kind", d.str("kind")).set("model", d.str("model"))
                          .set("distanceM", std::round(double(dist3(pos, st->origin)) * 10.0) / 10.0).set("why", whyStays(e, *st)));
        }
        Json value = Json::object()
                         .set("found", double(st->found))
                         .set("deleted", double(st->asked - remaining))
                         .set("remaining", double(remaining))
                         .set("left", std::move(left))
                         .set("radiusM", st->radius)
                         .set("kinds", Json::array().push(st->vehs ? "vehicles" : "").push(st->peds ? "peds" : "").push(st->objs ? "objects" : ""))
                         .set("keptMine", double(st->skippedMine))
                         .set("keptAsked", double(st->skippedKept))
                         .set("keptStays", double(st->skippedStays))
                         .set("staysOf", st->staysOf)
                         .set("elapsedMs", std::floor(nowMs() - st->startMs));
        if (remaining > 40) warnings.push_back("only the first 40 of the " + std::to_string(remaining) + " that stayed are listed");
        return finishOperation(self, envelope(remaining ? "partial" : "verified", "engine.clear", "world", std::move(value),
                                               Json::object().set("method", "DOES_ENTITY_EXIST for each, four frames after the last DELETE_*"), warnings,
                                               remaining ? std::to_string(remaining) + " stayed: the game keeps them (see left)" : ""));
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(op)));
}

const OpModule kClear{"engine.clear", clearAvailable, {
    {"world.clear", opWorldClear, "radius: metres (100); kinds: vehicles | peds | objects | all | [..]; center: [x, y, z] (the player); keepMine: bool; keep: [entities]",
     "each entity checked four frames after its delete; answers how many went and lists what stayed with the reason", true},
}};

}  // namespace
}  // namespace ks
