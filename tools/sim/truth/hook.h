// The functions of ViceHook.dll the addon asks for by name, for the simulator's ViceHook.dll. Included by sim.cpp outside
// its namespace. What only the game can answer is not here: the addon then says that the simulator does not act it out.
namespace {
using truth::byId; using truth::car; using truth::gunInHand; using truth::mind;
Ent* entOf(const Entity& v) { return findPair(v.a, v.b); }
int copyText(const std::string& s, char* out, int cap) { if (out && cap > 0) { strncpy(out, s.c_str(), size_t(cap) - 1); out[cap - 1] = 0; } return int(s.size()); }
std::string g_objective; double g_objectiveTo = 0;
int g_message = 0, g_subtitles = 0;
struct Prompt { uint32_t action; };
std::map<int, Prompt> g_prompts;
std::map<uint32_t, std::string> g_labels;
std::map<uint32_t, float> g_lookVars;
std::map<std::pair<uint32_t, std::string>, float> g_stats;
std::map<std::pair<uint64_t, uint32_t>, float> g_handling;
std::map<uint64_t, std::string> g_plates;
std::map<uint64_t, double> g_made;
std::map<std::pair<uint64_t, uint32_t>, int> g_items;
std::map<uint32_t, std::vector<ks::SimMetaComponent>> g_outfits;
uint32_t g_station = 0, g_nextOutfit = 0x5A000001u;
int64_t g_money[4] = {500, 0, 1000, 0};
struct Sound { double from, ms; float volume; bool loop; };
std::map<int, Sound> g_playing;
int g_nextSound = 1;
// What a middling car answers; the numbers of a real model are the game's.
const std::map<uint32_t, float>& handlingOf() {
    static const std::map<uint32_t, float> m = {{VH_HANDLING_MASS, 1500}, {VH_HANDLING_TOP_SPEED, 55}, {VH_HANDLING_SPEED_CAP, 150}, {VH_HANDLING_TURN_CAP, 6}, {VH_HANDLING_UPSHIFT, 0.9f}, {VH_HANDLING_GEAR_COUNT, 6},
        {VH_HANDLING_GRIP, 1}, {VH_HANDLING_BRAKE_FORCE, 1}, {VH_HANDLING_TRACTION_BIAS, 0.49f}, {VH_HANDLING_LOW_SPEED_TRACTION_LOSS, 1}, {VH_HANDLING_STEERING_LOCK, 0.65f}, {VH_HANDLING_HANDBRAKE_FORCE, 1}, {VH_HANDLING_WHEEL_MASS, 16}, {VH_HANDLING_BRAKE_BIAS, 0.6f}};
    return m;
}
}  // namespace

VH_API int getHookFeature(const char* name) { return name && GetProcAddress(GetModuleHandleW(L"ViceHook.dll"), name) ? 1 : -1; }
VH_API int getHookBuild(char* out, int cap) { return copyText("simulator", out, cap); }

