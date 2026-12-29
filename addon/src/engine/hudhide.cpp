// Auteur - The game's own signs (stars, small map, texts) out of the picture, and always put back.
//
// No native hides them. The game's scripts do it with an object: a native without arguments makes a handle of the interface
// (0xBE0F39BFDF49C015, called PLAYER_ID in the lists of names), and its method ActivateContext(name, on) tells the interface what is going
// on, such as "a scripted cutscene in the game". What is shown in which context is in the game's own data. The handle has two
// more methods, without names: one ends the context, one says whether it is active. A handle holds one context.
//
// Who asked is kept here: a client that goes away, a film that ends and an addon that unloads give the signs back.
#include "engine/hudhide.h"
#include "runtime/runtime.h"

#include <algorithm>
#include <vector>

namespace ks {
namespace {

constexpr char kProvider[] = "engine.hudhide";
constexpr uint64_t kMakeHandle = 0xBE0F39BFDF49C015ull;
constexpr char kActivate[] = "ActivateContext", kEnd[] = "0xCA3845CB", kIsActive[] = "0x942D4990";
constexpr int kStays = -1, kFilm = -2;  // in place of a client

struct Asks { int conn; uint64_t gen; };
std::vector<Asks> g_asks;
uint64_t g_handle[4] = {};
// Takes star, money, small map and mission text away. UI_CTX_SCRIPTED_IN_GAME_CUTSCENE and UI_CTX_SCRIPT_ACTIVITY_CAMERA leave the
// text. Never a name the game does not know: the interface writes past its table, and the game ends soon after (Dec 29).
constexpr char kContext[] = "UI_CTX_IN_MISSION_CUTSCENE";
bool g_begun = false;

bool call(const char* method, const std::vector<uint64_t>& args, uint64_t* out, std::string& why) {
    const uint64_t at = heldAt(g_handle);
    if (!at) { why = "the handle of the interface is gone"; return false; }
    uint64_t r[16] = {};
    Json info;
    if (!engineMethodCall(at, Json(std::string(method)), args.data(), args.size(), r, info, why)) return false;
    if (out) *out = r[0];
    return true;
}
bool active() {
    uint64_t on = 0;
    std::string why;
    return g_begun && call(kIsActive, {}, &on, why) && (on & 0xFF);
}
bool end(std::string& why) {
    if (!g_begun) return true;
    const bool ok = call(kEnd, {}, nullptr, why) && !active();
    heldDrop(g_handle);
    g_begun = false;
    return ok;
}
bool begin(std::string& why) {
    if (active()) return true;
    if (!end(why) || !heldMake(kMakeHandle, g_handle, why)) return false;
    g_begun = true;
    if (call(kActivate, {uint64_t(joaat(kContext)), 1}, nullptr, why) && active()) return true;
    if (why.empty()) why = "the interface did not take the context";
    std::string ignored;
    end(ignored);
    return false;
}
bool leave(int conn, uint64_t gen, std::string& why) {
    g_asks.erase(std::remove_if(g_asks.begin(), g_asks.end(), [&](const Asks& a) { return a.conn == conn && a.gen == gen; }), g_asks.end());
    return !g_asks.empty() || end(why);
}
bool ask(int conn, uint64_t gen, std::string& why) {
    if (!begin(why)) return false;
    if (std::none_of(g_asks.begin(), g_asks.end(), [&](const Asks& a) { return a.conn == conn && a.gen == gen; })) g_asks.push_back({conn, gen});
    return true;
}

// { visible?: bool, mine?: bool, stay?: bool }. Without visible it only reads.
Json opVisible(const Json& req, int conn, uint64_t gen, std::string&) {
    std::string why;
    bool ok = true;
    if (const Json* v = req.get("visible")) {
        if (!v->b) {
            ok = ask(req.boolean("stay", false) ? kStays : conn, req.boolean("stay", false) ? 0 : gen, why);
        } else {
            ok = leave(conn, gen, why);
            std::string more;
            if (!req.boolean("mine", false)) ok = leave(kStays, 0, more) && ok;
        }
    }
    const bool hidden = active();
    if (ok && req.get("visible") && req.get("visible")->b && hidden) why = "a film or another client still has them hidden";
    return envelope(!ok ? simAdapter() ? "unsupported" : "failed" : why.empty() ? "verified" : "partial", kProvider, "hud",
                    Json::object().set("visible", !hidden).set("askedBy", double(g_asks.size())),
                    Json::object().set("method", "the interface's own answer whether the context is active"), {}, why);
}

void disconnect(int conn, uint64_t gen) { std::string why; if (!g_asks.empty()) leave(conn, gen, why); }
void shutdown() { std::string why; g_asks.clear(); end(why); }

bool available(std::string* why) {
    if (hasNative(kMakeHandle) || simAdapter()) return true;
    if (why) *why = "this game build has no native that makes the handle of the interface";
    return false;
}

const OpModule kHud{kProvider, available, {
    {"hud.visible", opVisible, "visible?: bool; mine?: with true only what this client hid itself; stay?: false: also when this client goes away",
     "the interface's own answer. Shown again when asked, when this client goes away and when the addon unloads", false},
}, OpHooks{nullptr, disconnect, shutdown}};

}  // namespace

bool hudHideForFilm(std::string& why) { return ask(kFilm, 0, why); }
void hudShowAfterFilm() { std::string why; if (!g_asks.empty()) leave(kFilm, 0, why); }
}  // namespace ks
