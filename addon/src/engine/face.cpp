// Auteur - What a face shows: face.read, face.mood, face.play.
//
// The game's scripts give a person a mood (a looping expression: "moodangry", "moodsleeping") with a rank, and play
// short face clips over it. The natives for both answer nothing, so whether one was taken could only be told from a
// close-up. The ped's face component knows: its mood stands at +0xE4 and the mood's rank at +0xE8, the last short clip's
// mark at +0xEC while it plays. Read in the natives' own code on build 1794606036: they resolve the ped, look the component up
// by the ped's entity number (+0x9C), and a mood of a lower rank than the one standing there is not taken.
// A short clip has a rank too, right behind its mark (+0xF0). The game refuses a clip of a lower rank than the one that
// plays and lets any other take its place. The native always gives 1, the lowest there is, so whatever the game itself
// shows ends it. face.play can raise that number once the clip plays.
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"

#include <algorithm>
#include <array>
#include <functional>
#include <map>

namespace ks {
namespace {

namespace fc = b1794606036::face;
namespace mp = b1794606036::metaped;

constexpr uint64_t kNatSetMood = 0x59791CA11BEAE9E6ull;    // (ped, mood name's hash, rank 0..6)
constexpr uint64_t kNatClearMood = 0xCFD4D778F92C407Cull;  // (ped)
constexpr uint64_t kNatPlay = 0x5363FF121E19A357ull;       // (ped, clip hash, dictionary hash)

constexpr const char* kNoFace = "this ped has no face the game can move (some animals, or a ped too far away)";
constexpr const char* kFaceOff = "their face is switched off (dead, or something covers it)";

bool g_faulted = false;

bool available(std::string* why) {
    static int state = 0;
    static std::string reason;
    if (simAdapter()) return true;
    if (g_faulted) { if (why) *why = "reading a face faulted earlier in this session"; return false; }
    if (!state) {
        state = buildHas(GamePart::face, &reason) ? 1 : -1;
    }
    if (state < 0 && why) *why = reason;
    return state > 0;
}

uint64_t sehFace(uint64_t base, uint64_t a, uint64_t b) {
    alignas(16) uint64_t ref[2] = {a, b};
    __try {
        const uint64_t ped = reinterpret_cast<uint64_t(__fastcall*)(const void*)>(base + mp::kResolveRva)(ref);
        return ped ? reinterpret_cast<uint64_t(__fastcall*)(uint32_t)>(base + fc::kComponentRva)(*reinterpret_cast<const uint32_t*>(ped + mp::kEcsOff)) : 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        g_faulted = true;
        return 0;
    }
}

// Whether a loaded dictionary has this clip: the lookup the clip native itself makes (dictionary, clip).
bool sehHasClip(uint64_t base, uint32_t dict, uint32_t clip) {
    __try {
        return reinterpret_cast<uint64_t(__fastcall*)(uint32_t, uint32_t)>(base + fc::kClipRva)(dict, clip) != 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        g_faulted = true;
        return false;
    }
}

// The rank of the clip that plays. Only while a clip plays: the game takes mark and rank away together.
bool sehClipRank(uint64_t base, Ent e, int32_t rank) {
    const uint64_t c = sehFace(base, e.a, e.b);
    __try {
        if (!c || *reinterpret_cast<const uint32_t*>(c + fc::kClipMarkOff) != fc::kClipMark) return false;
        *reinterpret_cast<int32_t*>(c + fc::kClipMarkOff + 4) = rank;
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        g_faulted = true;
        return false;
    }
}

struct Face { bool ok = false; uint8_t shut = 0, flags = 0; uint32_t mood = 0, clipMark = 0, group = 0; int32_t rank = 0, clipRank = 0; };
Face faceOf(Ent e) {
    Face f;
    const uint64_t c = sehFace(gameBaseAddr(), e.a, e.b);
    f.ok = c && readMem(c + fc::kMoodOff, &f.mood, 4) && readMem(c + fc::kRankOff, &f.rank, 4) && readMem(c + fc::kClipMarkOff, &f.clipMark, 4) && readMem(c + fc::kClipMarkOff + 4, &f.clipRank, 4) && readMem(c + fc::kGroupOff, &f.group, 4) && readMem(c + fc::kShutOff, &f.shut, 1) && readMem(c + fc::kFlagsOff, &f.flags, 1);
    return f;
}
bool awake(const Face& f) { return !f.shut && (f.flags & fc::kAwake); }
Json faceJson(const Face& f) {
    return Json::object().set("mood", f.mood ? Json(hex32(f.mood)) : Json()).set("rank", double(f.rank)).set("clip", f.clipMark == fc::kClipMark).set("clipRank", f.clipMark == fc::kClipMark ? Json(double(f.clipRank)) : Json()).set("group", hex32(f.group)).set("awake", awake(f));
}

std::map<Ent, uint32_t> g_simMood;  // the simulator has no faces: it remembers what was asked

bool hashOf(const Json* v, uint32_t& out) {
    uint64_t x = 0;
    if (!v) return false;
    if (v->isNum()) { out = uint32_t(int64_t(v->n)); return out != 0; }
    if (!v->isStr() || v->s.empty()) return false;
    out = parseCell(v->s, x) ? uint32_t(x) : joaat(v->s.c_str());
    return out != 0;
}
bool pedOf(const Json& req, Ent& e, std::string& err) {
    if (!parseReqEnt(req, "entity", e, err)) return false;
    if (!entityExists(e)) { err = "that entity is gone"; return false; }
    if (entityKind(e) != "ped") { err = "that is not a ped"; return false; }
    return true;
}

Json opRead(const Json& req, int, uint64_t, std::string& err) {
    Ent e;
    if (!pedOf(req, e, err)) return {};
    Face f;
    if (simAdapter()) { f.ok = true; if (auto it = g_simMood.find(e); it != g_simMood.end()) f.mood = it->second; }
    else f = faceOf(e);
    return envelope(f.ok ? "verified" : "failed", "engine.face", ledgerIdOf(e), f.ok ? faceJson(f) : Json(), Json::object().set("method", "the ped's face component"), {},
                    f.ok ? "" : kNoFace);
}

// Asks with a native and reads the face afterwards. A face can refuse for a moment (seen in the first second of a ped
// that was just made), so it is asked again every few frames until `settled` has an answer, for `most` ms.
Json askFace(const char* op, Ent e, int connId, uint64_t connGen, uint64_t native, std::array<uint64_t, 4> cells, std::function<bool(const Face& now, bool last, Json& out)> settled, double most = 1000) {
    AsyncOp a;
    a.op = op;
    a.provider = "engine.face";
    a.target = ledgerIdOf(e);
    a.connId = connId;
    a.connGen = connGen;
    a.step = [=, frame = -1](AsyncOp& self, double) mutable {
        Json out;
        ++frame;
        if (!entityExists(e)) return finishOperation(self, envelope("failed", "engine.face", self.target, {}, {}, {}, "the ped went"));
        const Face now = faceOf(e);
        if (!now.ok) return finishOperation(self, envelope("failed", "engine.face", self.target, {}, {}, {}, kNoFace));
        if (frame > 0 && settled(now, nowMs() - self.startedMs > most, out)) return finishOperation(self, std::move(out));
        if (frame % 5 == 0) {
            uint64_t ret[16] = {};
            if (const unsigned code = rawCall(native, cells.data(), 4, ret)) return finishOperation(self, envelope("failed", "engine.face", self.target, {}, {}, {}, "the native faulted (" + hex32(code) + ")"));
        }
        return false;
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(a)));
}

// { entity, mood: name or hash, rank?: 0..6 (4) } or { entity, clear: true }; waitMs?: how long the face may take. A mood was
// seen to take up to 0.8 seconds to go, so a second is not enough to say on a busy computer that it stands.
Json opMood(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Ent e;
    if (!pedOf(req, e, err)) return {};
    const bool clear = req.boolean("clear", false);
    uint32_t mood = 0;
    if (!clear && !hashOf(req.get("mood"), mood)) { err = "face.mood: mood is a name (\"moodangry\") or a hash, or clear: true"; return {}; }
    const int rank = int(std::max(0.0, std::min(6.0, req.num("rank", 4))));
    if (simAdapter()) {
        if (clear) g_simMood.erase(e); else g_simMood[e] = mood;
        return envelope("verified", "engine.face", ledgerIdOf(e), Json::object().set("mood", clear ? Json() : Json(hex32(mood))), Json::object().set("method", "simulated"));
    }
    const Face before = faceOf(e);
    if (!before.ok) return envelope("failed", "engine.face", ledgerIdOf(e), {}, {}, {}, kNoFace);
    return askFace("face.mood", e, connId, connGen, clear ? kNatClearMood : kNatSetMood, {e.a, e.b, mood, uint64_t(rank)}, [e, mood, clear, rank, before](const Face& now, bool last, Json& out) {
        const bool taken = clear ? now.mood != before.mood || !before.mood || before.rank <= 1 : now.mood == mood, outranked = !clear && now.rank > fc::kRanks[rank];
        if (!taken && !last && !outranked) return false;
        const std::string why = taken ? "" : clear ? "the mood stands: the game or one of its scripts keeps it" :
            outranked ? "a mood of a higher rank stands (" + hex32(now.mood) + ", rank " + std::to_string(now.rank) + "): ask with rank 6" :
            !awake(now) ? kFaceOff : "the face did not take it: the game has no such mood for this kind of face";
        out = envelope(taken ? "verified" : "failed", "engine.face", ledgerIdOf(e), faceJson(now).set("before", before.mood ? Json(hex32(before.mood)) : Json()),
                       Json::object().set("method", "read from the ped's face component"), {}, why);
        return true;
    }, std::clamp(req.num("waitMs", clear ? 6000 : 1000), 200.0, 8000.0));
}

// { entity, clip, dict, rank?: 1..20 (1), stands? }: the dictionary has to be loaded. rank: which clip it may end;
// stands: its rank while it plays, which says which clips may end it (rank, unless said).
Json opPlay(const Json& req, int connId, uint64_t connGen, std::string& err) {
    Ent e;
    if (!pedOf(req, e, err)) return {};
    uint32_t clip = 0, dict = 0;
    if (!hashOf(req.get("clip"), clip) || !hashOf(req.get("dict"), dict)) { err = "face.play: clip and dict are names or hashes"; return {}; }
    const int rank = int(std::clamp(req.num("rank", 1), 1.0, 20.0));
    const int stands = int(std::clamp(req.num("stands", rank), 1.0, 20.0));
    const Json shown = Json::object().set("clip", hex32(clip)).set("dict", hex32(dict)).set("rank", double(stands));
    if (simAdapter()) return envelope("verified", "engine.face", ledgerIdOf(e), shown, Json::object().set("method", "simulated"));
    const Face before = faceOf(e);
    if (!before.ok) return envelope("failed", "engine.face", ledgerIdOf(e), {}, {}, {}, kNoFace);
    if (!sehHasClip(gameBaseAddr(), dict, clip)) return envelope("failed", "engine.face", ledgerIdOf(e), {}, {}, {}, "no such clip in that dictionary, or the dictionary is not loaded (anim.dictionary(dict, \"load\"))");
    if (before.clipMark == fc::kClipMark && before.clipRank > 1) {
        // The native would say nothing and the clip that stands would pass for ours.
        if (before.clipRank > rank) return envelope("failed", "engine.face", ledgerIdOf(e), faceJson(before), {}, {}, "a clip of a higher rank plays on this face (" + std::to_string(before.clipRank) + "; asked with " + std::to_string(rank) + ")");
        sehClipRank(gameBaseAddr(), e, 1);
    }
    return askFace("face.play", e, connId, connGen, kNatPlay, {e.a, e.b, clip, dict}, [e, shown, stands](const Face& now, bool last, Json& out) {
        // The mark stands while a short clip plays and goes when it ends; a new clip that exists takes the place of one still playing.
        const bool taken = now.clipMark == fc::kClipMark;
        if (!taken && !last) return false;
        if (taken && stands > 1) sehClipRank(gameBaseAddr(), e, stands);
        out = envelope(taken ? "verified" : "failed", "engine.face", ledgerIdOf(e), shown, Json::object().set("method", "the ped's face component says a clip is playing"), {},
                       taken ? "" : !awake(now) ? kFaceOff : "the face did not take the clip");
        return true;
    });
}

const OpModule kFace{"engine.face", available, {
    {"face.read", opRead, "entity: ped", "the ped's face component"},
    {"face.mood", opMood, "entity: ped; mood: name or hash | clear: true; rank?: 0..6", "the mood that stands afterwards", true},
    {"face.play", opPlay, "entity: ped; clip; dict (loaded); rank?, stands?: 1..20", "the face component says a clip is playing", true},
}};

}  // namespace
}  // namespace ks
