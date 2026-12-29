// Simulator side of vehicle customisation (addon/src/engine/vehiclemods.cpp). A simulated car behaves the way Kerosene
// found the game's to behave (build/kerosene/research/paint/NOTES.md, research/vehicles/NOTES.md):
//   - every look is a mod item in a named slot; the slot read (0x5F92...) answers the item, or the slot hash itself for a
//     slot the car does not have ("can't tell");
//   - the fit native (0xF8D9..., four cells) has a kit check: it takes only items the car's slots list, and only a frame
//     later; the game's add (auteurSimGarage.add_part, the routine 0x03D1E560 in the game) takes any catalogue item;
//   - remove (0xBAF4...) takes an item off a frame later; paints answer a colour (0xCC96...), other items do not;
//   - a preset (0x6641...) switches the kit and swaps the parts a frame later; _GET_MOD_ITEMS_ON_VEHICLE (0xA94B...)
//     lists only the first four parts, as Kerosene saw in game;
//   - SET_VEHICLE_DIRT_LEVEL keeps the level but there is no getter.
// The item hashes of tints and the slots are the game's (except the car's numbered window tints 0xB100000N) (Kerosene data/vehicle_parts.txt), so names resolve; the paint
// hashes are made up for the simulator. The built-in adapter's three 0x5000000X slots stay as they were.

