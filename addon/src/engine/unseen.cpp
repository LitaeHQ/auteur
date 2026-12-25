// Auteur - Things that are out of sight for a moment, and are always put back.
//
// To tell which part of a picture one actor fills, the language takes a picture with that actor and one without
// (vision.take). An actor left out must not stay that way. A script can end at any moment, and its client can be killed
// so that nothing of it is left to put things right. So the addon itself keeps who is out of sight and for whom, and shows
// them again when that client asks, when it goes away, when the time is up, and when the addon unloads.
#include "engine/builds/b1794606036.h"
#include "runtime/runtime.h"

#include <algorithm>
#include <vector>

namespace ks {
namespace {

namespace nat = b1794606036::nat;
constexpr char kProvider[] = "engine.unseen";
constexpr size_t kMaxUnseen = 64;
constexpr double kMaxSeconds = 30;

struct Unseen { Ent ent; int conn; uint64_t gen; double untilMs; };
std::vector<Unseen> g_unseen;

bool sees(Ent e, bool* on) {
    const uint64_t a[2] = {e.a, e.b};
    return callBool(nat::kIsEntityVisible, a, 2, on);
}
void setSeen(Ent e, bool on) {
    const uint64_t a[3] = {e.a, e.b, on ? 1ull : 0ull};
    callVoid(nat::kSetEntityVisible, a, 3);
}
// Shows and forgets every one that `which` picks. One that is gone from the world is only forgotten.
template <class F> Json showAgain(F which) {
    Json shown = Json::array();
    for (size_t i = g_unseen.size(); i-- > 0;) {
        if (!which(g_unseen[i])) continue;
        const Ent e = g_unseen[i].ent;
        g_unseen.erase(g_unseen.begin() + i);
        if (!entityExists(e)) continue;
        setSeen(e, true);
        shown.push(entStr(e));
    }
    return shown;
}

Json opUnseen(const Json& req, int connId, uint64_t connGen, std::string& err) {
    const bool hide = req.boolean("hide", true);
    std::vector<Ent> list;
    const Json* given = req.get("entities");
    if (given) {
        if (!given->isArr() || given->a.size() > kMaxUnseen) { err = "entities is a list of at most 64 handles, ids or names"; return {}; }
        for (const Json& j : given->a) {
            Ent e{};
            if (!j.isStr() || (!parseEntStr(j.s, e) && !ledgerLookup(j.s, e))) { err = "entities: each is a handle, an id or a name"; return {}; }
            list.push_back(e);
        }
    }
    const auto same = [](Ent a, Ent b) { return a.a == b.a && a.b == b.b; };
    const auto listed = [&](Ent e) { return !given || std::any_of(list.begin(), list.end(), [&](Ent x) { return same(x, e); }); };
    Json v = Json::object();
    if (!hide) {
        Json shown = showAgain([&](const Unseen& u) { return u.conn == connId && u.gen == connGen && listed(u.ent); });
        bool all = true;
        for (const Json& j : shown.a) { Ent e{}; bool on = false; all = parseEntStr(j.s, e) && sees(e, &on) && on && all; }
        v.set("shown", std::move(shown));
        return envelope(all ? "verified" : "partial", kProvider, "", std::move(v), Json::object().set("method", "IS_ENTITY_VISIBLE on each"), {}, all ? "" : "not every one reads visible yet");
    }
    if (list.empty()) { err = "entities: who is to be out of sight"; return {}; }
    const double seconds = req.num("seconds", 5);
    if (!(seconds > 0 && seconds <= kMaxSeconds)) { err = "seconds is above 0 and at most 30"; return {}; }
    // Two clients that hide the same one would each show it while the other still needs it hidden.
    for (const Ent& e : list)
        for (const Unseen& u : g_unseen)
            if (same(u.ent, e) && (u.conn != connId || u.gen != connGen)) { err = "another client has " + entStr(e) + " out of sight now: try again in a moment"; return {}; }
    Json hidden = Json::array(), already = Json::array(), gone = Json::array();
    const double until = nowMs() + seconds * 1000;
    bool all = true;
    for (const Ent& e : list) {
        const auto had = std::find_if(g_unseen.begin(), g_unseen.end(), [&](const Unseen& u) { return same(u.ent, e); });
        if (had != g_unseen.end()) { had->untilMs = until; hidden.push(entStr(e)); continue; }
        if (!entityExists(e)) { gone.push(entStr(e)); continue; }
        bool on = true;
        // One that was invisible before is not this operation's to show later.
        if (sees(e, &on) && !on) { already.push(entStr(e)); continue; }
        if (g_unseen.size() >= kMaxUnseen) { showAgain([&](const Unseen& u) { return u.conn == connId && u.gen == connGen && listed(u.ent); }); err = "64 are out of sight already"; return {}; }
        g_unseen.push_back({e, connId, connGen, until});  // written down first: a fault in the next line must not lose it
        setSeen(e, false);
        all = sees(e, &on) && !on && all;
        hidden.push(entStr(e));
    }
    v.set("hidden", std::move(hidden)).set("wasInvisible", std::move(already)).set("gone", std::move(gone)).set("seconds", seconds);
    return envelope(all ? "verified" : "partial", kProvider, "", std::move(v), Json::object().set("method", "IS_ENTITY_VISIBLE on each"), {}, all ? "" : "not every one reads invisible yet");
}

void tick(double) {
    if (g_unseen.empty()) return;
    const double now = nowMs();
    showAgain([&](const Unseen& u) { return now >= u.untilMs; });
}
void disconnect(int conn, uint64_t gen) { showAgain([&](const Unseen& u) { return u.conn == conn && u.gen == gen; }); }
void shutdown() { showAgain([](const Unseen&) { return true; }); }

bool available(std::string* why) {
    if (hasNative(nat::kSetEntityVisible) && hasNative(nat::kIsEntityVisible)) return true;
    if (why) *why = "this game build has no SET_ENTITY_VISIBLE under the id Auteur knows";
    return false;
}

const OpModule kUnseen{kProvider, available, {
    {"entity.unseen", opUnseen, "entities: [handle, id or name] (at most 64; with hide false none means all of this client's); hide?: true; seconds?: 5 (at most 30)",
     "IS_ENTITY_VISIBLE on each. Shown again when asked, when the time is up, when this client goes away, and when the addon unloads", false},
}, OpHooks{tick, disconnect, shutdown}};

}  // namespace
}  // namespace ks
