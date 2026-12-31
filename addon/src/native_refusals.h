// Included inside auteur.cpp's private namespace. The marker and every raw call use this same set.
constexpr uint64_t kNatClosestPed = 0x58807E9B3CC54789ull;      // GET_CLOSEST_PED
constexpr uint64_t kNatClosestVehicle = 0xC9BAE7E4AD0BA2FCull;  // GET_CLOSEST_VEHICLE
constexpr unsigned kRefused = 0xE000A017;
constexpr unsigned kSavesWait = 0xE000A018;  // a save asked for while something of a script is on the phone (engine/save_routes.h)
// Flat sorted vector: fits in a single cache line for normal refusal counts (no RB-tree pointer chasing per call).
std::vector<uint64_t> g_refused{kNatClosestPed, kNatClosestVehicle};
std::wstring g_refusalFile;
bool g_refusalDirty = false;

inline bool isRefused(uint64_t id) {
    const size_t n = g_refused.size();
    if (n <= 16) {
        for (size_t i = 0; i < n; ++i)
            if (g_refused[i] == id) return true;
        return false;
    }
    return std::binary_search(g_refused.begin(), g_refused.end(), id);
}

bool insertRefusal(std::vector<uint64_t>& list, uint64_t id) {
    auto it = std::lower_bound(list.begin(), list.end(), id);
    if (it != list.end() && *it == id) return false;
    list.insert(it, id);
    return true;
}

void eraseRefusal(std::vector<uint64_t>& list, uint64_t id) {
    auto it = std::lower_bound(list.begin(), list.end(), id);
    if (it != list.end() && *it == id) list.erase(it);
}

void saveRefusals() {
    g_refusalDirty = true;
    if (g_refusalFile.empty()) return;
    const auto temp = g_refusalFile + L".tmp";
    FILE* f = nullptr;
    if (_wfopen_s(&f, temp.c_str(), L"wb")) return;
    for (auto id : g_refused) fprintf(f, "%s\n", hex(id).c_str());
    bool ok = !ferror(f);
    if (!fclose(f) && ok && MoveFileExW(temp.c_str(), g_refusalFile.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH))
        g_refusalDirty = false;
    else logLine("[Auteur] could not persist native refusals");
}

void loadRefusals(const std::wstring& folder) {
    g_refusalFile = folder + L"Auteur.refused";
    FILE* f = nullptr;
    if (_wfopen_s(&f, g_refusalFile.c_str(), L"rb")) {
        if (errno != ENOENT) g_refusalDirty = true;
        return;
    }
    char line[64];
    while (fgets(line, sizeof line, f)) {
        line[strcspn(line, "\r\n")] = 0;
        uint64_t id;
        if (parseCell(line, id) && id) insertRefusal(g_refused, id);
    }
    fclose(f);
}

Json nativeRefusals(const Json& req, std::string& err) {
    auto next = g_refused;
    for (const char* key : {"add", "remove"}) {
        const Json* ids = req.get(key);
        if (!ids) continue;
        if (!ids->isArr()) { err = "native.refusals expects arrays of native ids"; return {}; }
        for (const auto& cell : ids->a) {
            uint64_t id;
            if (!cell.isStr() || !parseCell(cell.s, id) || !id) { err = "invalid native id in refusal list"; return {}; }
            if (*key == 'a') insertRefusal(next, id);
            else if (id == kNatClosestPed || id == kNatClosestVehicle) {
                err = "built-in refusal: use unsafe:true on an individual call"; return {};
            } else eraseRefusal(next, id);
        }
    }
    if (next != g_refused) { g_refused.swap(next); saveRefusals(); }
    Json ids = Json::array();
    for (auto id : g_refused) ids.push(hex(id));
    return Json::object().set("ids", std::move(ids)).set("persisted", !g_refusalDirty && !g_refusalFile.empty());
}
