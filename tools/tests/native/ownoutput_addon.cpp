// Stands in for the rest of the addon, around its real sound files: a plugin that can be loaded and unloaded. Built by
// tools/tests/ownoutput.test.mjs.
#include "ownoutput.h"
#include "engine/builds/build.h"
#include "runtime/runtime.h"
#include "soundtap.h"

#include <map>

namespace ks {
Json envelope(const std::string& state, const std::string&, const std::string&, Json value, Json, std::vector<std::string>, const std::string& why) {
    value.set("state", state);
    if (!why.empty()) value.set("reason", why);
    return value;
}
static std::map<std::string, OpInfo>& ops() { static std::map<std::string, OpInfo> m; return m; }
static std::vector<OpHooks>& hooks() { static std::vector<OpHooks> h; return h; }
OpModule::OpModule(const char*, bool (*)(std::string*), std::initializer_list<OpInfo> list, OpHooks h) {
    for (auto& i : list) ops().emplace(i.name, i);
    hooks().push_back(h);
}
const SimAdapterV1* simAdapter() { return nullptr; }
// The stand-in game says where its sound manager is, as the description of a build does for the real one.
struct Told { uint8_t* base; uint64_t at[3]; };
static const Told* told() { const auto f = reinterpret_cast<const Told* (*)()>(reinterpret_cast<void*>(GetProcAddress(GetModuleHandleW(nullptr), "whereSoundIs"))); return f ? f() : nullptr; }
bool buildHas(GamePart, std::string*) { return told() != nullptr; }
uint64_t gameBaseAddr() { return uint64_t(told()->base); }
uint64_t whereIs(Addr a) { return told()->at[a == Addr::audio_manager ? 0 : 1]; }
uint32_t offsetIn(Fld) { return uint32_t(told()->at[2]); }
}  // namespace ks

// What the sound part was made of: the test says it, before it loads this. A copy that stays keeps saying what it was then.
extern "C" __declspec(dllexport) const char* auteurSoundSources() {
    static char made[32] = "";
    if (!made[0] && !GetEnvironmentVariableA("SOUND_SOURCES", made, sizeof made)) strcpy(made, "first");
    return made;
}
// 0: sound.tap; 1: sound.output, asked only; 2: with own false; 3: with own true. client: who asks.
extern "C" __declspec(dllexport) void leaves(int client) { for (auto& h : ks::hooks()) if (h.disconnect) h.disconnect(client, 1); }
extern "C" __declspec(dllexport) void ask(int what, int client, char* out, int size) {
    std::string err;
    Json q = Json::object();
    if (!what) q.set("ms", 60000);
    if (what > 1) q.set("own", what == 3);
    const Json a = ks::ops().at(what ? "sound.output" : "sound.tap").fn(q, client, 1, err);
    const Json* o = what ? &a : a.get("output");
    const auto word = [](const Json* j, const char* k) { const Json* v = j ? j->get(k) : nullptr; return v ? v->s : std::string("-"); };
    const Json* n = o ? o->get("ours") : nullptr;
    const auto num = [n](const char* k) { const Json* v = n ? n->get(k) : nullptr; return v ? v->n : 0; };
    snprintf(out, size, "%s from=%s playing=%d passes=%.0f late=%.0f made=%.0f why=%s %s", word(&a, "state").c_str(), word(o, "from").c_str(), o && o->get("playing") && o->get("playing")->b, num("passes"), num("late"), num("gamePasses"), word(o, "why").c_str(), word(&a, "reason").c_str());
    if (const Json* older = a.get("older")) snprintf(out + strlen(out), size - strlen(out), " older=%s", older->s.c_str());
}
// What sound.play goes by: refused is only "none".
extern "C" __declspec(dllexport) void now(char* out, int size) { const ks::SoundOutput o = ks::outputNow(true); snprintf(out, size, "from=%s why=%s", o.from.c_str(), o.why.c_str()); }
BOOL APIENTRY DllMain(HMODULE m, DWORD reason, LPVOID ending) {
    if (ks::soundCopy(m)) return auteurSoundSources(), TRUE;
    if (reason == DLL_PROCESS_ATTACH) auteurSoundSources();
    if (reason == DLL_PROCESS_DETACH && !ending) for (auto& h : ks::hooks()) if (h.shutdown) h.shutdown();
    return TRUE;
}