namespace w10 {
// The layout of ks::SimGarageV1 (addon/src/engine/garage.h); that header cannot be included here, inside sim.cpp's
// anonymous namespace.
struct GarageV1 {
    uint32_t version;
    int (*slot_list)(uint64_t, uint64_t, uint32_t*, int);
    int (*slot_parts)(uint64_t, uint64_t, uint32_t, uint32_t*, int);
    int (*fitted)(uint64_t, uint64_t, uint32_t*, int);
    uint32_t (*kit)(uint64_t, uint64_t);
    int (*catalog)(uint32_t*, uint32_t*, int);
    int (*add_part)(uint64_t, uint64_t, uint32_t);
};
struct Item { uint32_t hash, slot; int rgb; };  // rgb -1: not a paint
// The simulated catalogue: paints for the three layers, window tints, rims, spoilers, and a part no car lists.
const Item kItems[] = {
    // primary paints
    {0xC1000001u, 0xFDB508CBu, 0xC81414}, {0xC1000002u, 0xFDB508CBu, 0xF5379B}, {0xC1000003u, 0xFDB508CBu, 0x0C0C0E},
    {0xC1000004u, 0xFDB508CBu, 0xF0F0F0}, {0xC1000005u, 0xFDB508CBu, 0x144BE1}, {0xC1000006u, 0xFDB508CBu, 0xFFB6C1},
    {0xC1000007u, 0xFDB508CBu, 0xE00C0C}, {0xC1000008u, 0xFDB508CBu, 0x101C3C},
    // secondary paints
    {0xC2000001u, 0x96853611u, 0xC81414}, {0xC2000002u, 0x96853611u, 0xF5379B}, {0xC2000003u, 0x96853611u, 0x0C0C0E},
    {0xC2000004u, 0x96853611u, 0xF0F0F0}, {0xC2000005u, 0x96853611u, 0x101C3C},
    // third (pearlescent) paints
    {0xC3000001u, 0x5A3D8325u, 0xA5AAB2}, {0xC3000002u, 0x5A3D8325u, 0xFFD700},
    // the car's own window tint slot lists numbered tints with no colour data, as the Lowline's do in game
    {0xB1000001u, 0x75139CD6u, -1}, {0xB1000002u, 0x75139CD6u, -1},
    // headlight tints (the "X Tint" items: No Tint, Pink Tint, 90% Black Tint, Blue Tint)
    {0x23EC9125u, 0x1EAD7C99u, -1}, {0x8019A39Fu, 0x1EAD7C99u, -1}, {0x094B7189u, 0x1EAD7C99u, -1}, {0x7CBE8F76u, 0x1EAD7C99u, -1},
    // window_tints and Factory Window Tint: the coloured and darkness tints, listed for no car (the game's add fits them,
    // and the slot read answers 0 for those slots even then; the fitted-part list shows them): 5%, 10%, 70% Black, Pink,
    // 50% Blue, Yellow; factory Limo Tint, Pink, Light Smoke
    {0xA4BAA01Bu, 0x84FC20A8u, -1}, {0x028CD65Eu, 0x84FC20A8u, -1}, {0xF480A342u, 0x84FC20A8u, -1}, {0x46260D92u, 0x84FC20A8u, -1},
    {0xD0C28A74u, 0x84FC20A8u, -1}, {0x2E4595F3u, 0x84FC20A8u, -1},
    {0xCA30C7B9u, 0x8FA5BFC6u, -1}, {0x6180A605u, 0x8FA5BFC6u, -1}, {0x65F5E3D7u, 0x8FA5BFC6u, -1},
    // rims, spoilers
    {0xD1000001u, 0x975AC445u, -1}, {0xD1000002u, 0x975AC445u, -1},
    {0xE1000001u, 0x8CB81681u, -1}, {0xE1000002u, 0x8CB81681u, -1}, {0xE1000003u, 0x8CB81681u, -1},
    // a spoiler of another model: in the catalogue, listed for no car (only the game's add fits it)
    {0xE1000009u, 0x8CB81681u, -1},
};
const Item* item(uint32_t h) {
    for (const Item& i : kItems) if (i.hash == h) return &i;
    return nullptr;
}
// The car's Window Tint 1/2/3 slots. A window_tints or Factory Window Tint item put on with the game's add lands as
// three numbered tints, one in each (seen in game: Pink became 0x2EEAB26B, 0x903B6652, 0x3F743D96 there); here the
// numbered tint of shop tint i in slot k is 0xB20000ik.
const uint32_t kTintSlots[3] = {0xA008B82Cu, 0x8ECA95B0u, 0xA6C3459Du};
bool readsZero(uint32_t slot);
int shopTintIndex(uint32_t h) {
    int n = 0;
    for (const Item& i : kItems) {
        if (!readsZero(i.slot)) continue;
        if (i.hash == h) return n;
        ++n;
    }
    return -1;
}
uint32_t numberedTint(int shopIndex, int k) { return 0xB2000000u | (uint32_t(shopIndex) << 4) | uint32_t(k + 1); }
// The built-in adapter puts 0x7000000N in slot 0x5000000N; any other unknown item is not a mod item.
uint32_t slotOf(uint32_t h) {
    if (const Item* i = item(h)) return i->slot;
    if ((h & 0xFF000000u) == 0xB2000000u && (h & 0x0Fu) >= 1 && (h & 0x0Fu) <= 3) return kTintSlots[(h & 0x0Fu) - 1];
    if ((h & 0xF0000000u) == 0x70000000u) return 0x50000000u | (h & 0x0Fu);
    return 0;
}
// The car's slots and what each lists (its kit). The built-in 0x5000000N slots list their 0x7000000N parts.
const uint32_t kSlots[] = {0xFDB508CBu, 0x96853611u, 0x5A3D8325u, 0x75139CD6u, 0xA008B82Cu, 0x8ECA95B0u, 0xA6C3459Du,
                           0x1EAD7C99u, 0x975AC445u, 0x8CB81681u};
// Slots the game keeps reading as 0 whatever the game's add put there (window_tints, Factory Window Tint).
bool readsZero(uint32_t slot) { return slot == 0x84FC20A8u || slot == 0x8FA5BFC6u; }
bool listed(uint32_t h) {
    const Item* i = item(h);
    if (i) {
        if (h == 0xE1000009u) return false;
        for (uint32_t s : kSlots) if (s == i->slot) return true;
        return false;
    }
    if ((h & 0xFF000000u) == 0xB2000000u) return slotOf(h) != 0;
    return (h & 0xF0000000u) == 0x70000000u;
}
constexpr uint32_t kKitPlain = 0xA547B790u, kKitPolice = 0x5542604Eu;

void init(Ent& e) {
    if (e.ext.count("w10")) return;
    e.ext["w10"] = 1;
    e.ext["kit"] = double(kKitPlain);
    e.vehSlots[0xFDB508CBu] = 0xC1000004u;  // white
    e.vehSlots[0x96853611u] = 0xC2000003u;  // black
    e.vehSlots[0x75139CD6u] = 0xB1000001u;  // its first numbered window tint
    e.vehSlots[0x1EAD7C99u] = 0x23EC9125u;  // no headlight tint
    e.vehSlots[0x975AC445u] = 0xD1000001u;
}
Ent* car(uint64_t a, uint64_t b) {
    Ent* e = findPair(a, b);
    if (!e || e->kind != 2) return nullptr;
    init(*e);
    return e;
}

// Changes that land on the next frame, as the game's do.
struct Pending { uint64_t id; uint32_t item; int kind; };  // kind 0 fit, 1 remove, 2 preset
std::vector<Pending>& pending() { static std::vector<Pending> p; return p; }

void put(Ent& e, uint32_t h) {
    const uint32_t s = slotOf(h);
    if (s) e.vehSlots[s] = h;
}
void takeOff(Ent& e, uint32_t h) {
    for (auto it = e.vehSlots.begin(); it != e.vehSlots.end(); ++it)
        if (it->second == h) { e.vehSlots.erase(it); return; }
}
void applyPreset(Ent& e, uint32_t preset) {
    e.vehPreset = preset;
    if (preset == 0x90000003u) {  // the police preset: kit, black paint, a police spoiler
        e.ext["kit"] = double(kKitPolice);
        e.vehSlots[0xFDB508CBu] = 0xC1000003u;
        e.vehSlots[0x8CB81681u] = 0xE1000003u;
    } else {
        e.ext["kit"] = double(kKitPlain);
        e.vehSlots[0x50000001u] = preset ^ 0x1010u;
    }
}

// A managed array as the game hands it back: count at +0x10, 4-byte hashes from +0x28. One per native, reused.
struct Managed { uint64_t head[5]; uint32_t data[256]; };
void answerArray(const uint64_t* a, Managed& m, const std::vector<uint32_t>& v) {
    std::memset(&m, 0, sizeof m);
    const size_t n = (std::min)(v.size(), size_t(256));
    m.head[2] = n;
    for (size_t i = 0; i < n; ++i) m.data[i] = v[i];
    if (a[2]) *reinterpret_cast<uint64_t*>(a[2]) = reinterpret_cast<uint64_t>(&m);
}

int slotList(uint64_t a, uint64_t b, uint32_t* out, int maxOut) {
    Ent* e = car(a, b);
    if (!e) return -1;
    int n = 0;
    for (uint32_t s : kSlots) if (n < maxOut) out[n++] = s;
    for (uint32_t s = 0x50000001u; s <= 0x50000003u; ++s) if (n < maxOut) out[n++] = s;
    return n;
}
int slotParts(uint64_t a, uint64_t b, uint32_t slot, uint32_t* out, int maxOut) {
    ::truth::cannot("parts");  // a handful of paints and parts stand in for the thousands of the game
    if (!car(a, b)) return -1;
    int n = 0;
    for (const Item& i : kItems) if (i.slot == slot && listed(i.hash) && n < maxOut) out[n++] = i.hash;
    for (int k = 0; k < 3; ++k)
        if (slot == kTintSlots[k])
            for (int t = 0; t < 9 && n < maxOut; ++t) out[n++] = numberedTint(t, k);
    if ((slot & 0xFFFFFFF0u) == 0x50000000u && n < maxOut) out[n++] = 0x70000000u | (slot & 0x0Fu);
    return n;
}
int fitted(uint64_t a, uint64_t b, uint32_t* out, int maxOut) {
    Ent* e = car(a, b);
    if (!e) return -1;
    int n = 0;
    for (const auto& kv : e->vehSlots) if (kv.second && n < maxOut) out[n++] = kv.second;
    return n;
}
uint32_t kit(uint64_t a, uint64_t b) {
    Ent* e = car(a, b);
    return e ? uint32_t(e->ext["kit"]) : 0;
}
int catalog(uint32_t* hashes, uint32_t* slots, int maxOut) {
    int n = 0;
    for (const Item& i : kItems) if (n < maxOut) { hashes[n] = i.hash; slots[n] = i.slot; ++n; }
    return n;
}
int addPart(uint64_t a, uint64_t b, uint32_t h) {
    ::truth::cannot("parts");
    Ent* e = car(a, b);
    if (!e || !slotOf(h)) return 0;
    if (const int t = shopTintIndex(h); t >= 0) {
        for (int k = 0; k < 3; ++k) pending().push_back({e->id, numberedTint(t, k), 0});
        return 1;
    }
    pending().push_back({e->id, h, 0});
    return 1;
}
}  // namespace w10