// ---- words on the screen: kept and read back; nothing is drawn ----
VH_API BOOL hudObjective(const char* text, int ms) { g_objective = text ? text : ""; g_objectiveTo = simNowMs() + ms; return !g_objective.empty(); }
VH_API BOOL hudObjectiveClear() { g_objective.clear(); return TRUE; }
VH_API int hudObjectiveGet(char* out, int cap) { return copyText(simNowMs() < g_objectiveTo ? g_objective : "", out, cap); }
VH_API int hudHint(const char*, const char* body, float seconds) { return body && *body && seconds > 0 ? ++g_message : 0; }
VH_API void hudHintClear(int) {}
VH_API uint32_t hudSubtitle(const char* text, int) { return text && *text ? uint32_t(++g_subtitles) : 0; }
VH_API BOOL hudSubtitleClear(uint32_t handle) { return handle != 0; }
VH_API int hudSubtitleCount() { return g_subtitles; }
VH_API int hudNotice(int, const char* text, float seconds) { return text && *text && seconds > 0 ? ++g_message : 0; }
VH_API void hudNoticeClear(int, int) {}
VH_API int hudPromptFor(const char* text, uint32_t action) { if (!text || !*text) return 0; g_prompts[++g_message] = {action}; return g_message; }
VH_API BOOL hudPromptPressed(int handle) { auto it = g_prompts.find(handle); return it != g_prompts.end() && truth::pressed(it->second.action) > 0.5f; }
VH_API BOOL hudPromptShown(int handle) { return g_prompts.count(handle) != 0; }
VH_API void hudPromptDelete(int handle) { g_prompts.erase(handle); }
VH_API BOOL textLabelSet(uint32_t label, const char* text) { if (!text) return FALSE; g_labels[label] = text; return TRUE; }
VH_API void textLabelClear(uint32_t label) { g_labels.erase(label); }
VH_API int textLabelGet(uint32_t label, char* out, int cap) {
    auto it = g_labels.find(label);
    if (it != g_labels.end()) return copyText(it->second, out, cap);
    return copyText("(the simulator has none of the game's texts)", out, cap);
}

// ---- the picture ----
VH_API int cameraViewMode() { return truth::g_view; }
VH_API BOOL cameraViewModeSet(int mode) { if (mode != -1 && mode != 0 && mode != 2) return FALSE; truth::g_view = mode == -1 ? 0 : mode; return TRUE; }  // -1 gives it back, and then it is the third person (live)
VH_API BOOL timecycleSet(uint32_t modifier, float) { return modifier != 0; }
VH_API void timecycleClear() {}
VH_API BOOL timecycleVarGet(uint32_t var, float* value) { if (!value) return FALSE; auto it = g_lookVars.find(var); *value = it == g_lookVars.end() ? 0.0f : it->second; return TRUE; }
VH_API BOOL timecycleVarSet(uint32_t var, float value) { g_lookVars[var] = value; return TRUE; }
VH_API void timecycleVarClear(uint32_t var) { if (var) g_lookVars.erase(var); else g_lookVars.clear(); }

// ---- the engine's own numbers by name: the simulator keeps those that say whether the weather is held ----
static bool weatherField(const char* name, double& v) {
    if (!name) return false;
    if (!strcmp(name, "weather.frozen")) v = truth::g_weatherHeld;
    else if (!strcmp(name, "weather.forced_type")) v = truth::g_weatherForced ? 1 : -1;
    else if (!strcmp(name, "weather.change_type") || !strcmp(name, "weather.scripted_type")) v = -1;
    else return false;
    return true;
}
VH_API int gameFieldInfo(const char* name, char* out, int cap) {
    double v = 0;
    if (weatherField(name, v)) { copyText("how the weather is held", out, cap); return 1; }
    copyText("the simulator does not act out this number of the engine: only the game can show it", out, cap);
    return 0;
}
VH_API BOOL gameFieldGet(Entity, const char* name, double* value) { return value && weatherField(name, *value); }
VH_API BOOL gameFieldSet(Entity, const char* name, double value) { if (!name || strcmp(name, "weather.frozen") || !std::isfinite(value)) return FALSE; truth::g_weatherHeld = value != 0; return TRUE; }

