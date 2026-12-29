// Auteur - Handle-Addressed MetaPed Engine Adapter.
//
// Operates directly on ANY Ped entity handle via build-1794606036 verified MetaPed routines (adapted from
// metaped.cpp, MIT, see THIRD_PARTY_NOTICES.md) or the simulator adapter. Implements shared-settling batched stripping so
// 20 NPCs can be stripped and verified in a single multi-frame operation without touching the player.
#include "runtime/runtime.h"
#include "engine/builds/b1794606036.h"

#include <algorithm>
#include <cstring>
#include <map>
#include <memory>
#include <set>

namespace ks {
namespace {

struct NamedCat { uint32_t hash; const char* name; };
const NamedCat kCoveringCats[] = {
    {0x768BC00Au, "undies"}, {0x3E3E663Eu, "altundies"}, {0xC78A7E1Bu, "proxyundies"},
    {0xA997270Cu, "bras"}, {0x05028601u, "altbras"}, {0xF8B760F6u, "proxybras"},
    {0xB26E035Du, "lingerie"}, {0x156C4292u, "altlingerie"}, {0x8BE5B104u, "proxylingerie"},
    {0x1FA32872u, "swimsuit"}, {0x12E116B2u, "altswimsuit"}, {0xDBF778A1u, "proxyswimsuit"},
    {0x1B3E549Cu, "shirts"}, {0xD0C4E8D3u, "altshirts"}, {0xC4F25EB5u, "proxyshirts"},
    {0xB7174333u, "tshirts"}, {0x2530336Du, "alttshirts"}, {0x1D36A415u, "proxytshirts"},
    {0x3F50F104u, "tanktops"}, {0xCDC8E407u, "alttanktops"}, {0xC18815D6u, "proxytanktops"},
    {0x690FFEE0u, "sweatshirts"}, {0x2CAA4535u, "altsweatshirts"}, {0x332E92D8u, "proxysweatshirts"},
    {0x70D4BE6Au, "hoodies"}, {0x0818A780u, "althoodies"}, {0x7C3C43E7u, "proxyhoodies"},
    {0xB82D0DBAu, "jackets"}, {0xAD664D61u, "altjackets"}, {0x53D302D9u, "proxyjackets"},
    {0xE06D30CEu, "coats"}, {0xECE2D351u, "altcoats"}, {0x9DEBFCC2u, "proxycoats"},
    {0x485EE834u, "vests"}, {0x52B16A2Eu, "altvests"}, {0x995B4F19u, "proxyvests"},
    {0xAC641C9Au, "gilets"}, {0x69BE105Fu, "altgilets"}, {0x58FED40Cu, "proxygilets"},
    {0xE067789Fu, "dress"}, {0xF6DA9DB6u, "altdress"}, {0x98647411u, "proxydress"},
    {0x596DBAB8u, "costume"}, {0xF6D4976Du, "cycling"},
    {0x1D4C528Au, "pants"}, {0xC9A23663u, "altpants"}, {0xAED56539u, "proxypants"},
    {0x917311A8u, "shorts"}, {0x49C12CE0u, "altshorts"}, {0xF5D208E9u, "proxyshorts"},
    {0xA0E3AB7Fu, "skirts"}, {0xDAB87ACEu, "altskirts"}, {0xFC364CF7u, "proxyskirts"},
    {0xD7C6BADDu, "shoes"}, {0xC694E875u, "altshoes"}, {0xF861E7CAu, "proxyshoes"},
    {0x777EC6EFu, "boots"}, {0x2393DFC8u, "altboots"}, {0xABDEF141u, "proxyboots"},
    {0x7B420F92u, "socks"}, {0x0F8C1911u, "altsocks"}, {0x6034E61Eu, "proxysocks"},
    {0xEABE0032u, "gloves"}, {0xBF41715Du, "altgloves"}, {0x8947A41Cu, "proxygloves"},
    {0xF8BB65BEu, "armortorso"}, {0xD61925EEu, "altarmortorso"}, {0x67C09EC8u, "proxyarmortorso"},
    {0x23858DCEu, "armorarm"}, {0xDF42DDF8u, "altarmorarm"}, {0x12805080u, "proxyarmorarm"},
    {0x8E88BCDEu, "armorleg"}, {0xF31023B4u, "altarmorleg"}, {0xD8814344u, "proxyarmorleg"},
};
const NamedCat kAccessoryCats[] = {
    {0x9925C067u, "hats"}, {0x1D79B81Cu, "althats"}, {0xF9C3EB12u, "proxyhats"},
    {0x119F1244u, "helmets"}, {0xFC12C26Eu, "althelmets"}, {0x6AA98185u, "proxyhelmets"},
    {0x7505EF42u, "masks"}, {0xAD29236Eu, "altmasks"}, {0xD06BD5B2u, "proxymasks"},
    {0xD49A5421u, "shades"}, {0xBE054C73u, "altshades"}, {0x1C1DD8CEu, "proxyshades"},
    {0x7A4CDFC3u, "goggles"}, {0xBD36AE49u, "altgoggles"}, {0x3599A872u, "proxygoggles"},
    {0xBCC9A791u, "headphones"}, {0xC721C2ABu, "altheadphones"}, {0x29972BF5u, "proxyheadphones"},
    {0xCDD4AEB5u, "haircaps"}, {0x1B59D99Eu, "althaircaps"}, {0x589AD0AEu, "proxyhaircaps"},
    {0x83258230u, "hairaccessories"}, {0x515C25F5u, "althairaccessories"}, {0xD252B18Fu, "proxyhairaccessories"},
    {0xB8F8D0AEu, "bandanas"}, {0x2406AF37u, "altbandanas"}, {0x5519B61Au, "proxybandanas"},
    {0x5FC29285u, "neckwear"}, {0xFE75E818u, "altneckwear"}, {0xE55253E8u, "proxyneckwear"},
    {0x284F1925u, "necklaces"}, {0xC9789984u, "altnecklaces"}, {0x357638EAu, "proxynecklaces"},
    {0x7939AA29u, "rings"}, {0x804BC50Du, "altrings"}, {0x7B434C9Au, "proxyrings"},
    {0xE42FA6F7u, "bracelets"}, {0x7FE84E9Eu, "watches"}, {0xFA35111Fu, "altwatches"}, {0x5B72184Au, "proxywatches"},
    {0x1B2AE76Cu, "piercings"}, {0x0F334493u, "altpiercings"}, {0x4835F342u, "proxypiercings"},
    {0x3F7F3587u, "badges"}, {0x35BC0933u, "altbadges"}, {0x3ABFC3EEu, "proxybadges"},
    {0xF833735Au, "pins"}, {0xF463F569u, "altpins"}, {0x3620668Eu, "proxypins"},
    {0x5374A87Eu, "patches"}, {0x98C1C4CEu, "altpatches"}, {0xAE0CADF3u, "proxypatches"},
    {0x2BBA24D3u, "beltbuckles"}, {0x71C2EC23u, "altbeltbuckles"}, {0x041E206Du, "proxybeltbuckles"},
    {0x877A2CF7u, "suspenders"}, {0x81332D8Cu, "altsuspenders"}, {0x507C807Du, "proxysuspenders"},
    {0x76F0E272u, "aprons"}, {0x35C97FE3u, "altaprons"}, {0x1D59E7C9u, "proxyaprons"},
    {0x9BD332FBu, "holstersshoulder"}, {0xE193801Eu, "holstersleg"}, {0xECA1A362u, "holstersarm"},
    {0xA0D27180u, "backpacks"}, {0x8D150D40u, "handbags"}, {0xB57E3AA1u, "dufflebags"},
    {0xBC87A0F7u, "slings"}, {0x36F78B53u, "bagstraps"}, {0x1ED4D745u, "parachutes"},
    {0xA478703Eu, "lights"}, {0xEF9F3DC2u, "wings"}, {0xBF718B3Au, "wraps"},
};
constexpr uint32_t kBaseTops = 0x34596CE1u, kBaseBottoms = 0x4E347DC1u;
constexpr uint32_t kBodyUppers = 0x3817131Du, kBodyLowers = 0x44925BFDu;
const NamedCat kBodyCats[] = {
    {kBaseTops, "basetops"}, {kBaseBottoms, "basebottoms"},
    {kBodyUppers, "bodyuppers"}, {kBodyLowers, "bodylowers"},
    {0xAC82AD6Bu, "fullbody"}, {0x378AD10Cu, "heads"}, {0xEA24B45Eu, "eyes"},
    {0x96EDAE5Cu, "teeth"}, {0xDE72533Bu, "eyelashes"}, {0xF87BA513u, "eyecaps"},
    {0xB7F3ECA1u, "fingernails"}, {0x38B84C7Du, "hairstrands"}, {0x2B7F9BC8u, "skintone"},
    {0x7C50AD43u, "brows"}, {0xBC5D1108u, "browscolor"}, {0x83A664E7u, "lashes"},
    {0xBB5A1E47u, "lashescolor"}, {0x83BC550Au, "haircolor"},
    {0x9F7CE58Fu, "makeuplipstick"}, {0x8CBFFD53u, "makeupeyeshadow"}, {0x424F80A0u, "makeupeyeliner"},
};
const NamedCat kHairCats[] = {
    {0x864B03AEu, "hair"}, {0x7C3689DCu, "althair"}, {0xDCEE8C18u, "proxyhair"},
    {0x44D2709Fu, "beard"}, {0xB84DB493u, "altbeard"}, {0x85DC8364u, "proxybeard"},
};

const char* catName(uint32_t h) {
    for (const auto& c : kCoveringCats) if (c.hash == h) return c.name;
    for (const auto& c : kAccessoryCats) if (c.hash == h) return c.name;
    for (const auto& c : kBodyCats) if (c.hash == h) return c.name;
    for (const auto& c : kHairCats) if (c.hash == h) return c.name;
    return nullptr;
}
bool isCoveringCat(uint32_t h) { for (const auto& c : kCoveringCats) if (c.hash == h) return true; return false; }
bool isAccessoryCat(uint32_t h) { for (const auto& c : kAccessoryCats) if (c.hash == h) return true; return false; }
bool isBodyCat(uint32_t h) { for (const auto& c : kBodyCats) if (c.hash == h) return true; return false; }
bool isHairCat(uint32_t h) { for (const auto& c : kHairCats) if (c.hash == h) return true; return false; }

struct Component {
    uint32_t item = 0;
    uint32_t category = 0;
    uint8_t key[12] = {};
    bool hasKey = false;
};

// Saved outfits per ped for metaped.restore
std::map<Ent, std::vector<Component>> g_savedMeta;
std::set<Ent> g_stayUndressedPeds;
std::map<Ent, uint32_t> g_savedOutfit;  // the same clothes as the game itself keeps them, for what does not go on piece by piece
std::set<Ent> g_restoredMeta;  // dressed again since: the next strip remembers what they wear then, not the first outfit
double g_lastPolicyTickMs = 0;

// ---- Build-1794606036 direct SEH calls ------------------------------------------------------
struct Slice { const uint32_t* categories; uint32_t count; uint32_t reserved; };
struct Delegate { const void* ctx; uint64_t invoke, copy, destroy; };
using ResolveFn = uint64_t(__fastcall*)(const void*);
using MetaFn = uint64_t(__fastcall*)(uint32_t);
using RemoveFn = void(__fastcall*)(uint64_t, const Slice*, void*, uint8_t);
using KeyFn = uint8_t*(__fastcall*)(uint8_t*, uint32_t, uint32_t, uint32_t);
using ResidentFn = uint8_t(__fastcall*)(const uint8_t*);
using RequestFn = void*(__fastcall*)(uint8_t*, const uint8_t*, uint32_t, const float*, const Delegate*, const Delegate*);

int g_mpState = 0;  // 0 unchecked, 1 ok, -1 bad
bool g_mpFaulted = false;
std::string g_mpWhy;

bool checkRealMetaPed(std::string* why) {
    if (g_mpFaulted) {
        if (why) *why = "metaped adapter disabled after an engine fault this session";
        return false;
    }
    if (g_mpState != 0) {
        if (g_mpState < 0 && why) *why = g_mpWhy;
        return g_mpState > 0;
    }
    g_mpState = -1;
    if (!buildHas(GamePart::clothes, &g_mpWhy)) { if (why) *why = g_mpWhy; return false; }
    g_mpState = 1;
    return true;
}

uint64_t sehResolvePed(uint64_t base, uint64_t a, uint64_t b) {
    alignas(16) uint64_t ref[2] = {a, b};
    __try {
        return reinterpret_cast<ResolveFn>(base + b1794606036::metaped::kResolveRva)(ref);
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        g_mpFaulted = true;
        return 0;
    }
}

uint64_t sehMetaOf(uint64_t base, uint32_t ecs) {
    __try {
        return reinterpret_cast<MetaFn>(base + b1794606036::metaped::kMetaRva)(ecs);
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        g_mpFaulted = true;
        return 0;
    }
}

bool sehRemoveCats(uint64_t base, uint64_t pedPtr, const uint32_t* cats, uint32_t count) {
    Slice sl{cats, count, 0};
    __try {
        reinterpret_cast<RemoveFn>(base + b1794606036::metaped::kRemoveRva)(pedPtr, &sl, nullptr, b1794606036::metaped::kStripFlags);
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        g_mpFaulted = true;
        return false;
    }
}

bool sehBuildKey(uint64_t base, uint8_t keyOut[16], uint32_t item, uint32_t gender, uint32_t pack) {
    __try {
        std::memset(keyOut, 0, 16);
        // The key builder counts the other way round than readComponents does (0 is a man's body there, 1 a woman's): with
        // the number passed straight through it finds no version of any catalogue item, and every piece was refused.
        reinterpret_cast<KeyFn>(base + b1794606036::metaped::kKeyRva)(keyOut, item, gender ? 0u : 1u, pack);
        keyOut[10] = 0x0F;
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        g_mpFaulted = true;
        return false;
    }
}

int sehIsResident(uint64_t base, const uint8_t key[16]) {
    __try {
        return reinterpret_cast<ResidentFn>(base + b1794606036::metaped::kResidentRva)(key) ? 1 : 0;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        g_mpFaulted = true;
        return -1;
    }
}

bool sehRequestAsset(uint64_t base, uint8_t outKey[16], const uint8_t key[16], const float pos4[4]) {
    alignas(16) Delegate empty[2] = {};
    __try {
        std::memset(outKey, 0, 16);
        reinterpret_cast<RequestFn>(base + b1794606036::metaped::kRequestRva)(outKey, key, 0, pos4, &empty[0], &empty[1]);
        return true;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        g_mpFaulted = true;
        return false;
    }
}

bool readComponents(Ent ped, std::vector<Component>& out, int& genderOut, bool& hasBaseOut, std::string& why) {
    out.clear();
    genderOut = 0;
    hasBaseOut = false;
    if (const SimAdapterV1* sim = simAdapter()) {
        if (!sim->metaped_supported || !sim->metaped_supported(gameBuild())) {
            why = "metaped unavailable for build " + std::to_string(gameBuild());
            return false;
        }
        SimMetaComponent buf[128] = {};
        int hb = 0;
        const int n = sim->metaped_list(ped.a, ped.b, buf, 128, &genderOut, &hb);
        if (n < 0) { why = "ped has no MetaPed state"; return false; }
        hasBaseOut = (hb != 0);
        for (int i = 0; i < n; ++i) {
            Component c{};
            c.item = buf[i].item;
            c.category = buf[i].category;
            std::memcpy(c.key, buf[i].key, 12);
            c.hasKey = (c.key[11] == 0xFF);
            out.push_back(c);
        }
        return true;
    }
    if (!checkRealMetaPed(&why)) return false;
    const uint64_t base = gameBaseAddr();
    const uint64_t pedPtr = sehResolvePed(base, ped.a, ped.b);
    if (!pedPtr) { why = "could not resolve CPed* for entity"; return false; }

    // Gender from modelInfo + 0x264
    uint64_t modelInfo = 0;
    uint32_t gField = 0;
    if (readMem(pedPtr + b1794606036::metaped::kModelInfoOff, &modelInfo, 8) && modelInfo &&
        readMem(modelInfo + b1794606036::metaped::kGenderOff, &gField, 4)) {
        genderOut = (gField != 0 && gField != b1794606036::metaped::kGenderOther) ? 0 : 1;
    }

    uint32_t ecs = 0;
    if (!readMem(pedPtr + b1794606036::metaped::kEcsOff, &ecs, 4) || !ecs) {
        why = "ped has no ECS handle";
        return false;
    }
    const uint64_t meta = sehMetaOf(base, ecs);
    if (!meta) { why = "ped has no MetaPed object"; return false; }

    uint32_t count = 0;
    if (!readMem(meta + b1794606036::metaped::kCountOff, &count, 4) || count > b1794606036::metaped::kMaxComponents) {
        why = "unreadable MetaPed component count";
        return false;
    }
    bool top = false, bot = false;
    for (uint32_t i = 0; i < count; ++i) {
        uint64_t blockPtr = 0;
        if (!readMem(meta + b1794606036::metaped::kBlocksOff + (i / 3) * 8, &blockPtr, 8) || !blockPtr) continue;
        const uint64_t entryAddr = blockPtr + (i % 3) * b1794606036::metaped::kEntrySize;
        uint64_t defPtr = 0;
        if (!readMem(entryAddr, &defPtr, 8) || !defPtr) continue;
        uint32_t item = 0, cat = 0;
        if (!readMem(defPtr + b1794606036::metaped::kItemOff, &item, 4)) continue;
        if (!readMem(defPtr + b1794606036::metaped::kCatOff, &cat, 4)) continue;
        Component c{};
        c.item = item;
        c.category = cat;
        uint8_t rec[32] = {};
        if (readMem(entryAddr + b1794606036::metaped::kRecordOff, rec, sizeof rec)) {
            uint32_t rItem = 0;
            std::memcpy(&rItem, rec, 4);
            if (rItem == item && rec[11] == 0xFF) {
                std::memcpy(c.key, rec, 12);
                c.hasKey = true;
            }
        }
        if (cat == kBaseTops || cat == kBodyUppers) top = true;
        if (cat == kBaseBottoms || cat == kBodyLowers) bot = true;
        out.push_back(c);
    }
    hasBaseOut = top && bot;
    return true;
}

std::vector<uint32_t> planStripCategories(const std::vector<Component>& comps, bool hasBase, const std::vector<uint32_t>& explicitCats) {
    std::set<uint32_t> toStrip;
    if (!explicitCats.empty()) {  // of those asked for, the ones that are worn: the check afterwards asks here what is left
        for (const auto& c : comps) if (std::find(explicitCats.begin(), explicitCats.end(), c.category) != explicitCats.end()) toStrip.insert(c.category);
        return std::vector<uint32_t>(toStrip.begin(), toStrip.end());
    }
    for (const auto& c : comps) {
        if (isBodyCat(c.category) || isHairCat(c.category)) continue;
        if (isAccessoryCat(c.category)) toStrip.insert(c.category);
        else if (hasBase && isCoveringCat(c.category)) toStrip.insert(c.category);
    }
    return std::vector<uint32_t>(toStrip.begin(), toStrip.end());
}

bool applyStripToPed(Ent ped, const std::vector<uint32_t>& cats, int& removedOut, std::string& why) {
    removedOut = 0;
    if (cats.empty()) return true;
    if (const SimAdapterV1* sim = simAdapter()) {
        if (!sim->metaped_supported || !sim->metaped_supported(gameBuild())) { why = "metaped unavailable"; return false; }
        return sim->metaped_strip(ped.a, ped.b, cats.data(), int(cats.size()), &removedOut) != 0;
    }
    if (!checkRealMetaPed(&why)) return false;
    const uint64_t base = gameBaseAddr();
    const uint64_t pedPtr = sehResolvePed(base, ped.a, ped.b);
    if (!pedPtr) { why = "CPed* resolve failed"; return false; }
    if (!sehRemoveCats(base, pedPtr, cats.data(), uint32_t(cats.size()))) {
        why = "RemoveMetaPedCategories faulted";
        return false;
    }
    removedOut = int(cats.size());
    return true;
}

Json compJson(const Component& c) {
    const char* cn = catName(c.category);
    Json j = Json::object()
                 .set("item", hex32(c.item))
                 .set("categoryHash", hex32(c.category))
                 .set("category", cn ? std::string(cn) : hex32(c.category))
                 .set("role", isBodyCat(c.category) ? "body" : (isHairCat(c.category) ? "hair" : (isAccessoryCat(c.category) ? "accessory" : (isCoveringCat(c.category) ? "clothing" : "other"))));
    if (c.hasKey) {
        char kb[28];
        snprintf(kb, sizeof kb, "%02X%02X%02X%02X%02X%02X%02X%02X%02X%02X%02X%02X",
                 c.key[0], c.key[1], c.key[2], c.key[3], c.key[4], c.key[5],
                 c.key[6], c.key[7], c.key[8], c.key[9], c.key[10], c.key[11]);
        j.set("key", kb);
    }
    return j;
}

uint32_t parseHashArg(const Json& v) {
    if (v.isNum()) return uint32_t(v.n);
    if (v.isStr()) {
        if (v.s.size() > 2 && v.s[0] == '0' && (v.s[1] == 'x' || v.s[1] == 'X')) {
            uint64_t h = 0;
            if (parseCell(v.s, h)) return uint32_t(h);
        }
        return joaat(v.s.c_str());
    }
    return 0;
}

}  // namespace

bool metapedAvailable(std::string* why) {
    if (const SimAdapterV1* sim = simAdapter()) {
        const bool ok = sim->metaped_supported && sim->metaped_supported(gameBuild()) != 0;
        if (!ok && why) *why = "metaped adapter disabled for build " + std::to_string(gameBuild());
        return ok;
    }
    return checkRealMetaPed(why);
}

Json opMetaPedInspect(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    if (!entityExists(ped)) return envelope("failed", "engine.metaped", ledgerIdOf(ped), {}, {}, {}, "ped does not exist");
    std::string why;
    std::vector<Component> comps;
    int gender = 0;
    bool hasBase = false;
    if (!readComponents(ped, comps, gender, hasBase, why)) {
        return envelope("unsupported", "engine.metaped", ledgerIdOf(ped), {}, {}, {}, why);
    }
    Json arr = Json::array();
    int nCloth = 0, nAcc = 0, nBody = 0, nHair = 0;
    for (const auto& c : comps) {
        arr.push(compJson(c));
        if (isBodyCat(c.category)) ++nBody;
        else if (isHairCat(c.category)) ++nHair;
        else if (isAccessoryCat(c.category)) ++nAcc;
        else if (isCoveringCat(c.category)) ++nCloth;
    }
    return envelope("verified", "engine.metaped", ledgerIdOf(ped),
                    Json::object()
                        .set("gender", gender == 0 ? "female" : "male")
                        .set("hasBaseBody", hasBase)
                        .set("counts", Json::object().set("clothing", nCloth).set("accessories", nAcc).set("body", nBody).set("hair", nHair).set("total", int(comps.size())))
                        .set("components", std::move(arr)),
                    Json::object().set("method", "metaped-memory-read"));
}

Json opMetaPedComponents(const Json& req, std::string& err) {
    return opMetaPedInspect(req, err);
}

Json opMetaPedProbe(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    if (!entityExists(ped)) return envelope("failed", "engine.metaped", ledgerIdOf(ped), {}, {}, {}, "ped does not exist");
    const Json* iv = req.get("item");
    if (!iv) { err = "metaped.probe: \"item\" hash or name required"; return {}; }
    const uint32_t item = parseHashArg(*iv);
    const uint32_t pack = req.has("pack") ? parseHashArg(*req.get("pack")) : 0u;
    if (!item) { err = "metaped.probe: invalid item"; return {}; }

    if (const SimAdapterV1* sim = simAdapter()) {
        if (!sim->metaped_supported || !sim->metaped_supported(gameBuild())) {
            return envelope("unsupported", "engine.metaped", ledgerIdOf(ped), {}, {}, {}, "metaped unavailable for this build");
        }
        int resident = 0;
        uint8_t key12[12] = {};
        char reason[128] = {};
        const int ok = sim->metaped_probe(ped.a, ped.b, item, pack, &resident, key12, reason, sizeof reason);
        const std::string status = !ok ? "no_key" : (resident ? "resident" : "not_resident");
        return envelope(ok ? "verified" : "refused", "engine.metaped", ledgerIdOf(ped),
                        Json::object().set("item", hex32(item)).set("compatible", ok != 0).set("resident", resident != 0).set("status", status),
                        Json::object().set("method", "asset-key-probe"), {}, reason);
    }

    std::string why;
    std::vector<Component> comps;
    int gender = 0;
    bool hasBase = false;
    if (!readComponents(ped, comps, gender, hasBase, why)) {
        return envelope("unsupported", "engine.metaped", ledgerIdOf(ped), {}, {}, {}, why);
    }
    const uint64_t base = gameBaseAddr();
    alignas(16) uint8_t key[16] = {};
    if (!sehBuildKey(base, key, item, uint32_t(gender), pack)) {
        return envelope("failed", "engine.metaped", ledgerIdOf(ped), {}, {}, {}, "BuildItemKey faulted");
    }
    uint32_t keyItem = 0;
    std::memcpy(&keyItem, key, 4);
    const bool validKey = (keyItem != 0 && key[11] == 0xFF);
    if (!validKey) {
        return envelope("refused", "engine.metaped", ledgerIdOf(ped),
                        Json::object().set("item", hex32(item)).set("compatible", false).set("resident", false).set("status", "no_key"),
                        Json::object().set("method", "BuildItemKey"), {}, "the game has no MetaPed asset key for this item on this ped body/gender");
    }
    const int res = sehIsResident(base, key);
    const std::string status = res > 0 ? "resident" : "not_resident";
    return envelope("verified", "engine.metaped", ledgerIdOf(ped),
                    Json::object().set("item", hex32(item)).set("compatible", true).set("resident", res > 0).set("status", status),
                    Json::object().set("method", "BuildItemKey+IsMetaPedAssetResident"));
}

// What was asked for and is not let go of yet, by the 12 bytes of its key, and since when it is in memory (0 = not yet). The
// game's scripts let go of a piece once it is on; the person holds it from then on. Without that a piece stays in memory for
// good, and a changed file of it is never read. A piece goes on a moment after it has come in, so it is held for that long.
std::map<std::string, double> g_asked;
constexpr double kHeldMs = 500;
std::string askedAs(const uint8_t key[16]) { return std::string(reinterpret_cast<const char*>(key), 12); }
void letGo() {
    const uint64_t base = gameBaseAddr();
    for (auto it = g_asked.begin(); it != g_asked.end();) {
        alignas(16) uint8_t key[16] = {};
        std::memcpy(key, it->first.data(), 12);
        if (sehIsResident(base, key) != 1) { it->second = 0; ++it; continue; }
        if (it->second == 0) it->second = nowMs();
        if (nowMs() - it->second < kHeldMs) { ++it; continue; }
        uint64_t args[2] = {};
        std::memcpy(&args[0], key, 8);
        std::memcpy(&args[1], key + 8, 4);
        callVoid(b1794606036::nat::kMetaPedReleaseRequest, args, 2);
        it = g_asked.erase(it);
    }
}

// Puts a piece on by its asset key; one whose files are not in memory is only asked for.
bool wearByKey(Ent ped, const uint8_t key[16]) {
    const uint64_t base = gameBaseAddr();
    if (sehIsResident(base, key) == 0) {
        Vec3 pos{};
        uint64_t a3[3] = {ped.a, ped.b, 0};
        callVec3(b1794606036::nat::kGetEntityCoords, a3, 3, &pos);
        alignas(16) float p4[4] = {pos.x, pos.y, pos.z, 0.0f};
        alignas(16) uint8_t reqOut[16] = {};
        if (!g_asked.count(askedAs(key)) && sehRequestAsset(base, reqOut, key, p4)) g_asked[askedAs(key)] = 0;
    }
    uint64_t klo = 0, khi = 0;
    std::memcpy(&klo, key, 8);
    std::memcpy(&khi, key + 8, 4);
    uint64_t wearArgs[5] = {ped.a, ped.b, klo, khi, 1};
    bool wore = false;
    callBool(b1794606036::nat::kMetaPedWearPiece, wearArgs, 5, &wore);
    return wore;
}

Json opMetaPedEquip(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    if (!entityExists(ped)) return envelope("failed", "engine.metaped", ledgerIdOf(ped), {}, {}, {}, "ped does not exist");
    const Json* iv = req.get("item");
    if (!iv) { err = "metaped.equip: \"item\" required"; return {}; }
    const uint32_t item = parseHashArg(*iv);
    const uint32_t pack = req.has("pack") ? parseHashArg(*req.get("pack")) : 0u;

    if (const SimAdapterV1* sim = simAdapter()) {
        if (!sim->metaped_supported || !sim->metaped_supported(gameBuild())) {
            return envelope("unsupported", "engine.metaped", ledgerIdOf(ped), {}, {}, {}, "metaped unavailable for this build");
        }
        char reason[128] = {};
        const int ok = sim->metaped_equip(ped.a, ped.b, item, pack, reason, sizeof reason);
        return envelope(ok ? "verified" : "refused", "engine.metaped", ledgerIdOf(ped),
                        Json::object().set("item", hex32(item)).set("equipped", ok != 0).set("policyPreserved", true),
                        Json::object().set("method", "component-readback"), {}, reason);
    }

    std::string why;
    std::vector<Component> before;
    int gender = 0;
    bool hasBase = false;
    if (!readComponents(ped, before, gender, hasBase, why)) {
        return envelope("unsupported", "engine.metaped", ledgerIdOf(ped), {}, {}, {}, why);
    }
    // What the ped has on already, parts of the body among it, is left alone: put on again and again while clothes come off,
    // it left three of five men with a body on which nothing went on any more.
    if (!pack)
        for (const auto& c : before)
            if (c.item == item)
                return envelope("verified", "engine.metaped", ledgerIdOf(ped),
                                Json::object().set("item", hex32(item)).set("equipped", true).set("already", true).set("policyPreserved", true),
                                Json::object().set("method", "component-readback"));
    const uint64_t base = gameBaseAddr();
    alignas(16) uint8_t key[16] = {};
    if (!sehBuildKey(base, key, item, uint32_t(gender), pack)) {
        return envelope("failed", "engine.metaped", ledgerIdOf(ped), {}, {}, {}, "BuildItemKey faulted");
    }
    uint32_t keyItem = 0;
    std::memcpy(&keyItem, key, 4);
    if (!keyItem || key[11] != 0xFF) {
        return envelope("refused", "engine.metaped", ledgerIdOf(ped),
                        Json::object().set("item", hex32(item)).set("equipped", false).set("status", "no_key"),
                        Json::object().set("method", "BuildItemKey"), {}, "no asset key for this body/gender");
    }
    const bool wore = wearByKey(ped, key);

    std::vector<Component> after;
    readComponents(ped, after, gender, hasBase, why);
    bool present = false;
    for (const auto& c : after) if (c.item == item) { present = true; break; }
    return envelope(present ? "verified" : (wore ? "dispatched" : "partial"), "engine.metaped", ledgerIdOf(ped),
                    Json::object().set("item", hex32(item)).set("equipped", present).set("dispatched", wore).set("policyPreserved", true),
                    Json::object().set("method", "component-readback"));
}

Json opMetaPedRemove(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    if (!entityExists(ped)) return envelope("failed", "engine.metaped", ledgerIdOf(ped), {}, {}, {}, "ped does not exist");
    const Json* iv = req.get("item");
    if (!iv) { err = "metaped.remove: \"item\" required"; return {}; }
    const uint32_t item = parseHashArg(*iv);

    if (const SimAdapterV1* sim = simAdapter()) {
        if (!sim->metaped_supported || !sim->metaped_supported(gameBuild())) {
            return envelope("unsupported", "engine.metaped", ledgerIdOf(ped), {}, {}, {}, "metaped unavailable");
        }
        const int ok = sim->metaped_remove_item(ped.a, ped.b, item);
        return envelope(ok ? "verified" : "partial", "engine.metaped", ledgerIdOf(ped),
                        Json::object().set("item", hex32(item)).set("removed", ok != 0),
                        Json::object().set("method", "component-readback"));
    }

    std::string why;
    if (!checkRealMetaPed(&why)) return envelope("unsupported", "engine.metaped", ledgerIdOf(ped), {}, {}, {}, why);
    uint64_t args[3] = {ped.a, ped.b, uint64_t(item)};
    callVoid(b1794606036::nat::kMetaPedTakeOff, args, 3);
    std::vector<Component> after;
    int g = 0; bool hb = false;
    readComponents(ped, after, g, hb, why);
    bool stillOn = false;
    for (const auto& c : after) if (c.item == item) { stillOn = true; break; }
    return envelope(!stillOn ? "verified" : "partial", "engine.metaped", ledgerIdOf(ped),
                    Json::object().set("item", hex32(item)).set("removed", !stillOn),
                    Json::object().set("method", "component-readback"));
}

// The names a category can be asked for by. Most have an "alt" and a "proxy" twin; those are not listed again.
std::string categoryNames() {
    std::string out;
    auto add = [&](const auto& cats) {
        for (const auto& c : cats) {
            const std::string n = c.name;
            if (n.rfind("alt", 0) == 0 || n.rfind("proxy", 0) == 0) continue;
            out += (out.empty() ? "" : ", ") + n;
        }
    };
    add(kCoveringCats);
    add(kAccessoryCats);
    add(kHairCats);
    return out;
}

// "categories" says which pieces go. Left out, everything goes. Given, it has to name something: an empty list or a
// name nobody knows used to fall through to "everything" and undressed the whole person.
bool readStripCategories(const Json& given, const std::vector<Ent>& targets, std::vector<uint32_t>& out, std::string& err) {
    const std::string names = "Names: " + categoryNames() + " (with alt or proxy before most), or a category's hash. Leave categories out to take everything off";
    std::vector<const Json*> asked;
    if (given.isArr()) for (const Json& c : given.a) asked.push_back(&c);
    else if (given.isStr()) asked.push_back(&given);
    if (asked.empty()) { err = "metaped.strip: categories is a name or a list of names, not " + given.dump().substr(0, 80) + ". " + names; return false; }
    std::set<uint32_t> worn;
    bool looked = false;
    for (const Json* c : asked) {
        const bool blank = c->isStr() && c->s.empty();
        const uint32_t h = blank ? 0 : parseHashArg(*c);
        bool known = h && catName(h);
        if (h && !known) {  // a category without a name here is good when somebody wears it
            if (!looked) {
                looked = true;
                for (Ent e : targets) {
                    std::vector<Component> comps;
                    int g = 0; bool base = false; std::string ignore;
                    if (entityExists(e) && readComponents(e, comps, g, base, ignore)) for (const auto& k : comps) worn.insert(k.category);
                }
            }
            known = worn.count(h) != 0;
        }
        if (!known) { err = "metaped.strip: there is no category " + c->dump().substr(0, 80) + ". " + names; return false; }
        out.push_back(h);
    }
    return true;
}

void rememberClothes(Ent ped, const std::vector<Component>& comps) {
    if (g_savedMeta.find(ped) != g_savedMeta.end() && !g_restoredMeta.erase(ped)) return;
    g_savedMeta[ped] = comps;
    // The game keeps a copy until it is told to drop it: those of people who are gone go now.
    for (auto it = g_savedOutfit.begin(); it != g_savedOutfit.end();) {
        if (it->first == ped || !entityExists(it->first)) { outfitDrop(it->second); it = g_savedOutfit.erase(it); } else ++it;
    }
    if (const uint32_t id = outfitKeep(ped)) g_savedOutfit[ped] = id;
}

// Batched shared-settling strip: handles 1 or 20+ peds in ONE non-blocking multi-frame operation (<6s for 20!).
Json opMetaPedStrip(const Json& req, std::string& err) {
    std::string why;
    if (!metapedAvailable(&why)) {
        return envelope("unsupported", "engine.metaped", "strip", {}, {}, {}, why);
    }

    std::vector<Ent> targets;
    if (const Json* arr = req.get("entities"); arr && arr->isArr()) {
        for (const auto& item : arr->a) {
            Json tmp = Json::object().set("ped", item);
            Ent e{}; std::string eErr;
            if (parseReqEnt(tmp, "ped", e, eErr)) targets.push_back(e);
        }
    } else {
        Ent one{};
        if (!parseReqEnt(req, "ped", one, err)) return {};
        targets.push_back(one);
    }
    if (targets.empty()) { err = "metaped.strip: at least one ped required"; return {}; }

    std::vector<uint32_t> explicitCats;
    if (const Json* cats = req.get("categories"); cats && !readStripCategories(*cats, targets, explicitCats, err)) return {};
    const bool stay = req.boolean("stayUndressed", false);
    // What keeps a ped undressed takes everything off each time, so beside named pieces it would undress the whole person.
    if (stay && !explicitCats.empty()) { err = "metaped.strip: stayUndressed is for everything; give it without categories"; return {}; }

    struct TargetState {
        Ent ped;
        bool exists = false;
        bool hasBase = false;
        std::vector<uint32_t> plannedCats;
        int beforeRemovable = 0;
        int afterRemovable = 0;
        int retries = 0;
        bool ok = false;
        std::string note;
    };
    struct StripOp {
        std::vector<TargetState> items;
        std::vector<uint32_t> explicitCats;
        bool stay = false;
        int phase = 0;  // 0 plan & apply chunk 1, 1 shared settle, 2 verify & retry stragglers, 3 final settle & readback
        double settleUntilMs = 0;
        double startMs = 0;
    };
    auto st = std::make_shared<StripOp>();
    st->explicitCats = explicitCats;
    st->stay = stay;
    st->startMs = nowMs();
    for (Ent e : targets) {
        TargetState ts{};
        ts.ped = e;
        st->items.push_back(std::move(ts));
    }

    AsyncOp aop;
    aop.op = "metaped.strip";
    aop.provider = "engine.metaped";
    aop.target = targets.size() == 1 ? ledgerIdOf(targets[0]) : ("batch:" + std::to_string(targets.size()));
    aop.step = [st](AsyncOp& self, double) -> bool {
        const double now = nowMs();
        const double settleMs = simAdapter() ? 40.0 : 350.0;

        if (st->phase == 0) {
            // Inspect all -> save snapshot -> plan individually -> apply strip in one sweep!
            for (auto& t : st->items) {
                t.exists = entityExists(t.ped);
                if (!t.exists) { t.note = "ped does not exist"; continue; }
                std::vector<Component> comps;
                int g = 0; std::string why;
                if (!readComponents(t.ped, comps, g, t.hasBase, why)) {
                    t.note = why;
                    continue;
                }
                rememberClothes(t.ped, comps);
                t.plannedCats = planStripCategories(comps, t.hasBase, st->explicitCats);
                // Also of somebody with nothing to take off now: it is about what they are given later.
                if (st->stay) {
                    policyFor(t.ped).stayUndressed = true;
                    g_stayUndressedPeds.insert(t.ped);
                }
                t.beforeRemovable = int(t.plannedCats.size());
                if (t.plannedCats.empty()) {
                    t.ok = true;
                    t.note = !st->explicitCats.empty() ? "wears none of these" : t.hasBase ? "nothing removable worn" : "no base body layers (only accessories removable)";
                    continue;
                }
                int rem = 0;
                if (!applyStripToPed(t.ped, t.plannedCats, rem, why)) t.note = why;
            }
            st->phase = 1;
            st->settleUntilMs = now + settleMs;
            return false;
        }
        if (st->phase == 1) {
            if (now < st->settleUntilMs) return false;
            // Shared verification pass: retry any stragglers whose clothes popped back.
            bool anyRetried = false;
            for (auto& t : st->items) {
                if (!t.exists || t.ok) continue;
                std::vector<Component> comps;
                int g = 0; bool hb = false; std::string why;
                if (!readComponents(t.ped, comps, g, hb, why)) { t.note = why; continue; }
                auto remaining = planStripCategories(comps, hb, st->explicitCats);
                t.afterRemovable = int(remaining.size());
                if (remaining.empty()) {
                    t.ok = true;
                } else {
                    int rem = 0;
                    applyStripToPed(t.ped, remaining, rem, why);
                    ++t.retries;
                    anyRetried = true;
                }
            }
            if (anyRetried) {
                st->phase = 2;
                st->settleUntilMs = now + settleMs;
                return false;
            }
            st->phase = 3;
        }
        if (st->phase == 2) {
            if (now < st->settleUntilMs) return false;
            st->phase = 3;
        }
        // Final readback & envelope construction.
        Json results = Json::array();
        int verified = 0;
        for (auto& t : st->items) {
            if (t.exists && !t.ok) {
                std::vector<Component> comps;
                int g = 0; bool hb = false; std::string why;
                if (readComponents(t.ped, comps, g, hb, why)) {
                    auto remaining = planStripCategories(comps, hb, st->explicitCats);
                    t.afterRemovable = int(remaining.size());
                    t.ok = remaining.empty();
                    if (!t.ok && t.note.empty()) t.note = std::to_string(t.afterRemovable) + " removable category(s) remained after retry";
                }
            }
            if (t.ok) ++verified;
            Json r = Json::object()
                         .set("id", ledgerIdOf(t.ped))
                         .set("handle", entStr(t.ped))
                         .set("exists", t.exists)
                         .set("hasBaseBody", t.hasBase)
                         .set("verified", t.ok)
                         .set("beforeCategories", t.beforeRemovable)
                         .set("remainingCategories", t.afterRemovable)
                         .set("retries", t.retries);
            if (!t.note.empty()) r.set("note", t.note);
            results.push(std::move(r));
        }
        const int total = int(st->items.size());
        const std::string state = (verified == total) ? "verified" : (verified > 0 ? "partial" : "failed");
        self.state = state;
        self.result = envelope(state, "engine.metaped", self.target,
                               Json::object()
                                   .set("results", std::move(results))
                                   .set("verifiedCount", verified)
                                   .set("total", total)
                                   .set("elapsedMs", std::floor(now - st->startMs))
                                   .set("playerTeleported", false),
                               Json::object().set("method", "shared-settle-readback").set("observations", total));
        return true;
    };

    const std::string opId = operationStart(std::move(aop));
    if (req.boolean("async", false)) {
        return envelope("dispatched", "engine.metaped", aop.target, Json::object().set("operationId", opId));
    }
    return Json::object().set("_asyncOpId", opId);
}

Json opMetaPedRestore(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    if (!entityExists(ped)) return envelope("failed", "engine.metaped", ledgerIdOf(ped), {}, {}, {}, "ped does not exist");
    policyFor(ped).stayUndressed = false;
    g_stayUndressedPeds.erase(ped);
    auto it = g_savedMeta.find(ped);
    if (it == g_savedMeta.end() || it->second.empty()) {
        return envelope("failed", "engine.metaped", ledgerIdOf(ped), {}, {}, {}, "no saved MetaPed snapshot for this ped");
    }
    // A piece whose files are not in memory is only asked for by the first call and goes on some frames later. So they
    // are asked for again until the person holds all of them; what does not come is named.
    struct Back { std::vector<Component> want; double start = 0, next = 0; };
    auto st = std::make_shared<Back>();
    for (const auto& c : it->second) if (!isBodyCat(c.category)) st->want.push_back(c);
    st->start = nowMs();
    AsyncOp aop;
    aop.op = "metaped.restore";
    aop.provider = "engine.metaped";
    aop.target = ledgerIdOf(ped);
    aop.step = [st, ped](AsyncOp& self, double) -> bool {
        const double now = nowMs();
        if (now < st->next) return false;
        auto done = [&](const char* state, Json value, const std::string& reason) {
            self.state = state;
            self.result = envelope(state, "engine.metaped", self.target, std::move(value), Json::object().set("method", "component-readback"), {}, reason);
            return true;
        };
        std::vector<Component> comps;
        int g = 0; bool hb = false; std::string why;
        if (!entityExists(ped)) return done("failed", {}, "the ped was gone before its clothes were back on");
        if (!readComponents(ped, comps, g, hb, why)) return done("failed", {}, why);
        std::vector<Component> missing;
        for (const Component& w : st->want) if (std::none_of(comps.begin(), comps.end(), [&w](const Component& c) { return c.item == w.item; })) missing.push_back(w);
        const int back = int(st->want.size() - missing.size());
        Json value = Json::object().set("restoredItems", back).set("snapshotItems", int(st->want.size()));
        if (missing.empty()) { g_restoredMeta.insert(ped); return done("verified", std::move(value), ""); }
        const auto kept = g_savedOutfit.find(ped);
        if (now - st->start > (kept == g_savedOutfit.end() ? 6000 : 2500)) {
            Json left = Json::array();
            for (const Component& m : missing) left.push(hex32(m.item));
            value.set("missing", std::move(left));
            if (kept != g_savedOutfit.end()) value.set("outfit", hex32(kept->second));
            return done(back ? "partial" : "failed", std::move(value), std::to_string(missing.size()) + " piece(s) did not go back on");
        }
        // By the key it was worn with: one built anew from the item alone can lack what a look put into it.
        for (const Component& m : missing) {
            if (m.hasKey && !simAdapter()) { alignas(16) uint8_t key[16] = {}; std::memcpy(key, m.key, sizeof m.key); if (wearByKey(ped, key)) continue; }
            std::string ignore;
            opMetaPedEquip(Json::object().set("ped", entStr(ped)).set("item", double(m.item)), ignore);
        }
        st->next = now + (simAdapter() ? 40.0 : 350.0);
        return false;
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(aop)));
}