extern "C" __declspec(dllexport) const void* auteurSimGarage() {
    static const w10::GarageV1 g = {1, w10::slotList, w10::slotParts, w10::fitted, w10::kit, w10::catalog, w10::addPart};
    return &g;
}

SIM_FRAME(w10garage) {
    auto& p = w10::pending();
    if (p.empty()) return;
    std::vector<w10::Pending> now;
    now.swap(p);
    for (const auto& x : now) {
        auto it = g_world.find(x.id);
        if (it == g_world.end()) continue;
        if (x.kind == 0) w10::put(it->second, x.item);
        else if (x.kind == 1) w10::takeOff(it->second, x.item);
        else w10::applyPreset(it->second, x.item);
    }
}

// The slot read: the item, 0 for an empty slot of the car, the slot itself for one it does not have.
SIM_NATIVE(_0x5F92584040AFFA8B) {
    if (!e || e->kind != 2) return;
    w10::init(*e);
    const uint32_t slot = uint32_t(a[2]);
    if (w10::readsZero(slot)) { r[0] = 0; return; }
    const auto it = e->vehSlots.find(slot);
    bool has = it != e->vehSlots.end();
    for (uint32_t s : w10::kSlots) has = has || s == slot;
    has = has || (slot & 0xFFFFFFF0u) == 0x50000000u;
    r[0] = !has ? slot : it == e->vehSlots.end() ? 0 : it->second;
}
// The fit native: the kit check, then the part lands next frame.
SIM_NATIVE(_0xF8D9720AB9633C40) {
    ::truth::cannot("parts");
    if (!e || e->kind != 2) return;
    w10::init(*e);
    const uint32_t h = uint32_t(a[2]);
    if (w10::listed(h) && w10::slotOf(h)) w10::pending().push_back({e->id, h, 0});
}
SIM_NATIVE(_0xBAF45734DD937C4E) {
    if (!e || e->kind != 2) return;
    w10::init(*e);
    w10::pending().push_back({e->id, uint32_t(a[2]), 1});
}
SIM_NATIVE(_0xAC7E989CA0303B7A) { r[0] = w10::slotOf(uint32_t(a[0])); }
SIM_NATIVE(_0xCC9674C536710C5C) {
    const w10::Item* i = w10::item(uint32_t(a[0]));
    if (!i || i->rgb < 0) return;
    if (a[1]) *reinterpret_cast<int32_t*>(a[1]) = (i->rgb >> 16) & 0xFF;
    if (a[2]) *reinterpret_cast<int32_t*>(a[2]) = (i->rgb >> 8) & 0xFF;
    if (a[3]) *reinterpret_cast<int32_t*>(a[3]) = i->rgb & 0xFF;
    r[0] = 1;
}
SIM_NATIVE(_0xC16C62D9131B10A7) {
    static w10::Managed m;
    if (!e || e->kind != 2) return;
    w10::init(*e);
    w10::answerArray(a, m, {0x90000001u, 0x90000002u, 0x90000003u});
}
SIM_NATIVE(_0x6641A3E95C5A9BCF) {
    if (!e || e->kind != 2) return;
    w10::init(*e);
    w10::pending().push_back({e->id, uint32_t(a[2]), 2});
}
SIM_NATIVE(_0xA94B764BC661FD57) {
    static w10::Managed m;
    if (!e || e->kind != 2) return;
    w10::init(*e);
    std::vector<uint32_t> v;
    for (const auto& kv : e->vehSlots) if (kv.second && v.size() < 4) v.push_back(kv.second);
    w10::answerArray(a, m, v);
}
SIM_NATIVE(SET_VEHICLE_DIRT_LEVEL) { if (e && e->kind == 2) e->ext["dirt"] = asFloat(a[2]); }