// ---- vehicles ----
VH_API BOOL vehiclePlateGet(Vehicle v, char* out, int cap) {
    Ent* e = entOf(v);
    if (!e || e->kind != 2) return FALSE;
    std::string& p = g_plates[e->id];
    if (p.empty()) { char t[9]; const unsigned n = unsigned(e->id * 7919u); snprintf(t, sizeof t, "%c%c%u  %02u%c", 'A' + n % 26, 'A' + n / 26 % 26, n % 10, n / 10 % 100, 'A' + n / 7 % 26); p = t; }
    copyText(p, out, cap);
    return TRUE;
}
VH_API BOOL vehiclePlateSet(Vehicle v, const char* text) {
    Ent* e = entOf(v);
    if (!e || e->kind != 2 || !text) return FALSE;
    std::string t = text;
    if (t.empty() || t.size() > 8 || simNowMs() - e->ext["madeMs"] > 1000) return FALSE;  // only in the first second
    for (char& c : t) { c = char(toupper(uint8_t(c))); if (!isalnum(uint8_t(c)) && c != ' ') return FALSE; }
    t.resize(8, ' ');
    g_plates[e->id] = t;
    return TRUE;
}
uint64_t g_gripAt = 0;
VH_API BOOL vehicleHandlingGet(Vehicle v, uint32_t field, float* out) {
    const Ent* e = entOf(v);
    if (!e || e->kind != 2 || !out) return FALSE;
    // The game puts the grip back to 1 once the wheels have used it, so only the frame that set it reads it.
    if (auto it = g_handling.find({e->id, field}); it != g_handling.end() && (field != VH_HANDLING_GRIP || g_frame == g_gripAt)) { *out = it->second; return TRUE; }
    if (field >= VH_HANDLING_GEAR_RATIO(0) && field < VH_HANDLING_GEAR_RATIO(7)) { static const float r[7] = {-3.2f, 3.3f, 2.1f, 1.5f, 1.15f, 0.95f, 0.8f}; *out = r[field - VH_HANDLING_GEAR_RATIO(0)]; return TRUE; }
    if (const auto* k = truth::known(e->model); k && k->kind == 2) {  // what is on file of this model
        if (field == VH_HANDLING_MASS && k->mass) { *out = float(k->mass) * 10; return TRUE; }
        if (field == VH_HANDLING_TOP_SPEED && k->top) { *out = float(k->top) / 3.6f * 1.1f; return TRUE; }
    }
    auto it = handlingOf().find(field);
    if (it == handlingOf().end()) return FALSE;
    *out = it->second;
    return TRUE;
}
VH_API BOOL vehicleHandlingSet(Vehicle v, uint32_t field, float value) {
    const Ent* e = entOf(v);
    if (!e || e->kind != 2 || !handlingOf().count(field) || field == VH_HANDLING_GEAR_COUNT || !std::isfinite(value) || value < 0) return FALSE;
    if (field == VH_HANDLING_GRIP) { if (value < 0.01f) return FALSE; g_gripAt = g_frame; car(*entOf(v)).grip = value; }
    g_handling[{e->id, field}] = value;
    return TRUE;
}
VH_API void vehicleHandlingReset(Vehicle v) { const Ent* e = entOf(v); if (e) car(*e).grip = 1; if (e) for (auto it = g_handling.begin(); it != g_handling.end();) it = it->first.first == e->id ? g_handling.erase(it) : std::next(it); }
VH_API int vehicleWheels(Ped v, VhWheel* out, int cap) {
    const Ent* e = entOf(v);
    if (!e || e->kind != 2) return -1;
    for (int i = 0; i < std::min(4, cap); ++i) out[i] = {0.34f, e->speed / 0.34f, 3700.0f, i < 2 ? 0.0f : 0.5f, i < 2 ? 0u : 1u};
    return 4;
}
VH_API BOOL vehiclePedal(Ped v, int pedal, float value, int ms) {
    Ent* e = entOf(v);
    if (!e || e->kind != 2) return FALSE;
    truth::Car& c = car(*e);
    if (e->frozen || !c.engine) return TRUE;
    (pedal == VH_PEDAL_GAS ? c.gas : c.brake) = value;
    (pedal == VH_PEDAL_GAS ? c.brake : c.gas) = 0;
    c.pedalTo = simNowMs() + std::max(120, ms);
    return TRUE;
}
VH_API BOOL vehicleSirenTraffic(Vehicle v, BOOL) { truth::cannot("records"); const Ent* e = entOf(v); return e && e->kind == 2; }

