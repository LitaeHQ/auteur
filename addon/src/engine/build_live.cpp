// Auteur - what the way to a new build of the game asks of the running game (mcp/lang/modules/adapt.mjs): which file the game was
// loaded from, a copy of its image when there is no such file to read, and the few offsets no search in the code can find,
// read off the game's own objects against what its natives say of them.
#include "engine/builds/b1794606036.h"
#include "engine/engine.h"
#include "engine/image.h"
#include "runtime/runtime.h"

#include <psapi.h>

#include <atomic>
#include <cmath>
#include <cstring>
#include <string>
#include <thread>
#include <vector>

namespace ks {
namespace {

constexpr const char* kProvider = "engine.build_live";

std::string narrow(const wchar_t* w) {
    const int n = WideCharToMultiByte(CP_UTF8, 0, w, -1, nullptr, 0, nullptr, nullptr);
    std::string s(n > 0 ? size_t(n) : 1, '\0');
    if (n > 0) WideCharToMultiByte(CP_UTF8, 0, w, -1, &s[0], n, nullptr, nullptr);
    s.pop_back();
    return s;
}
std::string moduleFile(HMODULE m) {
    wchar_t path[MAX_PATH * 2] = {};
    return GetModuleFileNameW(m, path, DWORD(std::size(path))) ? narrow(path) : std::string();
}

// {} -> { process, image: file | null, base, build, size, viceHookBuild }: where the program and the game's image came from.
Json opSource(const Json&, int, uint64_t, std::string&) {
    const uint64_t base = gameBaseAddr();
    HMODULE m = nullptr;
    // The image can be a program of its own, or one a layer mapped itself: then Windows has no file for it.
    const bool module = base && GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, reinterpret_cast<LPCWSTR>(base), &m) && reinterpret_cast<uint64_t>(m) == base;
    const std::string image = module ? moduleFile(m) : std::string();
    std::string known;
    if (HMODULE vh = GetModuleHandleW(L"ViceHook.dll"))
        if (auto name = reinterpret_cast<int (*)(char*, int)>(reinterpret_cast<void*>(GetProcAddress(vh, "getGameBuildName")))) { char t[96] = {}; name(t, int(sizeof t)); known = t; }
    image::Head h;
    const bool head = image::head(base, readMem, &h);
    return envelope("verified", kProvider, "source",
                    Json::object().set("process", moduleFile(nullptr)).set("image", image.empty() ? Json() : Json(image)).set("base", hex(base)).set("build", double(gameBuild()))
                        .set("stamp", head ? double(h.nt.FileHeader.TimeDateStamp) : 0.0).set("size", head ? double(h.nt.OptionalHeader.SizeOfImage) : 0.0).set("viceHookBuild", known),
                    Json::object().set("method", "Windows' own list of what is loaded, and the header in memory"));
}

// ---- A copy of the image ----------------------------------------------------------------------
// Written by a thread of its own: the game does not wait for a disk. What is not readable is written as zeros.
struct Dump { std::atomic<int> state{0}; std::atomic<uint64_t> done{0}; uint64_t size = 0; std::string file, why; } g_dump;  // 0 none, 1 writes, 2 done, 3 failed
std::thread g_dumper;
std::atomic<bool> g_stop{false};
void dumpImage(std::wstring file, uint64_t base, uint64_t size) {
    HANDLE f = CreateFileW(file.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (f == INVALID_HANDLE_VALUE) { g_dump.why = "the file cannot be written"; g_dump.state = 3; return; }
    std::vector<uint8_t> part(1 << 16);
    bool ok = true;
    for (uint64_t at = 0; ok && at < size && !g_stop; at += part.size()) {
        const size_t n = size_t(std::min<uint64_t>(part.size(), size - at));
        if (!readMem(base + at, part.data(), n)) for (size_t p = 0; p < n; p += 0x1000) if (!readMem(base + at + p, part.data() + p, std::min<size_t>(0x1000, n - p))) std::memset(part.data() + p, 0, std::min<size_t>(0x1000, n - p));
        DWORD wrote = 0;
        ok = WriteFile(f, part.data(), DWORD(n), &wrote, nullptr) && wrote == n;
        g_dump.done = at + n;
    }
    CloseHandle(f);
    if (!ok || g_stop) { DeleteFileW(file.c_str()); g_dump.why = g_stop ? "the addon was loaded anew" : "the disk took no more"; g_dump.state = 3; return; }
    g_dump.state = 2;
}
// { start? } -> { state, done, size, file }: writes the game's image as it is in memory beside ViceHook.dll, or says how far that is.
Json opDump(const Json& req, int, uint64_t, std::string&) {
    if (req.boolean("start", false) && g_dump.state != 1) {
        if (g_dumper.joinable()) g_dumper.join();
        const uint64_t base = gameBaseAddr(), size = imageBytes();
        wchar_t path[MAX_PATH * 2] = {};
        if (!size || !GetModuleFileNameW(GetModuleHandleW(L"ViceHook.dll"), path, DWORD(std::size(path)))) return envelope("failed", kProvider, "dump", {}, {}, {}, "the game's image is not readable");
        std::wstring file = path;
        file = file.substr(0, file.find_last_of(L"\\/") + 1) + L"Auteur.image-" + std::to_wstring(gameBuild()) + L".bin";
        g_dump.done = 0; g_dump.size = size; g_dump.file = narrow(file.c_str()); g_dump.why.clear(); g_dump.state = 1;
        g_dumper = std::thread(dumpImage, file, base, size);
    }
    static const char* const kStates[] = {"none", "writing", "done", "failed"};
    const int s = g_dump.state;
    return envelope(s == 3 ? "failed" : "verified", kProvider, "dump", Json::object().set("state", kStates[s]).set("done", double(g_dump.done.load())).set("size", double(g_dump.size)).set("file", g_dump.file),
                    Json::object().set("method", "how much was written"), {}, s == 3 ? g_dump.why : std::string());
}
void leave() { g_stop = true; if (g_dumper.joinable()) g_dumper.join(); }

// ---- Offsets read off the running game --------------------------------------------------------
uint64_t resolve(AdrOf fn, Ent e) {
    if (!fits(fn)) return 0;
    alignas(16) uint64_t ref[2] = {e.a, e.b};
    __try { return reinterpret_cast<uint64_t (*)(const uint64_t*)>(gameBaseAddr() + fn)(ref); } __except (EXCEPTION_EXECUTE_HANDLER) { return 0; }
}
Json offsets(const std::vector<uint32_t>& v) { Json a = Json::array(); for (uint32_t x : v) a.push(double(x)); return a; }

// A gun in somebody's hand. known: its kind (a hash) and how many rounds this person has for it. Each answer is every offset
// in the gun's object that would fit; asked of people with other guns and other numbers, one is left.
Json liveGun(Ent who, uint32_t kind, int32_t total) {
    namespace wo = b1794606036::weapon_objects;
    const uint64_t base = gameBaseAddr(), ped = resolve(adr::ped_resolve, who);
    uint64_t pool = 0, storage = 0;
    uint32_t size = 0, cap = 0;
    Json out = Json::object();
    if (!ped) return out.set("why", "the person's object is not found");
    if (!fits(adr::weapon_pool) || !fits(adr::weapon_class_a) || !fits(adr::weapon_class_b)) return out.set("why", "the pool of weapon objects is not known");
    if (!readMem(base + wo::kPoolRva, &pool, 8) || !readMem(pool, &storage, 8) || !readMem(pool + 8, &size, 4) || !readMem(pool + 12, &cap, 4)) return out.set("why", "the pool of weapon objects cannot be read");
    if (size != wo::kSlotSize || !cap || cap > 4096) return out.set("why", "a weapon object has another size than Auteur knows (" + std::to_string(size) + ")");
    std::vector<uint64_t> o(size / 8);
    Json guns = Json::array();
    for (uint32_t i = 0; i < cap; ++i) {
        const uint64_t at = storage + uint64_t(i) * size + wo::kClassOff;
        uint64_t cls = 0;
        if (!readMem(at, &cls, 8) || (cls != base + wo::kClassA && cls != base + wo::kClassB) || !readMem(at, o.data(), size)) continue;
        const auto* words = reinterpret_cast<const uint32_t*>(o.data());
        std::vector<uint32_t> hash, ammo, record, owner;
        for (uint32_t k = 2; k < size / 8; ++k) {
            uint64_t e = 0;
            int32_t n[4] = {};
            if (o[k] < 0x10000 || o[k] >> 47 || (o[k] & 7)) continue;
            if (readMem(o[k] - wo::kEntityBack, &e, 8) && e == ped) owner.push_back(k * 8);
            // The record of its rounds: +4 what the magazine takes, +0xC what is in it, +0x10 all there are.
            if (readMem(o[k] + 4, n, 16) && n[3] == total && n[0] > 0 && n[0] <= 100000 && n[2] >= 0 && n[2] <= n[3] && n[2] <= n[0] + 1) record.push_back(k * 8);
        }
        if (owner.empty()) continue;
        for (uint32_t k = 4; k < size / 4; ++k) { if (words[k] == kind) hash.push_back(k * 4); if (words[k] >> 16 == (uint32_t(total) & 0xFFFF)) ammo.push_back(k * 4); }
        if (hash.empty()) continue;
        guns.push(Json::object().set("place", double(i)).set("weapon_hash", offsets(hash)).set("weapon_ammo", offsets(ammo)).set("weapon_record", offsets(record)).set("weapon_owner", offsets(owner)));
    }
    return out.set("guns", std::move(guns));
}
// The ball round something that is drawn: every offset in its draw data that holds this radius, half the diagonal of its box.
Json liveRadius(Ent what, float metres) {
    Json out = Json::object();
    const uint64_t e = resolve(adr::entity_resolve, what);
    uint64_t draw = 0;
    std::vector<float> f(0x400 / 4);
    if (!e || !fld::entity_draw_data.known() || !readMem(e + fld::entity_draw_data, &draw, 8) || !draw || !readMem(draw, f.data(), 0x400)) return out.set("why", "its draw data is not readable");
    std::vector<uint32_t> at;
    for (uint32_t k = 0; k < f.size(); ++k) if (std::fabs(f[k] - metres) < 0.01f) at.push_back(k * 4);
    return out.set("draw_radius", offsets(at));
}
Json opLive(const Json& req, int, uint64_t, std::string& err) {
    Ent e;
    if (!parseEntStr(req.str("entity"), e)) { err = "build.live: entity is a handle"; return {}; }
    const std::string what = req.str("what");
    if (what != "gun" && what != "radius") { err = "build.live: what is gun or radius"; return {}; }
    if (!checkBuild(&err)) return {};
    Json v = what == "gun" ? liveGun(e, uint32_t(req.num("kind", 0)), int32_t(req.num("total", -1))) : liveRadius(e, float(req.num("metres", -1)));
    const std::string why = v.str("why");
    return envelope(why.empty() ? "verified" : "failed", kProvider, what, std::move(v), Json::object().set("method", "every offset whose value is what the game's natives say"), {}, why);
}

bool inGame(std::string* why) { if (!simAdapter()) return true; if (why) *why = "the simulator has none of the game's code"; return false; }
const OpModule kModule{kProvider, inGame, {
    {"build.source", opSource, "", "read from Windows and from the header in memory"},
    {"build.dump", opDump, "start?: true writes the game's image as it is in memory beside ViceHook.dll", "how much is written"},
    {"build.live", opLive, "what: gun or radius; entity; kind and total (gun): the weapon's hash and the person's rounds for it; metres (radius)", "every offset that holds what the natives say"},
}, {nullptr, nullptr, leave}};

}  // namespace
}  // namespace ks
