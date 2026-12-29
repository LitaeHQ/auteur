// Auteur - Engine boundary: core types, safe SEH/memory helpers, native gateway, and optional simulator bridge.
#pragma once
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>

#include <cmath>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>

#include "main.h"  // ViceHook SDK
#include "engine/builds/build.h"
#include "json.h"

namespace ks {

struct Ent {
    uint64_t a = 0, b = 0;
    bool valid() const { return a != 0 || b != 0; }
    bool operator==(const Ent& o) const { return a == o.a && b == o.b; }
    bool operator!=(const Ent& o) const { return !(*this == o); }
    bool operator<(const Ent& o) const { return a != o.a ? a < o.a : b < o.b; }
};

struct Vec3 {
    float x = 0, y = 0, z = 0;
};

inline float dist3(Vec3 a, Vec3 b) {
    const float dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
    return std::sqrt(dx * dx + dy * dy + dz * dz);
}
inline float dist2(Vec3 a, Vec3 b) {
    const float dx = a.x - b.x, dy = a.y - b.y;
    return std::sqrt(dx * dx + dy * dy);
}

inline uint64_t fCell(float v) {
    uint32_t u = 0;
    std::memcpy(&u, &v, 4);
    return uint64_t(u);
}
inline float cellF(uint64_t c) {
    uint32_t u = uint32_t(c);
    float v = 0;
    std::memcpy(&v, &u, 4);
    return v;
}
inline void packVec3(Vec3 v, uint64_t& c0, uint64_t& c1) {
    uint32_t ux = 0, uy = 0, uz = 0;
    std::memcpy(&ux, &v.x, 4);
    std::memcpy(&uy, &v.y, 4);
    std::memcpy(&uz, &v.z, 4);
    c0 = uint64_t(ux) | (uint64_t(uy) << 32);
    c1 = uint64_t(uz);
}
inline Vec3 unpackVec3(uint64_t c0, uint64_t c1) {
    uint32_t ux = uint32_t(c0 & 0xFFFFFFFFull);
    uint32_t uy = uint32_t(c0 >> 32);
    uint32_t uz = uint32_t(c1 & 0xFFFFFFFFull);
    Vec3 v{};
    std::memcpy(&v.x, &ux, 4);
    std::memcpy(&v.y, &uy, 4);
    std::memcpy(&v.z, &uz, 4);
    return v;
}

// Two clocks, in milliseconds. nowMs() stands still while the game is paused or runs no scripts: every deadline, wait and
// playhead uses it, so a pause costs none of them anything. realMs() goes on (QueryPerformanceCounter): for what is
// compared with a clock outside the game.
double nowMs();
double realMs();
void clockSkip(double ms);  // this much of realMs() did not count (the frame loop in auteur.cpp says so)
std::string hex(uint64_t v);
std::string hex32(uint32_t v);
bool parseCell(const std::string& s, uint64_t& out);
bool parseEntStr(const std::string& s, Ent& out);
std::string entStr(Ent e);
Json entJson(Ent e);
std::string lowerStr(std::string s);
uint32_t joaat(const char* s);
uint64_t modelKey(const std::string& name);

// ---- Marker & Journal (shared with auteur.cpp) -------------------------------------------
void setMarkerContext(const char* op, const char* phase, const char* target);
void clearMarkerContext();
// The operations running across frames right now ("ped.giveWeapon ped:3, world.teleport"), or "" for none. Kept in
// the marker file, so the next start can say what was in flight when a game process ended without unloading.
void setMarkerFlight(const std::string& text);
void journalWrite(const char* mark, uint64_t seq, const std::string& text);

// ---- Build & SEH-guarded memory / native calls ----------------------------------------------
uint32_t gameBuild();
uint64_t gameBaseAddr();
inline bool checkBuild1794606036(std::string* why = nullptr) { return checkBuild(why); }  // the older name: any build there is a description of
bool readable(uint64_t p, size_t n = 1);
bool readMem(uint64_t p, void* out, size_t n);
Json regionStats();  // how often Windows was asked whether memory is readable, and how long that took
bool checkSig(uint64_t rva, const uint8_t* sig, size_t len);
unsigned rawCall(uint64_t id, const uint64_t* cells, size_t n, uint64_t (&out16)[16], bool unsafe = false);  // the game writes all 16
bool isNativeRefused(uint64_t id);
bool hasNative(uint64_t id);

// Convenience typed native calls (all SEH-guarded via rawCall)
bool callBool(uint64_t id, const uint64_t* cells, size_t n, bool* out, unsigned* fault = nullptr);
bool callInt(uint64_t id, const uint64_t* cells, size_t n, int64_t* out, unsigned* fault = nullptr);
bool callFloat(uint64_t id, const uint64_t* cells, size_t n, float* out, unsigned* fault = nullptr);
bool callEnt(uint64_t id, const uint64_t* cells, size_t n, Ent* out, unsigned* fault = nullptr);
bool callVec3(uint64_t id, const uint64_t* cells, size_t n, Vec3* out, unsigned* fault = nullptr);
bool callVoid(uint64_t id, const uint64_t* cells, size_t n, unsigned* fault = nullptr);

// ---- Optional Simulator Engine Bridge (exported by tools/sim/ViceHook.dll only) -------------
// Lets the exact same Auteur.asi binary run genuine stateful tests against tools/sim without
// fake zero-returning stubs or compile-time #ifdefs.
struct SimMetaComponent {
    uint32_t item;
    uint32_t category;
    uint8_t key[12];
};
struct SimBodyDof {
    uint32_t id;
    float value;
    float minVal;
    float maxVal;
};
struct SimAdapterV1 {
    uint32_t version;  // 1
    // MetaPed
    int (*metaped_supported)(uint32_t build);
    int (*metaped_list)(uint64_t a, uint64_t b, SimMetaComponent* out, int maxOut, int* genderOut, int* hasBaseOut);
    int (*metaped_probe)(uint64_t a, uint64_t b, uint32_t item, uint32_t pack, int* residentOut, uint8_t key12Out[12], char* reasonOut, int reasonCap);
    int (*metaped_equip)(uint64_t a, uint64_t b, uint32_t item, uint32_t pack, char* reasonOut, int reasonCap);
    int (*metaped_remove_item)(uint64_t a, uint64_t b, uint32_t item);
    int (*metaped_strip)(uint64_t a, uint64_t b, const uint32_t* cats, int nCats, int* removedOut);
    // Looks
    int (*looks_list)(uint64_t a, uint64_t b, uint32_t* idsOut, int maxOut, uint32_t* filedOut);
    int (*looks_apply)(uint64_t a, uint64_t b, uint64_t donorModel, int index, char* reasonOut, int reasonCap);
    // Body ECS
    int (*body_read)(uint64_t a, uint64_t b, SimBodyDof* out, int maxOut);
    int (*body_set)(uint64_t a, uint64_t b, uint32_t controlId, float value);
    // Vehicle Mods & Presets
    int (*vmods_list)(uint64_t a, uint64_t b, uint32_t* slotsOut, uint32_t* itemsOut, int maxOut);
    int (*vmods_fit)(uint64_t a, uint64_t b, uint32_t item, int add);
    int (*vmods_presets)(uint64_t a, uint64_t b, uint32_t* out, int maxOut);
    int (*vmods_apply_preset)(uint64_t a, uint64_t b, uint32_t preset);
    int (*vmods_paint)(uint64_t a, uint64_t b, int slot, uint32_t paintItem);
    // Camera
    int (*cam_supported)();
    int (*cam_set)(float px, float py, float pz, float tx, float ty, float tz, float fov, int* camIdOut);
    int (*cam_release)(int camId);
    int (*cam_status)(int camId, int* renderingOut);
    // Script VM & Scenario Points & AnimScene
    int (*script_threads)(int* idsOut, char namesOut[][64], int maxOut);
    int (*scenario_points)(float x, float y, float z, float radius, uint64_t* aOut, uint64_t* bOut, uint32_t* typeOut, float* pxOut, float* pyOut, float* pzOut, float* headOut, int maxOut);
    int (*animscene_status)(uint64_t a, uint64_t b, int* activeOut, char* nameOut, int nameCap);
    // Ground / Teleport helper for sim
    int (*ground_z)(float x, float y, float* zOut, int* waterOut);
};

const SimAdapterV1* simAdapter();
void simCannot(const char* what);  // in the simulator only: this answer is one that only the game can give (tools/sim/truth/unmodelled.mjs has the words)

// hostsdk.cpp: a copy of all a ped wears, kept by the game until it is dropped. 0 when it gave none.
uint32_t outfitKeep(Ent ped);
void outfitDrop(uint32_t outfit);

}  // namespace ks