Json opMetaPedBatch(const Json& req, std::string& err) {
    const std::string action = req.str("action", "strip");
    if (action == "strip") return opMetaPedStrip(req, err);
    if (action == "equip") {
        const Json* arr = req.get("entities");
        const Json* iv = req.get("item");
        if (!arr || !arr->isArr() || !iv) { err = "metaped.batch equip: \"entities\" and \"item\" required"; return {}; }
        Json results = Json::array();
        int okCount = 0;
        for (const auto& e : arr->a) {
            Json sub = Json::object().set("ped", e).set("item", *iv);
            if (req.has("pack")) sub.set("pack", *req.get("pack"));
            std::string eErr;
            Json r = opMetaPedEquip(sub, eErr);
            if (r.boolean("ok", false)) ++okCount;
            results.push(std::move(r));
        }
        return envelope(okCount == int(arr->a.size()) ? "verified" : (okCount > 0 ? "partial" : "failed"),
                        "engine.metaped", "batch",
                        Json::object().set("results", std::move(results)).set("verifiedCount", okCount).set("total", int(arr->a.size())));
    }
    err = "metaped.batch: unknown action \"" + action + "\"";
    return {};
}

Json opPolicySet(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    auto& p = policyFor(ped);
    if (req.has("stayUndressed")) {
        p.stayUndressed = req.boolean("stayUndressed", false);
        if (p.stayUndressed) g_stayUndressedPeds.insert(ped);
        else g_stayUndressedPeds.erase(ped);
    }
    if (req.has("lockHair")) p.lockHair = req.boolean("lockHair", false);
    if (req.has("lockCosmetics")) p.lockCosmetics = req.boolean("lockCosmetics", false);
    if (req.has("lockBody")) p.lockBody = req.boolean("lockBody", false);
    return envelope("verified", "engine.metaped", ledgerIdOf(ped),
                    Json::object()
                        .set("stayUndressed", p.stayUndressed)
                        .set("lockHair", p.lockHair)
                        .set("lockCosmetics", p.lockCosmetics)
                        .set("lockBody", p.lockBody));
}

