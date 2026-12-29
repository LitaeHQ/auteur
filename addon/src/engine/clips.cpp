// Auteur - Animation clips of one's own, in a running game: clip.add, clip.remove, clip.list, clip.find.
//
// The game finds a clip in a loaded dictionary by a number made of the two names' hashes, in a table of short chains (read in its own
// code for that, face_clip). A chain takes one link more. So a clip of one's own needs no file of the game and takes no
// clip's place: it is made in memory of the addon as a copy of a clip that is there (its class, its skeleton), given its own tracks and values,
// and linked in under a name of its own. Every call of the game that takes a dictionary and a clip finds it from then on.
// The tracks and values come ready and checked from mcp/lang/clip-pack.mjs, in a file.
//
// A new version is a new object linked in the old one's place. The old one stays in memory as long as something plays it. The game
// takes the first link of a chain that fits: linked in front, a clip can also stand in for one of the game's, which is back
// the moment the link is taken out.
#include "engine/builds/b1794606036.h"
#include "runtime/runtime.h"

#include <algorithm>
#include <filesystem>
#include <fstream>
#include <memory>

namespace ks {
namespace {

constexpr const char* kProvider = "engine.clips";

// ---- The game's objects, as they stand in a dictionary's file (docs/own-clips.md) and in memory ---------------------
struct Link { uint64_t key; uint64_t clip; uint64_t next; uint64_t unused = 0; };
struct Text { uint64_t at; uint16_t length, room; uint32_t one; };
struct Clip {
    uint64_t table, unknown8;
    uint32_t holders, unknown14;
    uint64_t dictionary;
    uint32_t kind, unknown24;       // 2: a list of animations
    Text name;
    uint64_t nameHash;
    uint64_t tags, properties;
    uint64_t unknown50, key, unknown60;
    uint64_t groups;                // of animations that play together: Group each
    uint16_t count, room; uint32_t unknown74;
    float seconds; uint32_t unknown7C[5];
};
static_assert(sizeof(Clip) == 0x90 && offsetof(Clip, name) == 0x28 && offsetof(Clip, tags) == 0x40 && offsetof(Clip, key) == 0x58 && offsetof(Clip, groups) == 0x68 && offsetof(Clip, seconds) == 0x78);
struct Part { uint64_t animation; uint8_t rest[0x30]; };
struct Group { uint64_t parts; uint16_t count, room; uint32_t pad; float seconds; uint32_t pad2; };
static_assert(sizeof(Part) == 0x38 && sizeof(Group) == 0x18);
struct Animation {
    uint64_t table, unknown8;
    uint32_t holders, unknown14;
    uint64_t dictionary;
    uint32_t flags; uint16_t frames, perSequence;
    float seconds; uint32_t signature;
    Text name;
    uint64_t unknown40; uint32_t longest, unknown4C;
    uint64_t sequences; uint16_t sequenceCount, sequenceRoom; uint32_t pad;
    uint64_t tracks; uint16_t trackCount, trackRoom; uint32_t pad2;
};
static_assert(sizeof(Animation) == 0x70 && offsetof(Animation, frames) == 0x24 && offsetof(Animation, longest) == 0x48 && offsetof(Animation, tracks) == 0x60);
// What happens at a moment of a clip (a foot comes down, a sound): a list on the clip, in the order of their beginnings. Lists are given by
// how far they stand from the field that names them (1: none), and one with this bit in its room is not the game's to free.
struct Tag { uint64_t unknown0, unknown8; uint32_t count, room; int64_t values; uint32_t parts, partRoom; int64_t partsAt; uint64_t owner; uint16_t kind, index; uint32_t id; uint64_t name; float from, to; };
struct TagValue { uint32_t name; uint16_t type, none; uint32_t value; };
struct TagList { uint64_t unknown0, unknown8, clip; uint32_t count, room; int64_t items; };
static_assert(sizeof(Tag) == 0x50 && offsetof(Tag, values) == 0x18 && offsetof(Tag, owner) == 0x30 && offsetof(Tag, name) == 0x40 && offsetof(Tag, from) == 0x48 && sizeof(TagValue) == 12 && offsetof(TagList, items) == 0x20);
constexpr uint32_t kNotTheirs = 0x80000000;
constexpr uint32_t kOwnHold = 0x100;  // holders our objects begin with: the game's own never bring them to nothing

struct Hold { uint32_t dict = 0; uint8_t loaded = 0, pad[3] = {}; };  // the game's own way to keep a dictionary in memory

struct Own {
    int id = 0, connId = -1;
    uint64_t connGen = 0;
    uint32_t dict = 0, name = 0;
    std::string dictText, nameText, version;
    uint8_t* room = nullptr;
    size_t size = 0;
    uint64_t dictionary = 0;
    Link* link = nullptr;
    Clip* clip = nullptr;
    std::vector<Animation*> animations;
    double at = 0, left = 0;
    Hold hold;
};
std::vector<std::unique_ptr<Own>> g_own, g_left;
int g_nextId = 1;

bool available(std::string* why) {
    if (simAdapter()) { if (why) *why = "the simulator has no animation files"; return false; }
    return buildHas(GamePart::own_clips, why);
}

// ---- What faults is caught here: no object with a destructor in these -----------------------------------------------
uint64_t sehClip(uint32_t dict, uint32_t clip) {
    __try { return reinterpret_cast<uint64_t(__fastcall*)(uint32_t, uint32_t)>(gameBaseAddr() + adr::face_clip)(dict, clip); }
    __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
}
uint64_t sehDictionary(uint32_t dict) {
    __try {
        uint32_t key = 0;
        reinterpret_cast<uint64_t(__fastcall*)(uint32_t*, uint32_t)>(gameBaseAddr() + adr::clip_dict_key)(&key, dict);
        return reinterpret_cast<uint64_t(__fastcall*)(uint32_t)>(gameBaseAddr() + adr::clip_dict_get)(key);
    } __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
}
bool sehHold(Hold* h, uint32_t dict) {
    // 1: do not stop the game until it is loaded. It is loaded when this is called.
    __try { reinterpret_cast<void(__fastcall*)(Hold*, uint32_t, int, uint32_t)>(gameBaseAddr() + adr::clip_dict_hold)(h, dict, 1, 0xFFFF); return true; }
    __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
void sehLetGo(Hold* h) {
    __try { reinterpret_cast<void(__fastcall*)(Hold*)>(gameBaseAddr() + adr::clip_dict_let_go)(h); }
    __except (EXCEPTION_EXECUTE_HANDLER) {}
}
bool sehPut(uint64_t at, uint64_t value) {
    __try { InterlockedExchange64(reinterpret_cast<volatile LONG64*>(at), LONG64(value)); return true; }
    __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}

struct Table { uint64_t buckets = 0; uint32_t count = 0, hash = 0; uint8_t flags = 0; };
bool tableOf(uint64_t dictionary, Table& t) {
    return dictionary && readMem(dictionary + 0x48, &t.buckets, 8) && readMem(dictionary + 0x50, &t.count, 4) && readMem(dictionary + 0x68, &t.hash, 4) &&
           readMem(dictionary + 0x6C, &t.flags, 1) && t.buckets && t.count && t.count < 0x100000;
}
uint64_t keyOf(const Table& t, uint32_t dict, uint32_t clip) { return t.flags & 2 ? uint64_t(dict) << 32 | clip : clip; }
// Where the pointer stands that leads to the link of this key: the bucket itself or the link before. 0: no such key.
uint64_t placeOf(const Table& t, uint64_t key, const Link* only = nullptr) {
    uint64_t place = t.buckets + 8 * (key % t.count), link = 0;
    for (int n = 0; n < 4096 && readMem(place, &link, 8) && link; ++n) {
        uint64_t k = 0;
        if (!readMem(link, &k, 8)) return 0;
        if (k == key && (!only || link == reinterpret_cast<uint64_t>(only))) return place;
        place = link + offsetof(Link, next);
    }
    return 0;
}

uint32_t playing(const Own& o) {
    uint32_t n = 0;
    n = std::max(n, o.clip->holders - kOwnHold);
    for (const Animation* a : o.animations) n = std::max(n, a->holders - kOwnHold);
    return n;
}
bool unlink(Own& o) {
    Table t;
    const uint64_t now = sehDictionary(o.dict);
    if (now != o.dictionary || !tableOf(now, t)) return false;
    const uint64_t place = placeOf(t, o.link->key, o.link);
    return place && sehPut(place, o.link->next);
}
void leave(std::unique_ptr<Own> o) {
    unlink(*o);
    o->left = realMs();
    g_left.push_back(std::move(o));
}
// What nothing plays any more goes. A thread of the game may still read what it has just found: so not at once.
void sweep() {
    for (size_t i = g_left.size(); i-- > 0;) {
        Own& o = *g_left[i];
        if (realMs() - o.left < 5000 || playing(o)) continue;
        sehLetGo(&o.hold);
        VirtualFree(o.room, 0, MEM_RELEASE);
        g_left.erase(g_left.begin() + ptrdiff_t(i));
    }
}

bool hashOf(const Json* v, uint32_t& out, std::string* text = nullptr) {
    uint64_t x = 0;
    if (!v) return false;
    if (v->isNum()) { out = uint32_t(int64_t(v->n)); if (text) *text = hex32(out); return out != 0; }
    if (!v->isStr() || v->s.empty()) return false;
    out = parseCell(v->s, x) ? uint32_t(x) : joaat(v->s.c_str());
    if (text) *text = v->s;
    return out != 0;
}
Json describe(const Own& o) {
    return Json::object().set("id", o.id).set("dict", o.dictText).set("clip", o.nameText).set("version", o.version).set("seconds", double(o.clip->seconds)).set("bytes", double(o.size))
        .set("holders", double(playing(o))).set("ageS", std::round((realMs() - o.at) / 100) / 10);
}
Own* ownAt(uint64_t clip) {
    for (auto& o : g_own) if (reinterpret_cast<uint64_t>(o->clip) == clip) return o.get();
    return nullptr;
}

// ---- Operations -----------------------------------------------------------------------------------------------------
Json opFind(const Json& req, int, uint64_t, std::string& err) {
    uint32_t dict = 0, name = 0;
    std::string dictText, nameText;
    if (!hashOf(req.get("dict"), dict, &dictText) || !hashOf(req.get("clip"), name, &nameText)) { err = "clip.find: dict and clip are names or hashes"; return {}; }
    const uint64_t dictionary = sehDictionary(dict), at = dictionary ? sehClip(dict, name) : 0;
    Json v = Json::object().set("dict", dictText).set("clip", nameText).set("loaded", dictionary != 0).set("found", at != 0);
    Clip c{};
    if (at && readMem(at, &c, sizeof c)) {
        v.set("at", hex(at)).set("dictionaryAt", hex(dictionary)).set("kind", double(c.kind)).set("seconds", double(c.seconds)).set("holders", double(c.holders)).set("groups", double(c.count));
        if (const Own* o = ownAt(at)) v.set("own", o->id).set("version", o->version);
    }
    return envelope("verified", kProvider, hex32(dict), std::move(v), Json::object().set("method", "the game's own lookup"));
}

bool readFile(const std::string& path, std::vector<uint8_t>& out) {
    std::ifstream in(std::filesystem::u8path(path), std::ios::binary);
    if (!in) return false;
    out.assign(std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>());
    return true;
}

Json opAdd(const Json& req, int connId, uint64_t connGen, std::string& err) {
    auto o = std::make_unique<Own>();
    uint32_t from = 0;
    if (!hashOf(req.get("dict"), o->dict, &o->dictText) || !hashOf(req.get("as"), o->name, &o->nameText) || !hashOf(req.get("like"), from)) { err = "clip.add: dict, as (the new clip's name) and like (a clip of that dictionary) are names or hashes"; return {}; }
    const Json* parts = req.get("parts");
    const Json* tags = req.get("tags");
    size_t tagCount = 0, tagValues = 0;
    if (tags && tags->isArr()) for (const Json& tag : tags->a) {
        const Json* v = tag.get("values");
        const double from = tag.num("from", -1), to = tag.num("to", -1);
        if (tag.num("name", 0) <= 0 || !(from >= 0 && to >= from && to <= 1) || (v && (!v->isArr() || v->a.size() > 32))) { err = "clip.add: a tag is { name: hash, from, to: 0..1, values: [{ name, type, value }] }"; return {}; }
        ++tagCount;
        tagValues += v ? v->a.size() : 0;
    }
    if (tagCount > 4096) { err = "clip.add: at most 4096 tags"; return {}; }
    const double seconds = req.num("seconds", 0);
    std::vector<uint8_t> file;
    if (!parts || !parts->isArr() || parts->a.empty() || parts->a.size() > 16 || !(seconds > 0 && seconds < 3600)) { err = "clip.add: seconds and parts (1 to 16), as mcp/lang/clip-pack.mjs makes them"; return {}; }
    if (!readFile(req.str("file"), file) || file.empty() || file.size() > (256u << 20)) { err = "clip.add: file cannot be read"; return {}; }
    const auto failed = [&](const std::string& why) { return envelope("failed", kProvider, o->dictText, {}, {}, {}, why); };
    if (g_own.size() + g_left.size() >= 256) return failed("256 clips of one's own are in memory already; take some away (clip.remove)");

    Table t;
    o->dictionary = sehDictionary(o->dict);
    if (!tableOf(o->dictionary, t)) return failed("the dictionary is not in memory: load it first (anim.dictionary(dict, \"load\"))");
    const uint64_t likeAt = sehClip(o->dict, from);
    Clip like{};
    Group group{};
    Part part{};
    Animation animation{};
    if (!likeAt || !readMem(likeAt, &like, sizeof like)) return failed("the dictionary has no clip of the name in like");
    if (like.kind != 2 || !like.count || !readMem(like.groups, &group, sizeof group) || !group.count || !readMem(group.parts, &part, sizeof part) || !readMem(part.animation, &animation, sizeof animation) || !animation.table || !animation.dictionary)
        return failed("that clip is built another way than expected, so it cannot be the pattern for one of your own");
    const uint64_t key = keyOf(t, o->dict, o->name);
    const uint64_t standing = sehClip(o->dict, o->name);
    Own* before = standing ? ownAt(standing) : nullptr;
    const bool over = standing && !before;
    if (over && !req.boolean("over", false)) return failed("the dictionary has a clip of its own with that name: choose another, or say over: true to stand in for it until yours is taken away");

    // One block for everything, first counted and then filled.
    size_t size = 0;
    const auto take = [&size](size_t n) { const size_t at = size; size = (size + n + 15) & ~size_t(15); return at; };
    const size_t linkAt = take(sizeof(Link)), clipAt = take(sizeof(Clip)), tagsAt = take(0x28), propertiesAt = take(0x28), tagListAt = take(sizeof(Tag) * tagCount), tagValuesAt = take(sizeof(TagValue) * tagValues), partsAt = take(sizeof(Part) * parts->a.size()), groupsAt = take(sizeof(Group) * parts->a.size());
    const std::string shown = "pack:/" + o->nameText + ".clip";
    const size_t nameAt = take(shown.size() + 1), fileAt = take(file.size());
    std::vector<size_t> animationsAt, listsAt;
    for (const Json& p : parts->a) {
        const Json* seq = p.get("sequences");
        if (!seq || !seq->isArr() || seq->a.empty() || seq->a.size() > 4096) { err = "clip.add: a part has no sequences"; return {}; }
        animationsAt.push_back(take(sizeof(Animation)));
        listsAt.push_back(take(8 * seq->a.size()));
    }
    o->size = size;
    o->room = static_cast<uint8_t*>(VirtualAlloc(nullptr, size, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE));
    if (!o->room) return failed("no memory for it");
    const uint64_t base = reinterpret_cast<uint64_t>(o->room);
    const auto drop = [&](Json answer) { VirtualFree(o->room, 0, MEM_RELEASE); return answer; };
    std::memcpy(o->room + fileAt, file.data(), file.size());
    std::memcpy(o->room + nameAt, shown.c_str(), shown.size() + 1);

    o->clip = new (o->room + clipAt) Clip(like);
    Clip& c = *o->clip;
    c.holders = kOwnHold;
    c.name = {base + nameAt, uint16_t(shown.size()), uint16_t(shown.size() + 1), like.name.one};
    c.nameHash = joaat(shown.c_str());
    c.key = key;
    c.seconds = float(seconds);
    // The parts of a group stand in a row, so a group is where it begins and how many it has.
    c.groups = base + groupsAt;
    c.count = 0;
    for (size_t i = 0, last = size_t(-1); i < parts->a.size(); ++i) {
        const size_t g = size_t(parts->a[i].num("group", 0));
        Group* list = reinterpret_cast<Group*>(o->room + groupsAt);
        if (g != last) { list[c.count++] = {base + partsAt + sizeof(Part) * i, 0, 0, 0, float(seconds), 0}; last = g; }
        list[c.count - 1].room = ++list[c.count - 1].count;
    }
    c.room = c.count;
    // The tags given and no properties: the pattern's belong to its own movement. This is how a clip without any has them.
    for (const size_t at : {tagsAt, propertiesAt}) {
        uint64_t* e = reinterpret_cast<uint64_t*>(o->room + at);
        e[2] = base + clipAt;
        e[4] = 1;
    }
    if (tagCount) {
        TagList& list = *reinterpret_cast<TagList*>(o->room + tagsAt);
        list.count = uint32_t(tagCount);
        list.room = uint32_t(tagCount) | kNotTheirs;
        list.items = int64_t(tagListAt) - int64_t(tagsAt + offsetof(TagList, items));
        size_t value = 0;
        for (size_t i = 0; i < tagCount; ++i) {
            const Json& from = tags->a[i];
            const Json* values = from.get("values");
            const uint32_t n = values ? uint32_t(values->a.size()) : 0;
            const size_t at = tagListAt + sizeof(Tag) * i;
            Tag& to = *new (o->room + at) Tag{};
            to.count = n;
            to.room = n | kNotTheirs;
            to.values = n ? int64_t(tagValuesAt + sizeof(TagValue) * value) - int64_t(at + offsetof(Tag, values)) : 1;
            to.partRoom = kNotTheirs;
            to.partsAt = 1;
            to.owner = base + tagsAt;
            to.kind = 2;
            to.index = uint16_t(i);
            to.name = uint32_t(from.num("name", 0));
            to.id = uint32_t(to.name * 31 + i);
            to.from = float(from.num("from", 0));
            to.to = float(from.num("to", 0));
            for (uint32_t k = 0; k < n; ++k, ++value) {
                const Json& v = values->a[k];
                reinterpret_cast<TagValue*>(o->room + tagValuesAt)[value] = {uint32_t(v.num("name", 0)), uint16_t(v.num("type", 0)), 0xFFFF, uint32_t(v.num("value", 0))};
            }
        }
    }
    c.tags = base + tagsAt;
    c.properties = base + propertiesAt;

    for (size_t i = 0; i < parts->a.size(); ++i) {
        const Json& p = parts->a[i];
        Part& to = *new (o->room + partsAt + sizeof(Part) * i) Part(part);
        const float times[3] = {float(p.num("from", 0)), float(p.num("to", seconds)), float(p.num("rate", 1))};
        to.animation = base + animationsAt[i];
        std::memset(to.rest, 0, sizeof to.rest);
        const uint32_t nameHash = uint32_t(p.num("name", 0));
        std::memcpy(to.rest, &nameHash, 4);
        std::memcpy(to.rest + 0x20, times, sizeof times);
        Animation& a = *new (o->room + animationsAt[i]) Animation(animation);
        o->animations.push_back(&a);
        a.holders = kOwnHold;
        a.flags = uint32_t(p.num("flags", 0));
        a.frames = uint16_t(p.num("frames", 0));
        a.perSequence = uint16_t(p.num("perSequence", 0));
        a.seconds = float(p.num("seconds", 0));
        a.signature = uint32_t(p.num("signature", 0));
        a.sequences = base + listsAt[i];
        const Json& seq = *p.get("sequences");
        a.sequenceCount = a.sequenceRoom = uint16_t(seq.a.size());
        a.longest = 0;
        for (size_t s = 0; s < seq.a.size(); ++s) {
            const uint64_t at = uint64_t(seq.a[s].num("at", -1)), length = uint64_t(seq.a[s].num("length", 0));
            if (length < 0x20 || at > file.size() || length > file.size() - at || at % 16) return drop(failed("a sequence does not lie in the file"));
            reinterpret_cast<uint64_t*>(o->room + listsAt[i])[s] = base + fileAt + at;
            a.longest = std::max(a.longest, uint32_t(length));
        }
        const uint64_t at = uint64_t(p.num("tracksAt", -1)), count = uint64_t(p.num("tracks", 0));
        if (!count || count > 8192 || at > file.size() || count * 12 > file.size() - at || at % 4 || a.frames < 2) return drop(failed("the tracks do not lie in the file"));
        a.tracks = base + fileAt + at;
        a.trackCount = a.trackRoom = uint16_t(count);
    }

    if (!sehHold(&o->hold, o->dict) || sehDictionary(o->dict) != o->dictionary) { sehLetGo(&o->hold); return drop(failed("the dictionary could not be kept in memory")); }
    // Whole before it is seen: one pointer puts it in, and one takes the old version out behind it.
    o->link = new (o->room + linkAt) Link{key, base + clipAt, 0};
    const uint64_t bucket = t.buckets + 8 * (key % t.count);
    if (!readMem(bucket, &o->link->next, 8) || !sehPut(bucket, base + linkAt)) { sehLetGo(&o->hold); return drop(failed("the dictionary's table could not be written")); }
    o->id = g_nextId++;
    o->connId = connId;
    o->connGen = connGen;
    o->version = req.str("version");
    o->at = realMs();
    int replaced = 0;
    if (before) for (size_t i = 0; i < g_own.size(); ++i) if (g_own[i].get() == before) { replaced = before->id; auto old = std::move(g_own[i]); g_own.erase(g_own.begin() + ptrdiff_t(i)); leave(std::move(old)); break; }
    const bool found = sehClip(o->dict, o->name) == base + clipAt;
    Json v = describe(*o).set("replaced", replaced ? Json(replaced) : Json()).set("over", over);
    g_own.push_back(std::move(o));
    return envelope(found ? "verified" : "failed", kProvider, g_own.back()->dictText, std::move(v), Json::object().set("method", "the game's own lookup finds it"), {}, found ? "" : "the game does not find it in the dictionary");
}

Json opRemove(const Json& req, int, uint64_t, std::string& err) {
    uint32_t dict = 0, name = 0;
    const bool all = req.boolean("all", false);
    if (!all && !(hashOf(req.get("dict"), dict) && hashOf(req.get("clip"), name))) { err = "clip.remove: dict and clip, or all: true"; return {}; }
    Json gone = Json::array();
    bool clean = true;
    for (size_t i = g_own.size(); i-- > 0;) {
        Own& o = *g_own[i];
        if (!all && !(o.dict == dict && o.name == name)) continue;
        const uint32_t d = o.dict, n = o.name;
        const uint64_t at = reinterpret_cast<uint64_t>(o.clip);
        gone.push(describe(o));
        auto old = std::move(g_own[i]);
        g_own.erase(g_own.begin() + ptrdiff_t(i));
        leave(std::move(old));
        clean &= sehClip(d, n) != at;
    }
    return envelope(clean ? "verified" : "failed", kProvider, all ? "all" : "clip", Json::object().set("removed", std::move(gone)).set("left", int(g_own.size())), Json::object().set("method", "the game's own lookup no longer finds it"), {},
                    clean ? "" : "the game still finds it");
}

Json opList(const Json&, int, uint64_t, std::string&) {
    Json l = Json::array();
    for (const auto& o : g_own) l.push(describe(*o));
    Json old = Json::array();
    for (const auto& o : g_left) old.push(describe(*o));
    return envelope("verified", kProvider, "clips", Json::object().set("clips", std::move(l)).set("leaving", std::move(old)));
}

void tick(double) { if (!g_left.empty()) sweep(); }
void disconnect(int connId, uint64_t connGen) {
    for (size_t i = g_own.size(); i-- > 0;) if (g_own[i]->connId == connId && g_own[i]->connGen == connGen) {
        auto old = std::move(g_own[i]);
        g_own.erase(g_own.begin() + ptrdiff_t(i));
        leave(std::move(old));
    }
}
// The memory stays when the addon goes: something may still play from it, and nobody is left to see when that ends.
void shutdown() {
    for (auto& o : g_own) { unlink(*o); if (!playing(*o)) sehLetGo(&o->hold); }
    for (auto& o : g_left) if (!playing(*o)) sehLetGo(&o->hold);
    g_own.clear();
    g_left.clear();
}

const OpModule kClips{"engine.clips", available, {
    {"clip.find", opFind, "dict; clip", "the game's own lookup"},
    {"clip.add", opAdd, "dict (loaded); as: the new clip's name; like: a clip of dict; seconds; file; parts: [{ group, name, from, to, rate, frames, perSequence, seconds, signature, flags, sequences: [{ at, length }], tracksAt, tracks }]; over?: stand in for a clip of that name; tags?: [{ name, from, to (0..1), values: [{ name, type, value }] }], in the order of from; version?", "the game's own lookup finds it"},
    {"clip.remove", opRemove, "dict; clip | all: true", "the game's own lookup no longer finds it"},
    {"clip.list", opList, "", "holders: how many players hold it now"},
}, {tick, disconnect, shutdown}};

}  // namespace
}  // namespace ks