// ---- weapons ----
VH_API int pedAmmo(Ped p, VhAmmo* out, int cap) {
    Ent* e = entOf(p);
    if (!e || e->kind != 1) return -1;
    const uint32_t w = gunInHand(e);
    if (!w) return 0;
    if (out && cap > 0) out[0] = {w, truth::magazine(w), truth::rounds(*e, w), truth::total(*e, w)};
    return 1;
}
VH_API BOOL pedAmmoSet(Ped p, uint32_t weapon, int rounds, int total) {
    Ent* e = entOf(p);
    if (!e || gunInHand(e) != weapon || rounds < 0 || rounds > total || rounds > truth::magazine(weapon)) return FALSE;
    e->ext[w2AmmoKey(w2Joaat(w2Weapon(weapon)->ammo))] = total;
    truth::g_rounds[{e->id, weapon}] = rounds;
    return TRUE;
}
VH_API BOOL weaponStatGet(uint32_t weapon, const char* stat, float* value) {
    static const std::map<std::string, float> d = {{"accuracy_spread", 1.5f}, {"recoil_accuracy_max", 1.0f}, {"recoil_error_time", 0.5f}, {"recoil_recovery_rate", 1.0f}};
    if (!stat || !value || !truth::isGun(weapon) || !d.count(stat)) return FALSE;
    auto it = g_stats.find({weapon, stat});
    *value = it == g_stats.end() ? d.at(stat) : it->second;
    return TRUE;
}
VH_API BOOL weaponStatSet(uint32_t weapon, const char* stat, float value) { float was; if (!weaponStatGet(weapon, stat, &was) || !(value >= 0 && value <= 100)) return FALSE; g_stats[{weapon, stat}] = value; return TRUE; }
VH_API BOOL weaponStatClear(uint32_t weapon, const char* stat) {
    BOOL any = FALSE;
    for (auto it = g_stats.begin(); it != g_stats.end();) if ((!weapon || it->first.first == weapon) && (!stat || it->first.second == stat)) { it = g_stats.erase(it); any = TRUE; } else ++it;
    return any;
}

// ---- posing ----
VH_API BOOL pedBoneRotationSet(Ped p, int tag, float x, float y, float z) { Ent* e = entOf(p); return e && truth::poseBone(*e, tag, x, y, z); }
VH_API void pedBoneRotationClear(Ped p, int tag) { if (Ent* e = entOf(p)) truth::unposeBone(*e, tag); }
VH_API BOOL pedBoneTransformSet(Ped p, int tag, float x, float y, float z, float sx, float sy, float sz) {
    Ent* e = entOf(p);
    return e && truth::boneByTag(tag) >= 0 && std::max({std::fabs(x), std::fabs(y), std::fabs(z)}) <= 1 && std::min({sx, sy, sz}) >= 0.1f && std::max({sx, sy, sz}) <= 4 && truth::moveBone(*e, tag, x, y, z);
}
VH_API void pedBoneTransformClear(Ped p, int tag) { if (Ent* e = entOf(p)) truth::unmoveBone(*e, tag); }

