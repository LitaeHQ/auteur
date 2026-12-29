// Auteur - Whether the numbers story.cpp has from the game's scripts hold in the scripts of the game that runs. On a build whose
// description came from the porting tool nothing in the exe can tell: they are places in four script programs. So the programs
// that are loaded are asked: at each of those places has to stand the class, or the function, that stood there on the build the
// numbers were read from (story_numbers.h). One that differs, and missions stay off.
#pragma warning(push)
#pragma warning(disable : 4458)
#include "engine/builds/build.h"
#include "engine/story_numbers.h"
#include "runtime/runtime.h"
#pragma warning(pop)

#include <algorithm>
#include <atomic>
#include <iterator>
#include <map>
#include <mutex>
#include <set>
#include <vector>

namespace ks {
namespace {
constexpr uint32_t kThreadHash = 0x2B8, kThreadRoot = 0x270, kProgHash = 0x10, kProgTypes = 0x30, kProgImportCount = 0x144, kProgImports = 0x148, kProgCode = 0xE8;
constexpr uint32_t kRecSize = 0x88, kRecIdentity = 0x10, kRecIndex = 0x1C, kRecProgram = 0x50, kRecSizeOf = 0x70, kRecKinds = 0x7C, kRecFields = 0x80;
template <class T>
T at(uint64_t p) { T v{}; return p > 0x10000 && readMem(p, &v, sizeof v) ? v : T{}; }

// Those programs among all that the game's script threads run and import.
std::vector<uint64_t> programs(const std::set<uint32_t>& names) {
    std::vector<uint64_t> out, todo;
    std::set<uint64_t> seen;
    const auto add = [&](uint64_t p) { if (p && seen.insert(p).second) todo.push_back(p); };
    const uint64_t base = gameBaseAddr(), list = at<uint64_t>(base + whereIs(Addr::script_threads));
    const uint32_t n = at<uint16_t>(base + whereIs(Addr::script_thread_count));
    for (uint32_t i = 0; list && i < n; ++i) if (const uint64_t th = at<uint64_t>(list + 8ull * i)) {
        const uint64_t p = at<uint64_t>(th + kThreadRoot);
        if (p && at<uint32_t>(p + kProgHash) == at<uint32_t>(th + kThreadHash)) add(p);
    }
    for (size_t i = 0; i < todo.size() && i < 4096; ++i) {
        const uint64_t p = todo[i], tab = at<uint64_t>(p + kProgImports);
        if (names.count(at<uint32_t>(p + kProgHash))) out.push_back(p);
        const uint32_t imports = at<uint32_t>(p + kProgImportCount);
        for (uint32_t k = 0; tab && imports < 4096 && k < imports; ++k) add(at<uint64_t>(tab + 24ull * k));
    }
    return out;
}

// 1 the program is loaded and has what is expected, -1 it has something else, 0 it is not loaded now. What was shown once holds
// as long as the game runs.
int holds(uint32_t name, std::string* why) {
    static std::mutex lock;
    static std::map<uint32_t, std::string> shown;  // empty: it holds
    std::lock_guard<std::mutex> hold(lock);
    if (!shown.count(name)) {
        const std::vector<uint64_t> there = programs({name});
        if (there.empty()) return 0;
        const char* other = nullptr;
        for (const uint64_t p : there) {
            const uint64_t types = at<uint64_t>(p + kProgTypes), code = at<uint64_t>(p + kProgCode);
            for (const StoryClass& c : kStoryClasses) if (c.program == name) {
                const uint64_t rec = types + uint64_t(kRecSize) * c.place;
                if (!types || at<uint64_t>(rec + kRecIdentity) != c.identity || at<uint32_t>(rec + kRecIndex) != c.place || at<uint64_t>(rec + kRecProgram) != p ||
                    at<uint32_t>(rec + kRecSizeOf) != c.size || at<uint32_t>(rec + kRecKinds) != c.kinds || at<uint32_t>(rec + kRecFields) != c.fields) other = c.what;
            }
            for (const StoryCode& c : kStoryCode) if (c.program == name)
                for (int i = 0; i < 3; ++i) if (!code || at<uint64_t>(code + c.place + 8 * i) != c.bytes[i]) other = c.what;
        }
        shown[name] = other ? other : "";
    }
    if (shown[name].empty()) return 1;
    if (why) *why = "the game's scripts have something else where they had " + shown[name];
    return -1;
}

std::atomic<bool> g_asked{false};
// The classes are in two programs that free roam always has. The functions are in the frameworks, which come and go: looked at
// when they are there, and again before one is called (storyCodeHolds).
int proof(std::string* why) {
    g_asked = true;
    for (const StoryClass& c : kStoryClasses) if (const int is = holds(c.program, why); is <= 0) {
        if (!is && why) *why = "the story's scripts are not loaded: ask again in free roam";
        return is;
    }
    for (const StoryCode& c : kStoryCode) if (holds(c.program, why) < 0) return -1;
    return 1;
}
[[maybe_unused]] const bool g_registered = provePart(GamePart::story, &proof);
}  // namespace

bool storyCodeHolds(uint32_t program, std::string* why) {
    if (!g_asked) return true;  // a description made by hand: its numbers were read there
    const int is = holds(program, why);
    if (!is && why) *why = "the program with the mission's functions was not found among the scripts that run";
    return is > 0;
}
}  // namespace ks
