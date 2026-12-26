// Auteur - texture swaps under Tequila's native engine. ViceHook swaps a texture where the game asks the console's storage for it.
// The native engine has no such storage: it puts functions of its own in the place of the game's that asked. Three of
// those order what a file is read for: store_read the pieces a stretch of a texture store is made of, store_order one piece (of a
// shape, say), store_orders many in a row. The hooks here stand before them: a piece that is swapped is ordered from memory, which
// store_order can do as well, and the rest is ordered as always.
#include "engine/store_swap.h"

#include "engine/engine.h"
#include "engine/store_pieces.h"
#include "runtime/runtime.h"

#include <atomic>
#include <map>
#include <memory>
#include <mutex>
#include <shared_mutex>

extern "C" IMAGE_DOS_HEADER __ImageBase;

namespace ks {
namespace {

struct Place { uint64_t to, size; };
struct Places { const Place* at; };
struct Sizes { const uint64_t* at; uint32_t count; };
using Order = bool (*)(void* device, void* orders, const void* file, uint64_t from, uint64_t to, uint64_t plus, uint64_t packed, uint8_t kind);
using Orders = bool (*)(void* device, void* orders, const void* file, uint64_t from, uint32_t first, const Places* places, const Sizes* sizes, uint8_t kind);
using Read = bool (*)(void* device, void* orders, const store::File* file, uint64_t from, uint64_t to, uint64_t plus, uint64_t size);

struct Swap { int id; uint32_t stored; const std::vector<char>* bytes; std::atomic<int> reads{0}; };
std::shared_mutex g_lock;
std::multimap<uint64_t, std::shared_ptr<Swap>> g_swaps;  // by the place in the file
std::atomic<int> g_count{0}, g_inside{0};
std::mutex g_gone;
std::vector<std::pair<double, const std::vector<char>*>> g_left;  // the engine reads an order later, on a thread of its own
int g_nextId = 1, g_hooks[3] = {};
Read g_read = nullptr;
Order g_order = nullptr;
Orders g_orders = nullptr;

struct Inside { Inside() { ++g_inside; } ~Inside() { --g_inside; } };

std::shared_ptr<Swap> swapOf(uint64_t offset, uint32_t stored, uint32_t size) {
    std::shared_lock<std::shared_mutex> lock(g_lock);
    const auto r = g_swaps.equal_range(offset);
    for (auto i = r.first; i != r.second; ++i) if (i->second->stored == stored && i->second->bytes->size() == size) return i->second;
    return nullptr;
}

uint32_t& fromMemory(void* orders) { return *reinterpret_cast<uint32_t*>(static_cast<char*>(orders) + store::kFromMemory); }
bool give(Swap& s, void* device, void* orders, uint64_t to, uint64_t plus) {
    uint32_t& memory = fromMemory(orders);
    const uint32_t was = memory;
    memory = 1;
    const bool ok = g_order(device, orders, s.bytes->data(), 0, to, plus, store::plain(uint32_t(s.bytes->size())), store::kPlainKind);
    memory = was;
    ++s.reads;
    return ok;
}

bool hkOrder(void* device, void* orders, const void* file, uint64_t from, uint64_t to, uint64_t plus, uint64_t packed, uint8_t kind) {
    Inside inside;
    if (g_count.load(std::memory_order_relaxed) && !fromMemory(orders)) {
        const store::Packed p = store::packed(packed, kind);
        if (const auto s = swapOf(from, p.stored, p.size)) return give(*s, device, orders, to, plus);
    }
    return g_order(device, orders, file, from, to, plus, packed, kind);
}

// The game's own loop, a piece at a time: the first ones are not ordered but count for where the next stand.
bool hkOrders(void* device, void* orders, const void* file, uint64_t from, uint32_t first, const Places* places, const Sizes* sizes, uint8_t kind) {
    Inside inside;
    bool any = false;
    if (g_count.load(std::memory_order_relaxed) && !fromMemory(orders)) {
        uint64_t at = from;
        for (uint32_t i = 0; i < sizes->count && !any; ++i) {
            const store::Packed p = store::packed(sizes->at[i], kind);
            any = i >= first && swapOf(at, p.stored, p.size);
            at += p.next;
        }
    }
    if (!any) return g_orders(device, orders, file, from, first, places, sizes, kind);
    bool ok = true;
    uint64_t at = from, plus = 0;
    for (uint32_t i = 0, place = 0; i < sizes->count; ++i) {
        const store::Packed p = store::packed(sizes->at[i], kind);
        const Place& to = places->at[place];
        if (i >= first) {
            if (const auto s = swapOf(at, p.stored, p.size)) ok &= give(*s, device, orders, to.to, plus);
            else ok &= g_order(device, orders, file, at, to.to, plus, sizes->at[i], kind);
        }
        at += p.next;
        plus += p.counts;
        if (to.size <= plus) { plus = 0; ++place; }
    }
    return ok;
}

bool hkRead(void* device, void* orders, const store::File* file, uint64_t from, uint64_t to, uint64_t plus, uint64_t size) {
    Inside inside;
    if (!g_count.load(std::memory_order_relaxed) || !file || !file->pieces) return g_read(device, orders, file, from, to, plus, size);
    bool ok = true;
    uint64_t asked = from;  // up to here everything is ordered
    const auto before = [&](uint64_t until) { if (until > asked) ok &= g_read(device, orders, file, asked, to, plus + (asked - from), until - asked); };
    store::each(*file, from, size, [&](const store::Piece& p) {
        const auto s = swapOf(p.offset, p.stored, p.size);
        if (!s) return;
        before(p.at);
        ok &= give(*s, device, orders, to, plus + (p.at - from));
        asked = p.at + p.size;
    });
    before(from + size);
    return ok;
}

template <class F> F host(const char* name) { return reinterpret_cast<F>(reinterpret_cast<void*>(GetProcAddress(GetModuleHandleW(L"ViceHook.dll"), name))); }

void leave() {
    const auto remove = host<BOOL (*)(int)>("hookRemove");
    bool any = false;
    for (int& h : g_hooks) if (h) { if (remove) remove(h); h = 0; any = true; }
    if (!any) return;
    for (int i = 0; i < 100 && g_inside; ++i) Sleep(10);
    Sleep(30);  // for a thread at the first or last instructions, where it is not counted
    // The bytes stay in memory: an order may still wait for them.
}
const OpModule kStoreSwap{"engine.store_swap", nullptr, {}, {nullptr, nullptr, leave}};

}  // namespace

bool storeSwapReady(std::string* why) {
    if (g_hooks[0] && g_hooks[1] && g_hooks[2]) return true;
    if (!buildHas(GamePart::texture_store, why)) return false;
    const auto install = host<int (*)(HMODULE, void*, void*, void**, const void*, int)>("hookInstall");
    const auto hook = [&](int i, uint64_t rva, void* mine, void** games) {
        if (install && !g_hooks[i]) g_hooks[i] = install(reinterpret_cast<HMODULE>(&__ImageBase), reinterpret_cast<void*>(gameBaseAddr() + rva), mine, games, nullptr, 0);
        return g_hooks[i] != 0;
    };
    // store_order first: the other two use it.
    if (hook(0, adr::store_order, reinterpret_cast<void*>(&hkOrder), reinterpret_cast<void**>(&g_order)) &&
        hook(1, adr::store_orders, reinterpret_cast<void*>(&hkOrders), reinterpret_cast<void**>(&g_orders)) &&
        hook(2, adr::store_read, reinterpret_cast<void*>(&hkRead), reinterpret_cast<void**>(&g_read))) return true;
    if (why) *why = "ViceHook could not hook the game's reading of textures (ViceHook.log says why)";
    return false;
}

int storeSwapAdd(uint64_t offset, uint32_t stored, std::vector<char> bytes) {
    if (bytes.empty() || bytes.size() > store::kPlainMost) return 0;
    auto s = std::make_shared<Swap>();
    s->stored = stored;
    s->bytes = new std::vector<char>(std::move(bytes));
    std::unique_lock<std::shared_mutex> lock(g_lock);
    s->id = g_nextId++;
    g_swaps.emplace(offset, s);
    ++g_count;
    return s->id;
}

void storeSwapRemove(int id) {
    const std::vector<char>* bytes = nullptr;
    {
        std::unique_lock<std::shared_mutex> lock(g_lock);
        for (auto i = g_swaps.begin(); i != g_swaps.end(); ++i) if (i->second->id == id) { bytes = i->second->bytes; g_swaps.erase(i); --g_count; break; }
    }
    std::lock_guard<std::mutex> lock(g_gone);
    if (bytes) g_left.push_back({nowMs(), bytes});
    while (!g_left.empty() && nowMs() - g_left.front().first > 60000) { delete g_left.front().second; g_left.erase(g_left.begin()); }
}

int storeSwapReads(int id) {
    std::shared_lock<std::shared_mutex> lock(g_lock);
    for (const auto& s : g_swaps) if (s.second->id == id) return s.second->reads;
    return 0;
}

}  // namespace ks