Json opPolicyGet(const Json& req, std::string& err) {
    Ent ped{};
    if (!parseReqEnt(req, "ped", ped, err)) return {};
    const auto& p = policyFor(ped);
    return envelope("verified", "engine.metaped", ledgerIdOf(ped),
                    Json::object()
                        .set("stayUndressed", p.stayUndressed)
                        .set("lockHair", p.lockHair)
                        .set("lockCosmetics", p.lockCosmetics)
                        .set("lockBody", p.lockBody));
}

void tickAppearancePolicies() {
    static double looked = 0;
    if (!g_asked.empty() && !simAdapter() && nowMs() - looked > 100) { looked = nowMs(); letGo(); }
    if (g_stayUndressedPeds.empty()) return;
    const double now = nowMs();
    if (now - g_lastPolicyTickMs < 500.0) return;
    g_lastPolicyTickMs = now;
    for (auto it = g_stayUndressedPeds.begin(); it != g_stayUndressedPeds.end();) {
        if (!entityExists(*it)) { it = g_stayUndressedPeds.erase(it); continue; }
        std::vector<Component> comps;
        int g = 0; bool hb = false; std::string why;
        if (readComponents(*it, comps, g, hb, why)) {
            auto cats = planStripCategories(comps, hb, {});
            if (!cats.empty()) {
                rememberClothes(*it, comps);  // or restore has nothing to put back on
                int rem = 0;
                applyStripToPed(*it, cats, rem, why);
            }
        }
        ++it;
    }
}

}  // namespace ks