// ---- looks, things in the pocket, money, saves ----
VH_API int pedWorn(Ped p, VhWornPiece* out, int cap) { truth::cannot("looks"); const Ent* e = entOf(p); if (!e || e->kind != 1) return -1; for (int i = 0; i < std::min(cap, int(e->components.size())); ++i) out[i] = {e->components[size_t(i)].item, e->components[size_t(i)].category}; return int(e->components.size()); }
VH_API BOOL pedWornRemove(Ped p, uint32_t item) { Ent* e = entOf(p); if (!e) return FALSE; for (size_t i = 0; i < e->components.size(); ++i) if (e->components[i].item == item) { e->components.erase(e->components.begin() + ptrdiff_t(i)); return TRUE; } return FALSE; }
VH_API uint32_t outfitSave(Ped p) { const Ent* e = entOf(p); if (!e || e->kind != 1) return 0; g_outfits[g_nextOutfit] = e->components; return g_nextOutfit++; }
VH_API BOOL outfitApply(Ped p, uint32_t outfit) { Ent* e = entOf(p); auto it = g_outfits.find(outfit); if (!e || it == g_outfits.end()) return FALSE; e->components = it->second; return TRUE; }
VH_API void outfitRelease(uint32_t outfit) { g_outfits.erase(outfit); }
VH_API int itemCount(Ped p, uint32_t item) { Ent* e = entOf(p); if (!e) return -1; auto it = g_items.find({e->id, item}); return it != g_items.end() ? it->second : e->weapons.count(item) ? 1 : 0; }
VH_API BOOL giveItem(Ped p, uint32_t item, int count) { Ent* e = entOf(p); if (!e || count < 1) return FALSE; const int had = itemCount(p, item); g_items[{e->id, item}] = had + count; if (w2Weapon(item)) e->weapons.insert(item); return TRUE; }
VH_API int64_t moneyGet(int which) { return which >= 0 && which < 4 ? g_money[which] : -1; }
VH_API BOOL moneyAdd(int which, int64_t amount) { if (which < 0 || which > 2 || (which && amount <= 0) || g_money[which] + amount < 0) return FALSE; g_money[which] += amount; return TRUE; }
// The game's own autosave, asked for by its scripts all the time and written when nothing holds it. AUTEUR_SIM_SAVES names the
// file; without it nothing is written. What a hold does to it is as in ViceHook's trace.cpp: a save asked for meanwhile waits.
// What is on the phone goes into the save, and a second file stands for the Save of the pause menu, tried as often.
// AUTEUR_SIM_PHONE gives the simulator a phone (engine/phone.h); without it there is none.
#include "engine/phone.h"
double g_saveHoldTo = 0, g_pauseHoldTo = 0;
bool g_saveWaits = false;
ks::SimPhone g_phone;
// The save ViceHook does not hold, a third file, and the lock that stays when the addon goes (engine/save_routes.h).
struct SimSaveCall { uint64_t* args; uint64_t* ret; int32_t argc; int32_t retc; };
using SimSaveFn = void (*)(SimSaveCall*);
bool g_autoAsked = false;
int g_savesShut = 0;
static void simAutoSave(SimSaveCall* c) { g_autoAsked = !(g_savesShut & 1); c->ret[0] = g_autoAsked; }
SimSaveFn g_autoSave = simAutoSave;
extern "C" __declspec(dllexport) int simAutoSaveHook(SimSaveFn to, SimSaveFn* was) { *was = simAutoSave, g_autoSave = to; return 1; }
extern "C" __declspec(dllexport) void simSavesShut(int kinds) { g_savesShut = kinds; }
VH_API uint32_t holdGameSaves(DWORD ms) { g_saveHoldTo = ms ? simNowMs() + ms : 0; return g_saveWaits ? 4 : 0; }
VH_API BOOL holdPauseSave(DWORD ms, const char*) { g_pauseHoldTo = ms ? simNowMs() + ms : 0; return TRUE; }
VH_API int autosaveRunning() { return g_phone.autosaving; }
extern "C" __declspec(dllexport) ks::SimPhone* simPhone() {
    static const bool on = [] {
        if (!getenv("AUTEUR_SIM_PHONE")) return false;
        for (int i = 0; i < 6; ++i) g_phone.cells[i * 2] = 0x100 + uint32_t(i), g_phone.cells[i * 2 + 1] = i % 2 ? 4096 : 8192;
        for (int i = 0; i < 6; ++i) g_phone.order[i] = 0x200 + uint32_t(i);
        return true;
    }();
    return on ? &g_phone : nullptr;
}
static void simSaves() {
    static const std::string file = [] { char s[1024]; const DWORD n = GetEnvironmentVariableA("AUTEUR_SIM_SAVES", s, sizeof s); return std::string(s, n < sizeof s ? n : 0); }();
    static double next = simNowMs() + 500;
    static int version = 0;
    if (file.empty()) return;
    std::string phone;
    if (simPhone()) {
        for (const uint32_t c : g_phone.cells) phone += " " + std::to_string(c);
        for (const uint32_t c : g_phone.order) phone += " " + std::to_string(c);
        phone += g_phone.call ? " CALL" : "";
        // The test's own hand on the phone: what stands in this file is set.
        if (FILE* f = std::fopen((file + ".set").c_str(), "r")) { int script = 1, saving = 0; if (std::fscanf(f, "%d %d", &script, &saving) == 2) g_phone.script = script, g_phone.autosaving = saving; std::fclose(f); }
    }
    const auto write = [&](const std::string& to) { if (FILE* f = std::fopen(to.c_str(), "wb")) { std::fprintf(f, "save %d%s", ++version, phone.c_str()); std::fclose(f); } };
    if (simNowMs() >= next) {
        next = simNowMs() + 200;
        g_saveWaits = true;
        if (simPhone() && simNowMs() >= g_pauseHoldTo && !(g_savesShut & 2)) write(file + ".pause");
        uint64_t args[1] = {}, ret[4] = {};
        SimSaveCall c{args, ret, 0, 1};
        g_autoSave(&c);
    }
    if (g_autoAsked) { g_autoAsked = false; if (simPhone()) write(file + ".auto"); }
    if (!g_saveWaits || simNowMs() < g_saveHoldTo) return;
    g_saveWaits = false;
    write(file);
}
static SimFrameReg g_simSaves([](double) { simSaves(); });

