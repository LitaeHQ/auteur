// Auteur - A weather that is held stays held.
//
// _SET_WEATHER_TYPE_FROZEN keeps the game's weather cycle away, but not for certain: often the engine takes the freeze off again
// 30 seconds later, lets go of the weather that was forced and shows the cycle's. Measured on December 31: 11 of 18 freezes ended
// so, each 30.0 to 30.2 s after it was set, in one step, and no script called a native that does it. What starts those 30
// seconds is not known. CLEAR_WEATHER_TYPE_PERSIST from any script does the same.
//
// So whoever asked for a hold is remembered here, and what was taken off is put on again in the next frame. Only that: when a
// mission or another script sets a weather, one is forced, a blend is under way or a pair is set, and that is left alone.
#include "runtime/runtime.h"

#include <cmath>

namespace ks {
namespace {

constexpr char kProvider[] = "engine.weather";
constexpr uint64_t kNatSetWeather = 0x01F6A4A5A6E8B0E5ull;  // SET_WEATHER_TYPE
constexpr uint64_t kNatFreeze = 0x247EEB5028B53208ull;      // _SET_WEATHER_TYPE_FROZEN
constexpr double kMostMs = 7200000;  // as a job: nobody may be left to end it

struct { uint32_t weather = 0; double until = 0; int again = 0; } g_hold;  // until 0: none

struct Ent16 { uint64_t a, b; };
bool field(const char* name, double& v) {
    static const auto get = reinterpret_cast<BOOL (*)(Ent16, const char*, double*)>(reinterpret_cast<void*>(GetProcAddress(GetModuleHandleW(L"ViceHook.dll"), "gameFieldGet")));
    return get && get(Ent16{0, 0}, name, &v);
}
bool available(std::string* why) {
    double v = 0;
    if (field("weather.frozen", v) && field("weather.forced_type", v) && field("weather.change_type", v) && field("weather.scripted_type", v)) return true;
    if (why) *why = "this ViceHook does not read the game's weather state in this build";
    return false;
}

// { weather?: hash, on?: bool }. Without on it only reads.
Json opHold(const Json& req, int, uint64_t, std::string& err) {
    if (req.has("on")) {
        if (!req.boolean("on", false)) g_hold = {};
        else if (const Json* w = req.get("weather"); !w || !w->isNum() || !std::isfinite(w->n)) { err = "weather.hold: weather is the hash of the weather to hold"; return {}; }
        else g_hold = {uint32_t(int64_t(req.num("weather", 0))), nowMs() + kMostMs, 0};
    }
    double frozen = 0;
    field("weather.frozen", frozen);
    return envelope("verified", kProvider, "weather", Json::object().set("held", g_hold.until > 0).set("weather", double(g_hold.weather)).set("leftS", g_hold.until ? std::ceil((g_hold.until - nowMs()) / 1000) : 0.0)
                    .set("frozen", frozen != 0).set("heldAgain", g_hold.again), Json::object().set("method", "the game's own weather state"));
}

void tick(double) {
    if (!g_hold.until) return;
    if (nowMs() >= g_hold.until) { g_hold = {}; return; }
    double frozen = 1, forced = 0, change = 0, scripted = 0;
    if (!field("weather.frozen", frozen) || frozen != 0) return;
    if (!field("weather.forced_type", forced) || !field("weather.change_type", change) || !field("weather.scripted_type", scripted)) return;
    if (forced >= 0 || change >= 0 || scripted >= 0) return;
    const uint64_t set[7] = {g_hold.weather, 1, 1, 0, 0, 0, 1}, on = 1;
    if (callVoid(kNatSetWeather, set, 7) && callVoid(kNatFreeze, &on, 1)) ++g_hold.again;
}
void shutdown() { g_hold = {}; }

const OpModule kWeather{kProvider, available, {
    {"weather.hold", opHold, "on?: bool (left out: only reads); weather: hash, with on: true", "the game's own weather state; held again in every frame in which the engine let it go, two hours at most", false},
}, OpHooks{tick, nullptr, shutdown}};

}  // namespace
}  // namespace ks
