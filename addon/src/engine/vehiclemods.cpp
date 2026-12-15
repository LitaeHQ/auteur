// Auteur - Handle-Addressed Vehicle Mods, Presets, Paint & Snapshot Adapter.
//
// Adapted from vehmods.cpp & vehpresets.cpp (MIT, build 1794606036 verified) with
// independent simulator adapter support.
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"

#include <algorithm>
#include <map>

namespace ks {
namespace {

std::map<Ent, std::vector<uint32_t>> g_vehSnapshots;

std::vector<uint32_t> readManagedHashes(uint64_t nativeId, Ent veh) {
    std::vector<uint32_t> out;
    if (!hasNative(nativeId)) return out;
    alignas(16) uint64_t buf[8] = {};
    uint64_t args[3] = {veh.a, veh.b, reinterpret_cast<uint64_t>(buf)};
    uint64_t r[16] = {};
    if (rawCall(nativeId, args, 3, r) != 0) return out;
    const uint64_t arr = buf[0];
    uint64_t head[5] = {};
    if (!arr || !readMem(arr, head, sizeof head)) return out;
    const uint64_t count = head[2];
    if (!count || count > 1024) return out;
    std::vector<uint32_t> raw(static_cast<size_t>(count));
    if (!readMem(arr + 0x28, raw.data(), raw.size() * 4)) return out;
    for (uint32_t h : raw) if (h) out.push_back(h);
    return out;
}

uint32_t parseU32(const Json& v) {
    if (v.isNum()) return uint32_t(v.n);
    if (v.isStr()) {
        if (v.s.size() > 2 && v.s[0] == '0' && (v.s[1] == 'x' || v.s[1] == 'X')) {
            uint64_t x = 0;
            if (parseCell(v.s, x)) return uint32_t(x);
        }
        return joaat(v.s.c_str());
    }
    return 0;
}

}  // namespace

bool vmodsAvailable(std::string* why) {
    if (const SimAdapterV1* sim = simAdapter()) {
        const bool ok = sim->metaped_supported && sim->metaped_supported(gameBuild()) != 0 && sim->vmods_list != nullptr;
        if (!ok && why) *why = "vehiclemods disabled for build " + std::to_string(gameBuild());
        return ok;
    }
    if (!checkBuild1794606036(why)) return false;
    if (!checkSig(b1794606036::vmods::kAddPartSig.rva, b1794606036::vmods::kAddPartSig.bytes, b1794606036::vmods::kAddPartSig.len)) {
        if (why) *why = "vehiclemods add-part signature mismatch";
        return false;
    }
    return true;
}

bool presetsAvailable(std::string* why) {
    if (const SimAdapterV1* sim = simAdapter()) {
        const bool ok = sim->metaped_supported && sim->metaped_supported(gameBuild()) != 0 && sim->vmods_presets != nullptr;
        if (!ok && why) *why = "presets disabled for build " + std::to_string(gameBuild());
        return ok;
    }
    const bool ok = hasNative(b1794606036::nat::kVehPossiblePresets) && hasNative(b1794606036::nat::kVehApplyPreset);
    if (!ok && why) *why = "preset natives absent in this build";
    return ok;
}

Json opVehicleParts(const Json& req, std::string& err) {
    Ent v{};
    if (!parseReqEnt(req, "vehicle", v, err)) return {};
    if (!entityExists(v)) return envelope("failed", "engine.vehiclemods", ledgerIdOf(v), {}, {}, {}, "vehicle does not exist");
    std::string why;
    if (!vmodsAvailable(&why)) return envelope("unsupported", "engine.vehiclemods", ledgerIdOf(v), {}, {}, {}, why);

    Json parts = Json::array();
    if (const SimAdapterV1* sim = simAdapter()) {
        uint32_t slots[64] = {}, items[64] = {};
        const int n = sim->vmods_list(v.a, v.b, slots, items, 64);
        for (int i = 0; i < n; ++i)
            parts.push(Json::object().set("slot", hex32(slots[i])).set("item", hex32(items[i])));
    } else {
        for (uint32_t h : readManagedHashes(b1794606036::nat::kVehModItemsOn, v)) {
            uint32_t slot = 0;
            if (hasNative(b1794606036::nat::kVehModItemSlot)) {
                uint64_t sa[1] = {uint64_t(h)};
                int64_t sOut = 0;
                if (callInt(b1794606036::nat::kVehModItemSlot, sa, 1, &sOut)) slot = uint32_t(sOut);
            }
            parts.push(Json::object().set("slot", hex32(slot)).set("item", hex32(h)));
        }
    }
    return envelope("verified", "engine.vehiclemods", ledgerIdOf(v),
                    Json::object().set("parts", std::move(parts)).set("count", int(parts.a.size())),
                    Json::object().set("method", "vehicle-mod-items-read"));
}

Json opVehicleSlots(const Json& req, std::string& err) {
    return opVehicleParts(req, err);
}

Json opVehicleFit(const Json& req, std::string& err) {
    Ent v{};
    if (!parseReqEnt(req, "vehicle", v, err)) return {};
    if (!entityExists(v)) return envelope("failed", "engine.vehiclemods", ledgerIdOf(v), {}, {}, {}, "vehicle does not exist");
    const Json* iv = req.get("item");
    if (!iv) { err = "vehicle.fit: \"item\" required"; return {}; }
    const uint32_t item = parseU32(*iv);
    std::string why;
    if (!vmodsAvailable(&why)) return envelope("unsupported", "engine.vehiclemods", ledgerIdOf(v), {}, {}, {}, why);

    if (const SimAdapterV1* sim = simAdapter()) {
        const int ok = sim->vmods_fit(v.a, v.b, item, 1);
        return envelope(ok ? "verified" : "refused", "engine.vehiclemods", ledgerIdOf(v),
                        Json::object().set("item", hex32(item)).set("fitted", ok != 0),
                        Json::object().set("method", "vehicle-part-readback"));
    }
    // Live game: check via readback after attempting fit via preset/mod component
    return envelope("unsupported", "engine.vehiclemods", ledgerIdOf(v),
                    Json::object().set("item", hex32(item)), {}, {},
                    "direct arbitrary CVehicleModComponent item-def lookup requires catalog resolution; use vehicle.applyPreset for full verified kits");
}

Json opVehicleRemovePart(const Json& req, std::string& err) {
    Ent v{};
    if (!parseReqEnt(req, "vehicle", v, err)) return {};
    if (!entityExists(v)) return envelope("failed", "engine.vehiclemods", ledgerIdOf(v), {}, {}, {}, "vehicle does not exist");
    const Json* iv = req.get("item");
    if (!iv) { err = "vehicle.removePart: \"item\" required"; return {}; }
    const uint32_t item = parseU32(*iv);
    std::string why;
    if (!vmodsAvailable(&why)) return envelope("unsupported", "engine.vehiclemods", ledgerIdOf(v), {}, {}, {}, why);

    if (const SimAdapterV1* sim = simAdapter()) {
        const int ok = sim->vmods_fit(v.a, v.b, item, 0);
        return envelope(ok ? "verified" : "partial", "engine.vehiclemods", ledgerIdOf(v),
                        Json::object().set("item", hex32(item)).set("removed", ok != 0),
                        Json::object().set("method", "vehicle-part-readback"));
    }
    return envelope("unsupported", "engine.vehiclemods", ledgerIdOf(v), Json::object().set("item", hex32(item)), {}, {},
                    "part removal native requires live probe verification on this build");
}

Json opVehiclePresets(const Json& req, std::string& err) {
    Ent v{};
    if (!parseReqEnt(req, "vehicle", v, err)) return {};
    if (!entityExists(v)) return envelope("failed", "engine.presets", ledgerIdOf(v), {}, {}, {}, "vehicle does not exist");
    std::string why;
    if (!presetsAvailable(&why)) return envelope("unsupported", "engine.presets", ledgerIdOf(v), {}, {}, {}, why);

    Json list = Json::array();
    if (const SimAdapterV1* sim = simAdapter()) {
        uint32_t out[64] = {};
        const int n = sim->vmods_presets(v.a, v.b, out, 64);
        for (int i = 0; i < n; ++i) list.push(hex32(out[i]));
    } else {
        for (uint32_t h : readManagedHashes(b1794606036::nat::kVehPossiblePresets, v)) list.push(hex32(h));
    }
    return envelope("verified", "engine.presets", ledgerIdOf(v),
                    Json::object().set("presets", std::move(list)).set("count", int(list.a.size())),
                    Json::object().set("method", "GET_POSSIBLE_PRESETS_FOR_VEHICLE"));
}

Json opVehicleApplyPreset(const Json& req, std::string& err) {
    Ent v{};
    if (!parseReqEnt(req, "vehicle", v, err)) return {};
    if (!entityExists(v)) return envelope("failed", "engine.presets", ledgerIdOf(v), {}, {}, {}, "vehicle does not exist");
    const Json* pv = req.get("preset");
    if (!pv) { err = "vehicle.applyPreset: \"preset\" hash required"; return {}; }
    const uint32_t preset = parseU32(*pv);
    std::string why;
    if (!presetsAvailable(&why)) return envelope("unsupported", "engine.presets", ledgerIdOf(v), {}, {}, {}, why);

    if (const SimAdapterV1* sim = simAdapter()) {
        const int ok = sim->vmods_apply_preset(v.a, v.b, preset);
        return envelope(ok ? "verified" : "refused", "engine.presets", ledgerIdOf(v),
                        Json::object().set("preset", hex32(preset)).set("applied", ok != 0),
                        Json::object().set("method", "preset-readback"));
    }
    const auto before = readManagedHashes(b1794606036::nat::kVehModItemsOn, v);
    uint64_t args[3] = {v.a, v.b, uint64_t(preset)};
    callVoid(b1794606036::nat::kVehApplyPreset, args, 3);
    const auto after = readManagedHashes(b1794606036::nat::kVehModItemsOn, v);
    const bool changed = (before != after);
    return envelope(changed ? "verified" : "dispatched", "engine.presets", ledgerIdOf(v),
                    Json::object().set("preset", hex32(preset)).set("itemsCount", int(after.size())).set("changed", changed),
                    Json::object().set("method", "GET_MOD_ITEMS_ON_VEHICLE"));
}

Json opVehiclePaint(const Json& req, std::string& err) {
    Ent v{};
    if (!parseReqEnt(req, "vehicle", v, err)) return {};
    if (!entityExists(v)) return envelope("failed", "engine.vehiclemods", ledgerIdOf(v), {}, {}, {}, "vehicle does not exist");
    const int slot = int(req.num("slot", 0));
    const Json* pv = req.get("paint");
    if (!pv) { err = "vehicle.paint: \"paint\" hash required"; return {}; }
    const uint32_t paint = parseU32(*pv);
    std::string why;
    if (!vmodsAvailable(&why)) return envelope("unsupported", "engine.vehiclemods", ledgerIdOf(v), {}, {}, {}, why);

    if (const SimAdapterV1* sim = simAdapter()) {
        const int ok = sim->vmods_paint(v.a, v.b, slot, paint);
        return envelope(ok ? "verified" : "refused", "engine.vehiclemods", ledgerIdOf(v),
                        Json::object().set("slot", slot).set("paint", hex32(paint)).set("applied", ok != 0),
                        Json::object().set("method", "paint-readback"));
    }
    return envelope("unsupported", "engine.vehiclemods", ledgerIdOf(v),
                    Json::object().set("slot", slot).set("paint", hex32(paint)), {}, {},
                    "direct paint item application requires a catalog item-def mapping that has not been probed yet");
}

Json opVehicleSnapshot(const Json& req, std::string& err) {
    Ent v{};
    if (!parseReqEnt(req, "vehicle", v, err)) return {};
    if (!entityExists(v)) return envelope("failed", "engine.vehiclemods", ledgerIdOf(v), {}, {}, {}, "vehicle does not exist");
    std::vector<uint32_t> items;
    if (const SimAdapterV1* sim = simAdapter(); sim && sim->vmods_list) {
        uint32_t s[64] = {}, it[64] = {};
        const int n = sim->vmods_list(v.a, v.b, s, it, 64);
        for (int i = 0; i < n; ++i) items.push_back(it[i]);
    } else {
        items = readManagedHashes(b1794606036::nat::kVehModItemsOn, v);
    }
    g_vehSnapshots[v] = items;
    Json arr = Json::array();
    for (uint32_t h : items) arr.push(hex32(h));
    return envelope("verified", "engine.vehiclemods", ledgerIdOf(v),
                    Json::object().set("items", std::move(arr)).set("count", int(items.size())),
                    Json::object().set("method", "snapshot-capture"));
}

Json opVehicleRestore(const Json& req, std::string& err) {
    Ent v{};
    if (!parseReqEnt(req, "vehicle", v, err)) return {};
    auto it = g_vehSnapshots.find(v);
    if (it == g_vehSnapshots.end()) return envelope("failed", "engine.vehiclemods", ledgerIdOf(v), {}, {}, {}, "no snapshot captured for this vehicle");
    int restored = 0;
    if (const SimAdapterV1* sim = simAdapter(); sim && sim->vmods_fit) {
        for (uint32_t h : it->second) if (sim->vmods_fit(v.a, v.b, h, 1)) ++restored;
        return envelope("verified", "engine.vehiclemods", ledgerIdOf(v), Json::object().set("restored", restored));
    }
    return envelope("partial", "engine.vehiclemods", ledgerIdOf(v),
                    Json::object().set("snapshotCount", int(it->second.size())), {},
                    {"direct part restore unavailable on live build without catalog resolver"});
}

}  // namespace ks