VH_API BOOL poolCapacity(int kind, int* used, int* max) {
    if (kind < 0 || kind > 2 || !used || !max) return FALSE;
    *used = 0; for (const auto& [id, e] : g_world) *used += e.kind == (kind == 0 ? 1 : kind == 1 ? 2 : 3);
    *max = kind == 0 ? 600 : kind == 1 ? 700 : 8000;
    return TRUE;
}

// ---- sound: it runs for as long as the file is; nobody hears it ----
static int startSound(const wchar_t* path, float volume, BOOL loop) {
    WIN32_FILE_ATTRIBUTE_DATA f{};
    if (!path || !GetFileAttributesExW(path, GetFileExInfoStandard, &f)) return 0;
    g_playing[g_nextSound] = {simNowMs(), std::max(500.0, double(f.nFileSizeLow) / 48.0), volume, loop != FALSE};
    return g_nextSound++;
}
VH_API int audioPlay(const wchar_t* path, float volume, BOOL loop) { return startSound(path, volume, loop); }
VH_API int audioPlayAt(const wchar_t* path, Vector3, float, float volume, BOOL loop) { return startSound(path, volume, loop); }
VH_API int audioError(char* out, int cap) { return copyText("no such file", out, cap); }
VH_API BOOL audioStop(int id) { return g_playing.erase(id) ? TRUE : FALSE; }
VH_API BOOL audioVolume(int id, float volume) { auto it = g_playing.find(id); if (it == g_playing.end()) return FALSE; it->second.volume = volume; return TRUE; }
VH_API int audioPlaying(int id) { auto it = g_playing.find(id); return it == g_playing.end() ? -1 : it->second.loop || simNowMs() - it->second.from < it->second.ms ? 1 : 0; }
VH_API BOOL audioState(int id, uint64_t* samples, float* volume) { auto it = g_playing.find(id); if (it == g_playing.end()) return FALSE; if (samples) *samples = uint64_t((simNowMs() - it->second.from) * 48); if (volume) *volume = it->second.volume; return TRUE; }
VH_API BOOL audioMove(int id, Vector3) { return g_playing.count(id) != 0; }
VH_API uint32_t radioStationNow() { const Ent* me = byId(kPlayer); return me && me->inVeh ? g_station : 0; }  // off until one is tuned in
VH_API BOOL radioStationTune(uint32_t station) { const Ent* me = byId(kPlayer); if (!me || !me->inVeh) return FALSE; g_station = station; return TRUE; }
