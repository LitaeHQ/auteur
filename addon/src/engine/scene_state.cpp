// Auteur - What was asked of an entity, for what the game cannot be asked about.
//
// A scene that is put back later is read from the game: places, clothes, parts, damage. Some things have no getter: which
// clip with which options, which scenario, which drive, which material was swapped, what hangs where. So the last request
// of each kind that a client sent about an entity is kept here, in the order they came. Nothing is judged: the language
// decides what a request means (mcp/lang/modules/scene_state.mjs). What a job or a timeline does by itself is not kept,
// their own description is.
//
// The notes of an entity go with it. A reload of the addon keeps them, in Auteur.notes beside the ledger's file.
#include "runtime/runtime.h"

#include <algorithm>
#include <map>
#include <set>

namespace ks {
namespace {

constexpr size_t kPerEntity = 96;    // the oldest goes first
constexpr size_t kEntities = 512;    // the one spoken to longest ago goes first
constexpr size_t kLongest = 16384;   // a longer request (a mesh, a picture) is not kept, and counted
constexpr size_t kLongTimeline = 400000;

struct Note {
    std::string key;
    uint64_t seq = 0;
    double atMs = 0;
    Json req;
};
struct Notes {
    uint64_t seq = 0;
    std::vector<Note> list;  // by seq, oldest first
};
std::map<Ent, Notes> g_notes;
uint64_t g_seq = 0, g_tooLong = 0;
bool g_restored = false;

// Requests that only look, by the last word of their name, and those that make or end an entity.
bool onlyLooks(const std::string& op) {
    static const std::set<std::string> kWords = {"get", "read", "list", "find", "inspect", "inspectMany", "status", "state", "resolve", "describe", "attachments",
                                                 "components", "probe", "bones", "held", "snapshot", "schema", "parts", "slots", "presets", "wheels", "catalog",
                                                 "frame", "clearance", "trace", "raycast", "surfaces", "ground", "discover", "scenarioState", "dictionary", "item"};
    static const std::set<std::string> kOps = {"entity.track", "entity.release", "entity.name", "entity.tag", "entity.move", "entity.face", "entity.unseen", "entity.heal",
                                               "ped.ammo", "vehicle.pedal", "world.clear", "scene.notes", "scene.note", "materials.regions", "vehicle.effect", "paint.effect"};
    const size_t dot = op.rfind('.');
    if (dot == std::string::npos || op == "pose.bones") return false;
    return kWords.count(op.substr(dot + 1)) > 0 || kOps.count(op) > 0;
}

// Two requests are of one kind when they set the same thing: the same operation on the same slot, shader or bone.
// (Fields are looked at without get(): that marks one as used, and would hide a misspelt option from the client.)
std::string keyOf(const std::string& op, const Json& req) {
    static const std::set<std::string> kSame = {"weapon", "shader", "param", "region", "material", "texture", "slot", "part", "bone", "rank", "lamp", "door", "window", "do"};
    const bool native = op == "call", every = op == "materials.set" || op == "setMaterial" || op == "entity.color" || op == "entity.appearance";
    std::string key = op;
    for (const auto& kv : req.o) {
        if (kSame.count(kv.first) || (native && kv.first == "id")) key += '|' + kv.first + '=' + kv.second.dump();
        else if (every && kv.first != "op" && kv.first != "id" && kv.first != "entity") key += ',' + kv.first;
    }
    // A native that sets one of several (a window, a door, a flag): the number after the entity says which.
    if (native)
        for (const auto& kv : req.o)
            if (kv.first == "args" && kv.second.a.size() > 2 && kv.second.a[2].isNum() && kv.second.a[2].n >= 0 && kv.second.a[2].n <= 15 && kv.second.a[2].n == std::floor(kv.second.a[2].n)) key += '#' + kv.second.a[2].dump();
    return key;
}

void keep(Ent e, const std::string& key, const Json& req) {
    if (g_notes.size() >= kEntities && !g_notes.count(e)) {
        auto oldest = std::min_element(g_notes.begin(), g_notes.end(), [](const auto& x, const auto& y) { return x.second.seq < y.second.seq; });
        g_notes.erase(oldest);
    }
    Notes& n = g_notes[e];
    n.seq = ++g_seq;
    n.list.erase(std::remove_if(n.list.begin(), n.list.end(), [&](const Note& x) { return x.key == key; }), n.list.end());
    if (n.list.size() >= kPerEntity) n.list.erase(n.list.begin());
    Note note;
    note.key = key;
    note.seq = g_seq;
    note.atMs = nowMs();
    note.req = Json::object();
    for (const auto& kv : req.o)
        if (kv.first != "id" || key.rfind("call", 0) == 0) note.req.o.push_back(kv);  // else it is the request's own number
    n.list.push_back(std::move(note));
}

// What is about no entity but about the picture or the place, under the entity {0, 0}.
bool ofTheWorld(const std::string& op) {
    return op == "look.timecycle" || op == "look.view" || op == "camera.set" || op == "camera.lookAt" || op == "camera.release" || op == "fx.start" || op == "timeline.start";
}
// Of effects as many as there are; of timelines and cameras the last.
std::string worldKey(const std::string& op, const Json& req) {
    if (op.rfind("camera.", 0) == 0) return "camera";
    std::string key = op;
    for (const auto& kv : req.o)
        if (op == "fx.start" ? kv.first != "id" : kv.first == "var" || kv.first == "modifier") key += '|' + kv.second.dump();
    return key;
}

bool known(Ent e) { return g_notes.count(e) || ledgerIdOf(e) != entStr(e); }

// The entity a value names: a handle, an id or name of the ledger. Not a hash or a number.
bool entOf(const Json& v, Ent& e) {
    if (!v.isStr() || v.s.empty()) return false;
    return parseEntStr(v.s, e) ? e.valid() : ledgerLookup(v.s, e);
}

Json notesJson(Ent e, const Notes& n) {
    Json list = Json::array();
    const double now = nowMs();
    for (const Note& x : n.list)
        list.push(Json::object().set("seq", double(x.seq)).set("agoMs", std::floor(now - x.atMs)).set("req", x.req));
    return Json::object().set("handle", e.valid() ? entStr(e) : std::string("world")).set("notes", std::move(list));
}

std::wstring filePath() {
    HMODULE vh = GetModuleHandleW(L"ViceHook.dll");
    wchar_t path[MAX_PATH * 2];
    if (!vh || !GetModuleFileNameW(vh, path, DWORD(std::size(path)))) return {};
    std::wstring p = path;
    const size_t slash = p.find_last_of(L"\\/");
    return (slash == std::wstring::npos ? std::wstring() : p.substr(0, slash + 1)) + L"Auteur.notes";
}

// Handles mean nothing in another run of the game: the file says which one wrote it, and is read once.
void restore() {
    if (g_restored) return;
    g_restored = true;
    const std::wstring file = filePath();
    HANDLE f = file.empty() ? INVALID_HANDLE_VALUE : CreateFileW(file.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (f == INVALID_HANDLE_VALUE) return;
    std::string text;
    char buf[16384];
    DWORD got = 0;
    while (ReadFile(f, buf, sizeof buf, &got, nullptr) && got) text.append(buf, got);
    CloseHandle(f);
    DeleteFileW(file.c_str());
    Json doc;
    std::string err;
    if (!Json::parse(text, doc, err) || !doc.isObj() || uint64_t(doc.num("pid", 0)) != GetCurrentProcessId()) return;
    const Json* all = doc.get("entities");
    if (!all || !all->isArr()) return;
    for (const Json& j : all->a) {
        Ent e{};
        const Json* list = j.get("notes");
        const bool world = j.str("handle") == "world";
        if (!list || !list->isArr() || (!world && (!parseEntStr(j.str("handle"), e) || !entityExists(e)))) continue;
        for (const Json& x : list->a)
            if (const Json* req = x.get("req")) keep(e, world ? worldKey(req->str("op"), *req) : keyOf(req->str("op"), *req), *req);
    }
}

void save() {
    const std::wstring file = filePath();
    if (file.empty() || g_notes.empty()) return;
    Json all = Json::array();
    for (const auto& kv : g_notes) all.push(notesJson(kv.first, kv.second));
    const std::string text = Json::object().set("pid", double(GetCurrentProcessId())).set("entities", std::move(all)).dump();
    HANDLE f = CreateFileW(file.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (f == INVALID_HANDLE_VALUE) return;
    DWORD wrote = 0;
    WriteFile(f, text.data(), DWORD(text.size()), &wrote, nullptr);
    CloseHandle(f);
}

void tick(double) {
    static double last = 0;
    const double now = nowMs();
    if (now - last < 2000) return;
    last = now;
    restore();
    for (auto it = g_notes.begin(); it != g_notes.end();) it = !it->first.valid() || entityExists(it->first) ? std::next(it) : g_notes.erase(it);
}

bool available(std::string*) { return true; }

Json opNotes(const Json& req, int, uint64_t, std::string& err) {
    restore();
    Json out = Json::array();
    if (const Json* list = req.get("entities")) {
        if (!list->isArr() || list->a.size() > 512) { err = "scene.notes: \"entities\" is an array of at most 512 handles, ids or names"; return {}; }
        for (const Json& v : list->a) {
            Ent e{};
            if (!(v.isStr() && v.s == "world") && !entOf(v, e)) continue;
            auto it = g_notes.find(e);
            if (it != g_notes.end()) out.push(notesJson(e, it->second));
        }
    } else {
        for (const auto& kv : g_notes) out.push(notesJson(kv.first, kv.second));
    }
    return envelope("verified", "engine.scene", "", Json::object().set("seq", double(g_seq)).set("tooLong", double(g_tooLong)).set("entities", std::move(out)));
}

// One request of the language that is many to the addon: it says itself what it did. Its parts say "noted": false.
Json opNote(const Json& req, int, uint64_t, std::string& err) {
    Ent e{};
    const Json* who = req.get("entity");
    const Json* what = req.get("req");
    if (!who || !entOf(*who, e) || !entityExists(e)) { err = "scene.note: \"entity\" is a handle, id or name of something that is there"; return {}; }
    if (!what || !what->isObj() || what->str("op").empty() || what->dump().size() > kLongest) { err = "scene.note: \"req\" is a request with an \"op\", of at most 16 KB"; return {}; }
    keep(e, keyOf(what->str("op"), *what), *what);
    return envelope("verified", "engine.scene", "", Json::object().set("seq", double(g_seq)));
}

const OpModule kScene{"engine.scene", available, {
    {"scene.notes", opNotes, "entities?: [handle, id or name, or \"world\"] (all of them without it)", "the last request of each kind a client sent about them, oldest first", false},
    {"scene.note", opNote, "entity, req: { op, ... }", "notes a request of the language that is many to the addon", false},
}, {tick, nullptr, save}};

}  // namespace

// A request of a client that went well. (auteur.cpp calls this after every one: it has to be cheap for those that only look.)
void sceneNote(const Json& req) {
    const std::string* op = nullptr;
    for (const auto& kv : req.o)
        if (kv.first == "op") op = &kv.second.s;
        else if (kv.first == "noted" && !kv.second.b) return;
    if (!op) return;
    if (*op == "call") {
        const Json* args = nullptr;
        for (const auto& kv : req.o) {
            if (kv.first == "args") args = &kv.second;
            // A method of an object, or a native that writes into a buffer, reads something.
            if (kv.first == "method" || kv.first == "read" || (kv.first == "str" && kv.second.b)) return;
        }
        if (!args || args->a.empty()) return;
        // An entity is two cells; the setters of an entity have it first.
        Ent e{};
        if (args->a.size() < 2 || !args->a[0].isStr() || !args->a[1].isStr() || !parseEntStr(args->a[0].s + ":" + args->a[1].s, e)) {
            return;
        }
        for (const Json& a : args->a)
            if (a.isObj() || a.isArr()) return;
        if (e.valid() && known(e)) keep(e, keyOf(*op, req), req);
        return;
    }
    if (ofTheWorld(*op)) {
        if (req.dump().size() > (*op == "timeline.start" ? kLongTimeline : kLongest)) { ++g_tooLong; return; }
        if (*op == "look.timecycle" && (req.boolean("clear", false) || req.boolean("reset", false))) {
            auto it = g_notes.find(Ent{});
            const std::string gone = req.boolean("clear", false) ? "look.timecycle" : worldKey(*op, req);
            if (it != g_notes.end())
                it->second.list.erase(std::remove_if(it->second.list.begin(), it->second.list.end(), [&](const Note& x) { return x.key.rfind(gone, 0) == 0; }), it->second.list.end());
            return;
        }
        if (*op == "look.timecycle" && !req.has("value") && !req.has("modifier")) return;  // only asked
        keep(Ent{}, worldKey(*op, req), req);
        return;
    }
    if (op->find('.') == std::string::npos || onlyLooks(*op)) return;
    for (const char* field : {"entity", "ped", "vehicle"}) {
        for (const auto& kv : req.o) {
            Ent e{};
            if (kv.first != field || !entOf(kv.second, e)) continue;
            if (*op == "entity.delete") { g_notes.erase(e); return; }
            if (req.dump().size() > kLongest) { ++g_tooLong; return; }
            keep(e, keyOf(*op, req), req);
            return;
        }
    }
}

}  // namespace ks
