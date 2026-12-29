// Runs the addon's own code for choosing a build (addon/src/engine/builds.cpp, unchanged) on an exe that is mapped as a file
// is, not started: tools/data/port-try.mjs compiles it with a description the porting tool wrote. Prints one JSON line.
//   harness.exe <image> [address to spoil, hex | --leave: end as a game that quits, not as one that dies]
#include "engine/engine.h"
#include "runtime/runtime.h"

#include <cstdio>

static uint8_t* g_image = nullptr;

namespace ks {
uint64_t gameBaseAddr() { return reinterpret_cast<uint64_t>(g_image); }
uint32_t gameBuild() { return 0; }
const SimAdapterV1* simAdapter() { return nullptr; }
bool readMem(uint64_t p, void* out, size_t n) {
    __try { std::memcpy(out, reinterpret_cast<const void*>(p), n); return true; } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }
}
std::string hex(uint64_t v) { char t[32]; snprintf(t, sizeof t, "0x%llX", static_cast<unsigned long long>(v)); return t; }
Json envelope(const std::string&, const std::string&, const std::string&, Json value, Json, std::vector<std::string>, const std::string&) { return value; }
static OpFn g_parts = nullptr;
static void (*g_leave)() = nullptr;
OpModule::OpModule(const char*, bool (*)(std::string*), std::initializer_list<OpInfo> ops, OpHooks hooks) {
    for (const OpInfo& o : ops) if (!strcmp(o.name, "build.parts")) g_parts = o.fn;
    g_leave = hooks.shutdown;
}
}  // namespace ks

static std::string quoted(const std::string& s) { std::string o = "\""; for (char c : s) { if (c == '"' || c == '\\') o += '\\'; o += c; } return o + "\""; }

int main(int argc, char** argv) {
    using namespace ks;
    if (argc < 2) return 2;
    FILE* f = fopen(argv[1], "rb");
    if (!f) return 2;
    std::vector<uint8_t> file;
    _fseeki64(f, 0, SEEK_END); file.resize(size_t(_ftelli64(f))); _fseeki64(f, 0, SEEK_SET);
    if (fread(file.data(), 1, file.size(), f) != file.size()) return 2;
    fclose(f);
    const auto* nt = reinterpret_cast<const IMAGE_NT_HEADERS64*>(file.data() + *reinterpret_cast<const uint32_t*>(file.data() + 0x3C));
    g_image = static_cast<uint8_t*>(VirtualAlloc(nullptr, nt->OptionalHeader.SizeOfImage, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE));
    if (!g_image) return 2;
    std::memcpy(g_image, file.data(), nt->OptionalHeader.SizeOfHeaders);
    const IMAGE_SECTION_HEADER* s = IMAGE_FIRST_SECTION(nt);
    for (int i = 0; i < nt->FileHeader.NumberOfSections; ++i) if (s[i].SizeOfRawData) std::memcpy(g_image + s[i].VirtualAddress, file.data() + s[i].PointerToRawData, s[i].SizeOfRawData);
    const bool leave = argc > 2 && !strcmp(argv[2], "--leave");
    if (argc > 2 && !leave) g_image[strtoull(argv[2], nullptr, 16)] ^= 0xFF;
    std::string why, err;
    const bool known = checkBuild(&why);
    printf("{\"known\":%s,\"why\":%s,\"image\":%llu,\"codeEnd\":%llu,\"at\":{", known ? "true" : "false", quoted(why).c_str(), (unsigned long long)imageBytes(), (unsigned long long)codeEnd());
#define FEATURE(id, whole, what)
#define NEED(feature, id)
#define READS(feature, id)
#define MAY(feature, id)
#define HOOK(id, count, registers, from, to)
#define FIELD(id, from, what)
#define ADDRESS(id, kind, skip, what) printf("%s\"%s\":[%llu,%d]", first ? "" : ",", #id, (unsigned long long)uint64_t(adr::id), fits(adr::id) ? 1 : 0); first = false;
    bool first = true;
#include "engine/builds/needs.h"
#undef ADDRESS
#undef FIELD
#define ADDRESS(id, kind, skip, what)
#define FIELD(id, from, what) printf("%s\"%s\":%u", first ? "" : ",", #id, uint32_t(fld::id)); first = false;
    printf("},\"fields\":{"); first = true;
#include "engine/builds/needs.h"
#undef FEATURE
#undef FIELD
#define FIELD(id, from, what)
#define FEATURE(id, whole, what) { std::string w; const bool ok = buildHas(GamePart::id, &w); printf("%s\"%s\":[%d,%s]", first ? "" : ",", #id, ok ? 1 : 0, quoted(w).c_str()); first = false; }
    printf("},\"parts\":{"); first = true;
#include "engine/builds/needs.h"
    const Json report = g_parts(Json::object(), 0, 0, err);
    printf("},\"on\":%d,\"from\":\"%s\",\"report\":%s}\n", int(report.num("on", -1)), report.str("from").c_str(), report.dump().c_str());
    if (leave && g_leave) g_leave();
    return 0;
}
