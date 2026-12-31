// See borrowed.h: one list of what is taken from the game, and one place where it goes back.
#include "runtime/borrowed.h"

#include <algorithm>
#include <list>

#include "engine/builds/b1794606036.h"
#include "runtime/runtime.h"

namespace ks {
namespace {

namespace nat = b1794606036::nat;

struct Entry {
    std::string what, key;
    BorrowOwner owner;
    GiveBack back;
    double sinceMs = 0;
    bool over = false;  // its owner is done: it goes back as soon as the game lets it
};
std::list<Entry> g_out;
BorrowOwner g_who;
uint64_t g_returned = 0;

bool wantedByAnother(const Entry& e) {
    return std::any_of(g_out.begin(), g_out.end(), [&](const Entry& o) { return &o != &e && o.what == e.what && o.key == e.key; });
}

// ---- natives that take something, and what gives it back ------------------------------------
constexpr uint64_t kNatSetFocusEntity = 0x70B42CF66AA5122Aull;       // SET_FOCUS_ENTITY
constexpr uint64_t kNatSetFocusPos = 0x99BABF1DDA091077ull;          // SET_FOCUS_POS_AND_VEL
constexpr uint64_t kNatSetupFocus = 0xF1D3C794F879B039ull;           // _SETUP_STREAMING_FOCUS
constexpr uint64_t kNatClearFocus = 0x1B6C104179335083ull;           // CLEAR_FOCUS
constexpr uint64_t kNatSetHdArea = 0x05CA34B247746FA5ull;            // SET_HD_AREA
constexpr uint64_t kNatClearHdArea = 0xB1AD8D7227C4DDBCull;          // CLEAR_HD_AREA
constexpr uint64_t kNatLoadScene = 0x1C49648FC78528B6ull;            // NEW_LOAD_SCENE_START
constexpr uint64_t kNatLoadSphere = 0x40D0E830AEC0755Aull;           // NEW_LOAD_SCENE_START_SPHERE
constexpr uint64_t kNatLoadSceneStop = 0x63C1863CA574FEE6ull;        // NEW_LOAD_SCENE_STOP
constexpr uint64_t kNatPinInterior = 0x4097FE9742C2CC15ull;          // PIN_INTERIOR_IN_MEMORY
constexpr uint64_t kNatUnpinInterior = 0x7EB09FAAF802E5F4ull;        // UNPIN_INTERIOR
constexpr uint64_t kNatRequestTxd = 0x4B9BA7B224E42F80ull;           // REQUEST_STREAMED_TXD
constexpr uint64_t kNatDropTxd = 0x089D534D7DCD0C82ull;              // SET_STREAMED_TXD_AS_NO_LONGER_NEEDED
constexpr uint64_t kNatRequestClipSet = 0x857DFED91089EE4Aull;       // REQUEST_CLIP_SET
constexpr uint64_t kNatRemoveClipSet = 0x1183290F7E805E4Eull;        // REMOVE_CLIP_SET
constexpr uint64_t kNatRequestPtfx = 0x43F2B1700D4DCAC4ull;          // REQUEST_NAMED_PTFX_ASSET
constexpr uint64_t kNatRemovePtfx = 0x61E37E5D0DF7997Dull;           // REMOVE_NAMED_PTFX_ASSET
constexpr uint64_t kNatHighSpeed = 0x03E1D92B25423A35ull;            // _SET_OVERRIDE_HIGH_SPEED_STREAMING
constexpr uint64_t kNatClearHighSpeed = 0x3DFFFD21CFF3EA1Eull;       // _CLEAR_OVERRIDE_HIGH_SPEED_STREAMING
constexpr uint64_t kNatSetStreaming = 0xC3DA0D0CF636657Dull;         // SET_STREAMING
constexpr uint64_t kNatCullMap = 0x41E264A6206A2CCBull;              // SET_ALL_MAPDATA_CULLED
constexpr uint64_t kNatCreateCamParams = 0xD81D29F467466460ull;      // CREATE_CAMERA_WITH_PARAMS

// How the give-back is called: with nothing, with the thing itself, with the camera and a false, or with the switch turned.
enum Call { kNothing, kSame, kCamera, kSwitchOn, kSwitchOff, kCamsOff };
enum Key { kOne, kFirstCell, kResult };
struct Takes {
    uint64_t take, back;
    const char* what;
    Key key;
    Call call;
    int onlyWhen = -1;  // 0 or 1: it takes something only when its first cell is that; the other value gives it back
};
constexpr Takes kTakes[] = {
    {kNatSetFocusEntity, kNatClearFocus, "streaming focus", kOne, kNothing},
    {kNatSetFocusPos, kNatClearFocus, "streaming focus", kOne, kNothing},
    {kNatSetupFocus, kNatClearFocus, "streaming focus", kOne, kNothing},
    {kNatSetHdArea, kNatClearHdArea, "sharp area", kOne, kNothing},
    {kNatLoadScene, kNatLoadSceneStop, "loaded place", kOne, kNothing},
    {kNatLoadSphere, kNatLoadSceneStop, "loaded place", kOne, kNothing},
    {kNatPinInterior, kNatUnpinInterior, "interior", kFirstCell, kSame},
    {nat::kRequestModel, nat::kSetModelAsNoLongerNeeded, "model", kFirstCell, kSame},
    {nat::kRequestAnimDict, nat::kRemoveAnimDict, "clip dictionary", kFirstCell, kSame},
    {kNatRequestTxd, kNatDropTxd, "texture dictionary", kFirstCell, kSame},
    {kNatRequestClipSet, kNatRemoveClipSet, "clip set", kFirstCell, kSame},
    {kNatRequestPtfx, kNatRemovePtfx, "effect asset", kFirstCell, kSame},
    {kNatHighSpeed, kNatClearHighSpeed, "streaming speed", kOne, kNothing},
    {kNatSetStreaming, kNatSetStreaming, "streaming switched off", kOne, kSwitchOn, 0},
    {kNatCullMap, kNatCullMap, "map switched off", kOne, kSwitchOff, 1},
    {nat::kRenderScriptCams, nat::kRenderScriptCams, "script camera on the screen", kOne, kCamsOff, 1},
    {nat::kCreateCamera, nat::kDestroyCam, "script camera", kResult, kCamera},
    {kNatCreateCamParams, nat::kDestroyCam, "script camera", kResult, kCamera},
};

bool giveBack(const Takes& t, uint64_t cell) {
    if (!hasNative(t.back)) return true;
    uint64_t a[6] = {};
    size_t n = 0;
    switch (t.call) {
    case kNothing: break;
    case kSame: a[0] = cell; n = 1; break;
    case kCamera: a[0] = cell; n = 2; break;
    case kSwitchOn: a[0] = 1; n = 1; break;
    case kSwitchOff: n = 1; break;
    case kCamsOff:
        if (cameraDirected()) return true;  // cam.* shows a camera of its own by now: it is that one's to take away
        a[3] = 1;                           // as the game's own scripts end theirs
        n = 6;
        break;
    }
    callVoid(t.back, a, n);
    return true;
}

Json entryJson(const Entry& e) {
    Json j = Json::object().set("what", e.what).set("key", e.key).set("ageS", std::floor((nowMs() - e.sinceMs) / 100) / 10).set("ownerOver", e.over);
    if (!e.owner.script.empty()) j.set("script", e.owner.script);
    if (e.owner.conn >= 0) j.set("client", runtimeConnClient(e.owner.conn, e.owner.gen));
    return j;
}
Json opList(const Json&, int, uint64_t, std::string&) {
    Json all = Json::array();
    for (const Entry& e : g_out) all.push(entryJson(e));
    const double n = double(all.a.size());
    return envelope("verified", "runtime.borrowed", "borrowed", Json::object().set("borrowed", std::move(all)).set("count", n).set("returned", double(g_returned)),
                    Json::object().set("method", "the addon's own list"));
}
// A script is over, however it ended. What it borrowed goes back; what is still in use follows when it no longer is.
Json opOver(const Json& req, int conn, uint64_t gen, std::string& err) {
    const std::string script = req.str("by");
    if (script.empty()) { err = "borrowed.over: \"by\", the script's mark, is missing"; return {}; }
    const uint64_t before = g_returned;
    borrowScriptOver(conn, gen, script);
    Json left = Json::array();
    for (const Entry& e : g_out)
        if (e.over && e.owner == BorrowOwner{conn, gen, script}) left.push(entryJson(e));
    return envelope("verified", "runtime.borrowed", script, Json::object().set("returned", double(g_returned - before)).set("inUse", std::move(left)),
                    Json::object().set("method", "the addon's own list"));
}

const OpModule kBorrowed{"runtime.borrowed", [](std::string*) { return true; }, {
    {"borrowed.list", opList, "", "what Auteur holds of the game now: scenes, loaded places, focus, cameras, models", false},
    {"borrowed.over", opOver, "by: the mark the script sent with its requests", "what it borrowed is given back; inUse goes back when it is over", false},
}, OpHooks{[](double) { borrowTick(); }, borrowClientLeft, borrowReturnAll}};

}  // namespace

const BorrowOwner& borrower() { return g_who; }
BorrowScope::BorrowScope(BorrowOwner who) : prev_(std::move(g_who)) { g_who = std::move(who); }
BorrowScope::~BorrowScope() { g_who = std::move(prev_); }

void borrow(const std::string& what, const std::string& key, GiveBack back) {
    for (Entry& e : g_out)
        if (e.what == what && e.key == key && e.owner == g_who) { e.back = std::move(back); e.over = false; return; }
    g_out.push_back(Entry{what, key, g_who, std::move(back), nowMs(), false});
}

void borrowReturned(const std::string& what, const std::string& key) {
    const size_t had = g_out.size();
    g_out.remove_if([&](const Entry& e) { return e.what == what && e.key == key; });
    g_returned += had - g_out.size();
}

void borrowNative(uint64_t id, const uint64_t* cells, size_t n, const uint64_t* result) {
    for (const Takes& t : kTakes) {
        const uint64_t first = n ? cells[0] : 0;
        const bool takes = id == t.take && (t.onlyWhen < 0 || (uint32_t(first) != 0) == (t.onlyWhen == 1));
        if (!takes && id != t.back) continue;
        const uint64_t cell = takes && t.key == kResult ? uint32_t(result[0]) : t.key == kOne ? 0 : uint32_t(first);
        const std::string key = t.key == kOne ? std::string() : hex(cell);
        if (!takes) { borrowReturned(t.what, key); continue; }  // one give-back can end more than one kind
        if (t.key == kResult && int32_t(cell) <= 0) return;     // no camera was made
        const Takes* row = &t;
        borrow(t.what, key, [row, cell](bool) { return giveBack(*row, cell); });
        return;
    }
}

void borrowTick() {
    for (auto it = g_out.begin(); it != g_out.end();) {
        if (!it->over) { ++it; continue; }
        if (!wantedByAnother(*it) && !it->back(false)) { ++it; continue; }
        it = g_out.erase(it);
        ++g_returned;
    }
}

void borrowScriptOver(int conn, uint64_t gen, const std::string& script) {
    for (Entry& e : g_out)
        if (e.owner == BorrowOwner{conn, gen, script}) e.over = true;
    borrowTick();
}

void borrowClientLeft(int conn, uint64_t gen) {
    for (Entry& e : g_out)
        if (e.owner.conn == conn && e.owner.gen == gen) e.over = true;
    borrowTick();
}

void borrowReturnAll() {
    for (Entry& e : g_out) e.back(true);
    g_returned += g_out.size();
    g_out.clear();
}

}  // namespace ks
