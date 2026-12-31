// Auteur - The player's phone: a message of one's own in the game's Messages, a call, a screen of one's own.
// What the phone is made of, and what of it is proven, is in docs/phone.md. The short of it:
//   - A message is a key of the game's own table of texts. It says who sends it, its thread, its text label and its
//     answers; no message can be made that is not in the table. So an own message is one of the game's that this story has
//     not sent yet, given to the phone by the game's own service for messages, with the text of its label changed.
//   - A call is a recorded conversation that the game's own manager of calls plays. An own call takes one of those.
//   - The screen is a picture of 512 x 1024 that ViceHook can draw on.
// The messages are in the save. So the saves wait while an own message is on the phone, and the tables are put back as they
// were before the first one: the messages, whether they were read, and the order of the threads.
#pragma warning(push)
#pragma warning(disable : 4458)
#include "engine/script_vm.h"
#pragma warning(pop)

#include <functional>
#include <map>
#include <set>

namespace ks {
using namespace vm;
namespace {

constexpr const char* kProvider = "engine.phone";

constexpr uint64_t kNatMessage = 0x85CF5CC01E0013D5ull;       // _GET_TEXT_MESSAGE_DATA(key, &found) -> record
constexpr uint64_t kNatAnswer = 0xB33E8AB4585E4033ull;        // _GET_MESSAGE_FOR_CHARACTER(key, character, 1..3) -> key or -1
constexpr uint64_t kNatPeople = 0xE6730FDAA0BDEE03ull;        // _GET_TEXT_MESSAGE_THREAD_PARTICIPANTS(thread) -> {pointer, count}
constexpr uint64_t kNatContactName = 0x45651669594B90BAull;   // _GET_PERSCHAR_NAME(contact) -> text label (_GET_PERSCHAR_DISPLAY_NAME gives the picture)
constexpr uint64_t kNatPlayer = 0x26A8372BB81C7A4Full;        // GET_PLAYER_INDEX() -> int
constexpr uint64_t kNatTalking = 0xD099E30AE1338986ull;       // IS_SCRIPTED_CONVERSATION_PLAYING(conversation) -> bool
constexpr uint64_t kNatStopTalk = 0xACBAA14528621104ull;      // STOP_SCRIPTED_CONVERSATION(conversation, false, false)
constexpr uint64_t kNatCharacter = 0x6BB683FC651CCE47ull;     // VI_GET_PLAYER_CHARACTER_HASH(player) -> int

// The service that keeps the messages (in the shared program) and the manager of calls (in gamemodes), by the identity of
// their classes; their functions by their places in the program's code, which are the decompiler's func_ names.
constexpr uint64_t kServiceId = 0x8AA3A8529A0B53B0ull, kCallsId = 0x60ECDD69FF648E68ull;
constexpr uint32_t kAdd = 0x6E57ED, kRemove = 0x32271C;
constexpr uint32_t kQueueCall = 0x1EF2FE, kCallDo = 0x09BA4E;
constexpr uint32_t kSvcStore = 0x18, kSvcThreads = 0x20, kStoreCells = 0x10, kStoreOrder = 0x18;
constexpr uint32_t kArrLength = 0x08, kArrItem = 0x10, kArrData = 0x28;
constexpr uint32_t kKindText = 0x00100000, kUnread = 4096;
constexpr uint32_t kHasAnswers = 8, kSystemLine = 16, kAttachment = 0xFFE00000;

struct Record {
    uint32_t w[11] = {};
    uint32_t key() const { return w[2]; }
    uint32_t thread() const { return w[3]; }
    uint32_t label() const { return w[4]; }
    uint32_t sender() const { return w[5]; }
    uint32_t flags() const { return w[10]; }
};

uint64_t recordAt(uint32_t key) {
    uint64_t found = 0, out[16] = {};
    const uint64_t a[2] = {key, reinterpret_cast<uint64_t>(&found)};
    return key && !rawCall(kNatMessage, a, 2, out) && uint32_t(found) ? out[0] : 0;
}
bool messageOf(uint32_t key, Record& r) { const uint64_t p = recordAt(key); return p && readMem(p, &r, sizeof r) && r.key() == key; }
uint32_t answerOf(uint32_t key, uint32_t who, int n) {
    int64_t v = -1;
    const uint64_t a[3] = {key, who, uint64_t(n)};
    return callInt(kNatAnswer, a, 3, &v) && int32_t(v) != -1 ? uint32_t(v) : 0;
}
uint32_t nameLabel(uint32_t contact) {
    int64_t l = 0;
    const uint64_t a[1] = {contact};
    return callInt(kNatContactName, a, 1, &l) ? uint32_t(l) : 0;
}
uint32_t playerCharacter() {
    int64_t player = 0, who = 0;
    if (!callInt(kNatPlayer, nullptr, 0, &player)) return 0;
    const uint64_t a[1] = {uint64_t(player)};
    return callInt(kNatCharacter, a, 1, &who) ? uint32_t(who) : 0;
}
std::string labelText(uint32_t key) {
    char b[1024] = "";
    if (auto f = hook<int (*)(uint32_t, char*, int)>("textLabelGet"); f && key) guarded([&] { f(key, b, sizeof b); });
    return b;
}
bool labelSet(uint32_t key, const std::string& text) {
    auto f = hook<BOOL (*)(uint32_t, const char*)>("textLabelSet");
    BOOL ok = FALSE;
    return f && key && !guarded([&] { ok = f(key, text.c_str()); }) && ok && labelText(key) == text;
}
void labelClear(uint32_t key) { if (auto f = hook<void (*)(uint32_t)>("textLabelClear"); f && key) guarded([&] { f(key); }); }
bool keyOf(const Json* v, uint32_t& out) {
    if (!v) return false;
    if (v->isNum()) { out = uint32_t(int64_t(v->n)); return out != 0; }
    if (!v->isStr() || v->s.empty()) return false;
    uint64_t c = 0;
    if (v->s.size() > 2 && v->s[0] == '0' && (v->s[1] | 32) == 'x') {
        if (!parseCell(v->s, c) || c > 0xFFFFFFFFull) return false;
        out = uint32_t(c);
        return out != 0;
    }
    out = joaat(v->s.c_str());
    return true;
}

// ---- The two objects --------------------------------------------------------------------------
bool isClass(uint64_t obj, uint64_t id) { return isObject(obj) && q64(recordOf(obj) + kRecIdentity) == id; }
uint64_t classIn(uint64_t prog, uint64_t id) {
    for (uint32_t i = 0; prog && i < 40000; ++i) {
        const uint64_t r = typeRecord(prog, i);
        if (!r || q64(r + kRecProgram) != prog || q32(r + kRecIndex) != i) return 0;
        if (q64(r + kRecIdentity) == id) return r;
    }
    return 0;
}
// The two programs as this frame's script thread imports them. ViceHook's frame can run in another script than the story's,
// and only there do the calls find the state they work on: false means try again in the next frame.
struct Here { uint64_t thread = 0, lib = 0, modes = 0; bool ok() const { return thread && lib && modes; } };
Here here() {
    Here h;
    h.thread = scriptThread();
    if (const uint64_t root = h.thread ? q64(h.thread + kThreadRoot) : 0) h.lib = importedBy(root, kLib), h.modes = importedBy(root, kGamemodes);
    return h;
}
struct Parts { uint64_t service = 0, calls = 0; double ms = 0; std::string why; };
const Parts& parts(const Here& h) {
    static Parts p;
    static double next = 0;
    if (isClass(p.service, kServiceId) && isClass(p.calls, kCallsId)) return p;
    if (realMs() < next) return p;
    next = realMs() + 3000;  // a look through the script's memory takes a tenth of a second
    p = {};
    const double began = realMs();
    const Heap heap = storyRunner();
    if (!heap.runner) { p.why = heap.why; return p; }
    const uint64_t service = classIn(h.lib, kServiceId), calls = classIn(h.modes, kCallsId);
    scanBoth(heap.runner, [&](uint64_t at, uint64_t v) {
        v &= kHeaderMask;
        if (service && v == service && !p.service && isObject(q64(at + kSvcStore))) p.service = at;
        if (calls && v == calls && !p.calls && isObject(q64(at + 8))) p.calls = at;
    });
    p.ms = realMs() - began;
    if (!p.service) p.why = service ? "the game's service for messages is not in the script's memory: is a story loaded?" : "this build's scripts have no such service for messages";
    return p;
}

// One of the game's functions, in this frame's script thread. "" or why not.
std::string callGame(uint32_t program, uint32_t place, std::initializer_list<uint64_t> args, uint64_t* out = nullptr) {
    auto f = hook<BOOL (*)(uint32_t, uint32_t, const uint64_t*, int, uint64_t*, int)>("scriptFunctionCall");
    if (!f) return "this ViceHook cannot call the game's script functions";
    uint64_t ret[2] = {};
    BOOL ok = FALSE;
    if (guarded([&] { ok = f(program, place, args.begin(), int(args.size()), ret, 1); }) || !ok)
        return "the game's function " + hex32(place) + " could not be called (ViceHook.log says why)";
    if (out) *out = ret[0];
    return "";
}

// ---- The game's table of messages --------------------------------------------------------------
// The native finds one record by its key in a hash table of groups: 16 bytes of tags, then 14 records of 64 bytes. No native
// lists them, so the groups next to a known one are walked, and a record counts only when the native, asked for its key,
// gives this very address.
constexpr int64_t kGroup = 0x390, kSlot = 64, kGroupHead = 16, kPerGroup = 14;
int recordsIn(uint64_t group, std::vector<Record>* out) {
    int n = 0;
    Record r;
    for (int64_t j = 0; j < kPerGroup; ++j) {
        const uint64_t at = group + kGroupHead + j * kSlot;
        if (!readMem(at, &r, sizeof r) || !r.key() || !r.thread() || recordAt(r.key()) != at) continue;
        ++n;
        if (out) out->push_back(r);
    }
    return n;
}
const std::vector<Record>& table(uint32_t known) {
    static std::vector<Record> all;
    const uint64_t p = all.empty() ? recordAt(known) : 0;
    if (!p) return all;
    int best = 0;
    uint64_t group = 0;
    for (int64_t i = 0; i < kPerGroup; ++i) {
        const uint64_t g = p - kGroupHead - i * kSlot;
        int n = 0;
        for (int64_t k = -2; k <= 2; ++k) n += recordsIn(g + k * kGroup, nullptr);
        if (n > best) best = n, group = g;
    }
    for (int way = -1; group && way <= 1; way += 2)
        for (int64_t k = way < 0 ? -1 : 0, empty = 0; empty < 4 && std::abs(k) < 8192; k += way) empty = recordsIn(group + k * kGroup, &all) ? 0 : empty + 1;
    return all;
}
std::vector<uint32_t> peopleOf(uint32_t thread) {
    uint64_t out[16] = {};
    const uint64_t a[1] = {thread};
    std::vector<uint32_t> v;
    if (rawCall(kNatPeople, a, 1, out) || !out[0]) return v;
    v.resize(std::min<uint32_t>(uint32_t(out[1]), 16));
    if (!v.empty() && !readMem(out[0], v.data(), v.size() * 4)) v.clear();
    return v;
}

// ---- What the save has of the phone ------------------------------------------------------------
struct Array {
    uint64_t at = 0;
    std::vector<uint32_t> w;
    bool read(uint64_t arr, uint32_t item) {
        const uint32_t n = q32(arr + kArrLength);
        if (!arr || q32(arr + kArrItem) != item || !n || n > 65536) return false;
        at = arr;
        w.resize(size_t(n) * item / 4);
        return readMem(arr + kArrData, w.data(), w.size() * 4);
    }
    void put(uint64_t arr) const { guarded([&] { std::memcpy(reinterpret_cast<void*>(arr + kArrData), w.data(), w.size() * 4); }); }
};
struct List { uint64_t at = 0; std::vector<uint32_t> w; };
struct Saved {
    Array cells, order;             // {key, flags} of every message; the threads, newest first
    std::map<uint32_t, List> phones;  // each phone's threads, newest first, by its SIM
    size_t slot(uint32_t key) const { for (size_t i = 0; i + 1 < cells.w.size(); i += 2) if (cells.w[i] == key) return i; return SIZE_MAX; }
    bool has(uint32_t key) const { return slot(key) != SIZE_MAX; }
    int flags(uint32_t key) const { const size_t i = slot(key); return i == SIZE_MAX ? -1 : int(cells.w[i + 1] & 0x7FFFFFFF); }
    uint32_t any() const { for (size_t i = 0; i + 1 < cells.w.size(); i += 2) if (cells.w[i]) return cells.w[i]; return 0; }
    bool sameKeys(const Saved& o) const {
        if (cells.w.size() != o.cells.w.size()) return false;
        for (size_t i = 0; i < cells.w.size(); i += 2) if (cells.w[i] != o.cells.w[i]) return false;
        return true;
    }
    uint64_t sum() const {
        uint64_t s = 14695981039346656037ull;
        const auto add = [&](const std::vector<uint32_t>& v) { for (const uint32_t x : v) s = (s ^ x) * 1099511628211ull; };
        add(cells.w);
        add(order.w);
        for (const auto& p : phones) add(p.second.w);
        return s;
    }
};
bool savedRead(uint64_t service, Saved& s) {
    const uint64_t store = q64(service + kSvcStore), phones = q64(q64(service + kSvcThreads) + 8);
    if (!s.cells.read(q64(store + kStoreCells), 8) || !s.order.read(q64(store + kStoreOrder), 4)) return false;
    // A dictionary: +0x10 entries, +0x18 how many; an entry {i32 hash (< 0 free), i32 next, u32 key, pad, u64 list}.
    const uint64_t arr = q64(phones + 0x10);
    const uint32_t n = q32(phones + 0x18), size = q32(arr + kArrItem);
    for (uint32_t i = 0; arr && size == 24 && i < n && i < 64; ++i) {
        const uint64_t e = arr + kArrData + uint64_t(size) * i;
        List l;
        l.at = int32_t(q32(e)) >= 0 ? q64(e + 16) : 0;
        if (!isObject(l.at)) continue;
        const uint64_t items = q64(l.at + 8);
        l.w.resize(std::min<uint32_t>(q32(l.at + 0x10), 4096));
        if (l.w.size() > q32(items + kArrLength) || q32(items + kArrItem) != 4 || (!l.w.empty() && !readMem(items + kArrData, l.w.data(), l.w.size() * 4))) return false;
        s.phones[q32(e + 8)] = std::move(l);
    }
    return true;
}
bool sameSet(std::vector<uint32_t> a, std::vector<uint32_t> b) { std::sort(a.begin(), a.end()); std::sort(b.begin(), b.end()); return a == b; }

// ---- One's own messages ------------------------------------------------------------------------
struct Own { uint32_t key = 0, thread = 0, sender = 0; std::string text; std::vector<uint32_t> labels, answers; double until = 0; };
std::vector<Own> g_own;
Saved g_before;  // the tables before the first of them
constexpr DWORD kHoldMs = 5000;

// ViceHook lets the saves go by itself a while after the last word from here, so this is said in every frame.
bool holdSaves() {
    auto f = hook<uint32_t (*)(DWORD)>("holdGameSaves");
    uint32_t bits = ~0u;
    if (!f || guarded([&] { bits = f(kHoldMs); }) || bits == ~0u) return false;
    if (auto g = hook<BOOL (*)(DWORD, const char*)>("holdPauseSave")) guarded([&] { g(kHoldMs, "Not saved: a message of a script is on the phone"); });
    return true;
}
void forget(size_t i) { for (const uint32_t l : g_own[i].labels) labelClear(l); g_own.erase(g_own.begin() + ptrdiff_t(i)); }

// Takes KEY off, or with 0 all of them, and puts the tables back once none is left. "" or why one is still there; LEFT says
// what is not as it was.
std::string takeOff(const Here& h, uint32_t key, std::string& left) {
    if (g_own.empty()) return "";
    std::string why;
    const uint64_t service = parts(h).service;
    if (!service) return "the phone's messages cannot be reached now";
    Saved now;
    for (size_t i = g_own.size(); i-- > 0;) {
        const Own o = g_own[i];
        if (key && o.key != key) continue;
        std::vector<uint32_t> keys = o.answers;  // the answer the player gave is a message too
        keys.push_back(o.key);
        for (const uint32_t k : keys)
            if (now = {}, savedRead(service, now) && now.has(k) && !g_before.has(k))
                if (const std::string w = callGame(kLib, kRemove, {service, k}); !w.empty()) why = w;
        now = {};
        if (!savedRead(service, now) || now.has(o.key)) { if (why.empty()) why = "the message is still on the phone"; continue; }
        forget(i);
    }
    now = {};
    if (!g_own.empty() || !savedRead(service, now)) return why;
    if (!now.sameKeys(g_before)) { left = "the game itself sent or took messages meanwhile, or another save was loaded: the phone stays as that left it"; return why; }
    // The same messages at the same places: whether they were read, and which thread came first, go back as well.
    g_before.cells.put(now.cells.at);
    g_before.order.put(now.order.at);
    for (const auto& [sim, was] : g_before.phones) {
        const auto is = now.phones.find(sim);
        if (is == now.phones.end() || !sameSet(is->second.w, was.w)) { left = "a phone's list of threads is not what it was"; continue; }
        const uint64_t at = q64(is->second.at + 8) + kArrData;
        if (!was.w.empty()) guarded([&] { std::memcpy(reinterpret_cast<void*>(at), was.w.data(), was.w.size() * 4); });
    }
    now = {};
    if (left.empty() && (!savedRead(service, now) || now.sum() != g_before.sum())) left = "the phone's tables did not take what they held before";
    return why;
}

// ---- Operations ---------------------------------------------------------------------------------
bool available(std::string* why) {
    if (simAdapter()) { if (why) *why = "the simulator has no phone"; return false; }
    if (gameBuild() != 1794606036) { if (why) *why = "the places in the phone's scripts are known for build 1794606036 only"; return false; }
    return buildHas(GamePart::story, why);
}
bool refused(Json& no) {
    std::string why;
    if (available(&why)) return false;
    no = envelope("unsupported", kProvider, "phone", {}, {}, {}, why);
    return true;
}
// ACT in the first frame whose script thread can: at once as a rule.
Json inStory(const std::string& op, int conn, uint64_t gen, std::function<Json(const Here&, const Parts&)> act) {
    const auto attempt = [act](Json& out) {
        const Here h = here();
        if (!h.ok()) return false;
        const Parts& p = parts(h);
        out = p.service ? act(h, p) : envelope("failed", kProvider, "phone", {}, {}, {}, p.why);
        return true;
    };
    Json now;
    if (attempt(now)) return now;
    AsyncOp a;
    a.op = op, a.provider = kProvider, a.target = "phone", a.connId = conn, a.connGen = gen;
    const double until = nowMs() + 3000;
    a.step = [attempt, until](AsyncOp& me, double) {
        Json out;
        if (attempt(out)) return finishOperation(me, std::move(out));
        return nowMs() >= until && finishOperation(me, envelope("timed_out", kProvider, "phone", {}, {}, {}, "the story's script did not run in 3 s: is the game loading or paused?"));
    };
    return Json::object().set("_asyncOpId", operationStart(std::move(a)));
}
Json ownJson(const Own& o, const Saved& s) {
    const int f = s.flags(o.key), choice = f < 0 ? 0 : f & 0xF;
    return Json::object().set("key", hex32(o.key)).set("thread", hex32(o.thread)).set("from", hex32(o.sender)).set("sender", labelText(nameLabel(o.sender))).set("text", o.text)
        .set("onPhone", f >= 0).set("read", f >= 0 && (f & 0xFF000) == 8192).set("answered", choice && (f & 0xFF0) == 64 ? Json(choice) : Json())
        .set("leftS", std::max(0.0, std::floor((o.until - nowMs()) / 1000)));
}

// phone.own: the messages of one's own and what the player did with them. With "inside" also what the calls stand on.
Json opOwn(const Json& req, int conn, uint64_t gen, std::string&) {
    Json no;
    if (refused(no)) return no;
    const bool inside = req.boolean("inside", false);
    return inStory("phone.own", conn, gen, [inside](const Here& h, const Parts& p) {
        Saved s;
        if (!savedRead(p.service, s)) return envelope("failed", kProvider, "phone", {}, {}, {}, "the phone's messages cannot be read");
        Json list = Json::array();
        for (const Own& o : g_own) list.push(ownJson(o, s));
        Json v = Json::object().set("messages", std::move(list)).set("savesWait", !g_own.empty());
        if (inside) {
            int used = 0;
            for (size_t i = 0; i < s.cells.w.size(); i += 2) used += s.cells.w[i] != 0;
            const double t = realMs();
            const size_t all = table(s.any()).size();
            Json code = Json::object();
            for (const uint32_t place : {kAdd, kRemove, kQueueCall, kCallDo}) {
                uint64_t b[3] = {};
                readMem(q64((place == kQueueCall || place == kCallDo ? h.modes : h.lib) + 0xE8) + place, b, sizeof b);
                code.set(hex32(place).c_str(), hex(b[0]) + " " + hex(b[1]) + " " + hex(b[2]));
            }
            int missing = 0;  // messages of the phone that the walk through the table did not come by
            for (size_t i = 0; i < s.cells.w.size(); i += 2) missing += s.cells.w[i] && std::none_of(table(0).begin(), table(0).end(), [&](const Record& r) { return r.key() == s.cells.w[i]; });
            v.set("inside", Json::object().set("service", hex(p.service)).set("calls", hex(p.calls)).set("scanMs", p.ms).set("slots", double(s.cells.w.size() / 2)).set("used", used)
                                .set("phones", double(s.phones.size())).set("sum", hex(s.sum())).set("table", double(all)).set("missing", missing).set("tableMs", realMs() - t).set("code", std::move(code)).set("player", hex32(playerCharacter())));
        }
        return envelope("verified", kProvider, "phone", std::move(v), Json::object().set("method", "the game's own tables of messages"));
    });
}

// The game's message that can stand in: from this contact or thread, to the character who is played, plain, not sent yet, with
// as many answers as asked for. Without a contact: in the newest thread that has one. NAMED: from somebody the phone has a name
// for (a garage that writes once has none).
// Whether this character is in a thread.
bool isIn(uint32_t thread, uint32_t me) { const std::vector<uint32_t> p = peopleOf(thread); return std::find(p.begin(), p.end(), me) != p.end(); }
// Who writes to this character in the game's messages, under the name the phone has for them ("" for none), and how many messages
// are left to stand in: with 0, 1, 2 and 3 answers.
struct Writer { std::string name; int left[4] = {}; };
std::map<uint32_t, Writer> writers(const Saved& s, uint32_t me) {
    std::map<uint32_t, Writer> out;
    std::map<uint32_t, bool> mine;
    for (const Record& r : table(s.any())) {
        if (!r.sender() || r.sender() == me || !r.label() || (r.flags() & (kSystemLine | kAttachment))) continue;
        if (const auto [m, first] = mine.try_emplace(r.thread(), false); first) m->second = isIn(r.thread(), me);
        if (!mine[r.thread()]) continue;
        const auto [w, first] = out.try_emplace(r.sender());
        if (first) w->second.name = labelText(nameLabel(r.sender()));
        if (s.has(r.key()) || labelText(r.label()).empty()) continue;
        int n = 0;
        if (r.flags() & kHasAnswers) for (int i = 1; i <= 3; ++i) n += answerOf(r.key(), me, i) != 0;
        ++w->second.left[n];
    }
    return out;
}
Json opContacts(const Json&, int conn, uint64_t gen, std::string&) {
    Json no;
    if (refused(no)) return no;
    return inStory("phone.contacts", conn, gen, [](const Here&, const Parts& p) {
        Saved s;
        if (!savedRead(p.service, s)) return envelope("failed", kProvider, "phone", {}, {}, {}, "the phone's messages cannot be read");
        Json list = Json::array();
        for (const auto& [contact, w] : writers(s, playerCharacter())) {
            Json left = Json::array();
            for (const int n : w.left) left.push(n);
            list.push(Json::object().set("contact", hex32(contact)).set("name", w.name).set("free", std::move(left)));
        }
        return envelope("verified", kProvider, "phone", Json::object().set("contacts", std::move(list)), Json::object().set("method", "the game's own table of messages"));
    });
}
struct Pick { Record rec; std::vector<uint32_t> answers; };
bool pick(const Saved& s, uint32_t from, bool named, size_t answers, uint32_t me, Pick& out, size_t& ofContact) {
    std::set<uint32_t> sent;
    for (size_t i = 0; i < s.cells.w.size(); i += 2) sent.insert(s.cells.w[i]);
    std::map<uint32_t, size_t> place;
    for (size_t i = 0; i < s.order.w.size(); ++i) if (s.order.w[i]) place.emplace(s.order.w[i], i);
    std::map<uint32_t, bool> mine;  // the threads this character is in
    size_t best = SIZE_MAX;
    ofContact = 0;
    for (const Record& r : table(s.any())) {
        if (from && r.sender() != from && r.thread() != from) continue;
        if (!r.sender() || r.sender() == me || !r.label() || (r.flags() & (kSystemLine | kAttachment))) continue;
        const auto [m, first] = mine.try_emplace(r.thread(), false);
        if (first) m->second = isIn(r.thread(), me);
        if (!m->second) continue;
        ++ofContact;
        const auto at = place.find(r.thread());
        const size_t rank = at == place.end() ? 1000 : at->second;
        if (rank >= best || sent.count(r.key()) || bool(r.flags() & kHasAnswers) != (answers > 0) || labelText(r.label()).empty() || (named && labelText(nameLabel(r.sender())).empty())) continue;
        Pick p{r, {}};
        for (int n = 1; n <= 3; ++n) if (const uint32_t a = answerOf(r.key(), me, n)) p.answers.push_back(a);
        if (p.answers.size() == answers) best = rank, out = p;
    }
    return best != SIZE_MAX;
}

Json opMessage(const Json& req, int conn, uint64_t gen, std::string& err) {
    Json no;
    if (refused(no)) return no;
    const std::string text = req.str("text"), name = req.str("name");
    std::vector<std::string> answers;
    if (const Json* a = req.get("answers"); a && a->isArr()) for (const Json& x : a->a) answers.push_back(x.isStr() ? x.s : "");
    if (text.empty() || text.size() > 511) { err = "phone.message: text is 1 to 511 bytes"; return {}; }
    if (answers.size() > 3) { err = "phone.message: at most 3 answers"; return {}; }
    for (const std::string& a : answers) if (a.empty() || a.size() > 511) { err = "phone.message: an answer is 1 to 511 bytes"; return {}; }
    uint32_t from = 0, key = 0;
    const std::string called = lowerStr(req.str("from"));
    if (req.has("from") && !keyOf(req.get("from"), from)) { err = "phone.message: from is a contact's name or hash"; return {}; }
    if (req.has("key") && !keyOf(req.get("key"), key)) { err = "phone.message: key is a message's hash"; return {}; }
    const double ms = std::clamp(req.num("seconds", 600), 5.0, 3600.0) * 1000;
    const bool notify = !req.boolean("quiet", false);
    return inStory("phone.message", conn, gen, [=](const Here& h, const Parts& p) {
        const auto fail = [](const std::string& why, const char* state = "failed") { return envelope(state, kProvider, "message", {}, {}, {}, why); };
        Saved s;
        if (!savedRead(p.service, s)) return fail("the phone's messages cannot be read");
        const uint32_t me = playerCharacter();
        uint32_t whom = from;  // by the name on the phone, or else by the game's own name or hash
        if (!called.empty()) for (const auto& [contact, w] : writers(s, me)) if (lowerStr(w.name) == called) whom = contact;
        Pick d;
        size_t ofContact = 0;
        if (key) {
            if (!messageOf(key, d.rec)) return fail("the game has no message of that key");
            for (int n = 1; n <= 3; ++n) if (const uint32_t a = answerOf(key, me, n)) d.answers.push_back(a);
        } else if (!pick(s, whom, !whom || !name.empty(), answers.size(), me, d, ofContact)) {
            if (from && !ofContact) return fail("no message of the game's comes from that contact to the character you play: phone.contacts() lists who does");
            return fail("the game has no unsent message with " + std::to_string(answers.size()) + " answers left that could stand in" + (from ? " from this contact: take another one and give the name you want with name" : ""));
        }
        if (s.has(d.rec.key())) return fail("that message is on the phone already");
        if (!holdSaves()) return fail("the game's saves can't be made to wait, so the message would go into the save: nothing was done", "refused");
        if (g_own.empty()) g_before = s;
        Own o;
        o.key = d.rec.key(), o.thread = d.rec.thread(), o.sender = d.rec.sender(), o.text = text, o.until = nowMs() + ms, o.answers = d.answers;
        const auto label = [&](uint32_t l, const std::string& t) { if (!labelSet(l, t)) return false; o.labels.push_back(l); return true; };
        bool ok = label(d.rec.label(), text);
        for (size_t i = 0; ok && i < answers.size() && i < d.answers.size(); ++i) { Record a; ok = messageOf(d.answers[i], a) && label(a.label(), answers[i]); }
        if (ok && !name.empty()) ok = label(nameLabel(o.sender), name);
        g_own.push_back(o);
        if (!ok) { forget(g_own.size() - 1); return fail("the game's label did not take the text"); }
        // A struct of 20 bytes in three cells: {key, kind}, {state, has answers, tell the player, 0}, {0}.
        const std::string why = callGame(kLib, kAdd, {p.service, uint64_t(o.key) | uint64_t(kKindText) << 32, uint64_t(kUnread) | uint64_t(!d.answers.empty()) << 32 | uint64_t(notify) << 40, 0});
        Saved now;
        if (savedRead(p.service, now) && now.has(o.key)) return envelope("verified", kProvider, "message", ownJson(o, now), Json::object().set("method", "read back from the game's own table of messages"));
        std::string left;
        takeOff(h, o.key, left);
        return fail(why.empty() ? "the game took the message, but it is not on the phone" : why);
    });
}

Json opClear(const Json& req, int conn, uint64_t gen, std::string& err) {
    Json no;
    if (refused(no)) return no;
    uint32_t key = 0;
    if (req.has("key") && !keyOf(req.get("key"), key)) { err = "phone.clear: key is what phone.message gave"; return {}; }
    return inStory("phone.clear", conn, gen, [key](const Here& h, const Parts&) {
        const size_t had = g_own.size();
        std::string left;
        const std::string why = takeOff(h, key, left);
        return envelope(!why.empty() ? "failed" : left.empty() ? "verified" : "partial", kProvider, "phone",
                        Json::object().set("taken", double(had - g_own.size())).set("left", double(g_own.size())).set("asBefore", why.empty() && left.empty() && g_own.empty()),
                        Json::object().set("method", "the tables of messages and threads, compared with those before the first message"), {}, why.empty() ? left : why);
    });
}

// ---- A call --------------------------------------------------------------------------------------
Json callJson() {
    auto f = hook<int (*)(VhPhoneCall*)>("phoneCall");
    VhPhoneCall c{};
    int on = -1;
    if (f) guarded([&] { on = f(&c); });
    static const char* const states[] = {"none", "ringing", "dialing", "talking", "ended"};
    static const char* const ends[] = {"", "heard to the end", "not answered", "hung up"};
    return Json::object().set("on", on < 0 ? Json() : Json(on == 1)).set("call", c.state >= 0 && c.state < 5 ? states[c.state] : "?").set("contact", c.contact ? Json(hex32(c.contact)) : Json())
        .set("conversation", c.conversation ? Json(hex32(c.conversation)) : Json()).set("ended", c.end > 0 && c.end < 4 ? Json(ends[c.end]) : Json()).set("handle", c.handle).set("phase", c.phase).set("flags", double(c.flags));
}
// A call whose recorded words are not wanted: with these two flags the game waits, once they are over, for as long as it takes
// for a reply, and the line stays open. So the recording is stopped the moment it starts.
constexpr uint32_t kAsksReply = 1, kWaitsForReply = 2048;
uint32_t g_callName = 0;  // the label that has another name for the caller, until the call is over
int g_callHandle = 0;         // of that call: the one before it can still be read as ended
uint32_t g_silent = 0;  // the conversation to stop
double g_silentUntil = 0;
void silence() {
    bool on = false;
    const uint64_t a[3] = {g_silent, 0, 0};
    if (nowMs() >= g_silentUntil) g_silent = 0;
    else if (callBool(kNatTalking, a, 1, &on) && on && callVoid(kNatStopTalk, a, 3)) g_silent = 0;
}
void callNameOver() {
    static double next = 0;
    if (nowMs() < next) return;
    next = nowMs() + 1000;
    const Json c = callJson();
    if ((int(c.num("handle", 0)) == g_callHandle && c.str("call") == "ended") || (nowMs() > g_silentUntil && !c.boolean("on", false))) labelClear(g_callName), g_callName = 0;
}
Json opCall(const Json& req, int conn, uint64_t gen, std::string& err) {
    Json no;
    if (refused(no)) return no;
    const std::string act = req.str("do", "state");
    if (act != "state" && act != "ring" && act != "answer" && act != "hangup" && act != "skip") { err = "phone.call: do is state, ring, answer, hangup or skip"; return {}; }
    uint32_t contact = 0, conversation = 0, set = 0, speaker = 0;
    if (act == "ring" && !(keyOf(req.get("contact"), contact) && keyOf(req.get("conversation"), conversation) && keyOf(req.get("set"), set) && keyOf(req.get("speaker"), speaker))) {
        err = "phone.call: ring needs contact, conversation, set and speaker";
        return {};
    }
    const std::string name = req.str("name");
    const bool silent = req.boolean("silent", false);
    const uint32_t flags = uint32_t(req.num("flags", 0)) | (silent ? kAsksReply | kWaitsForReply : 0);
    return inStory("phone.call", conn, gen, [=](const Here&, const Parts& p) {
        if (act == "state") return envelope("verified", kProvider, "call", callJson(), Json::object().set("method", "the game's own record of the call"));
        if (!p.calls) return envelope("failed", kProvider, "call", {}, {}, {}, "the game's manager of calls is not in the script's memory");
        uint64_t r = 0;
        if (act == "ring" && !name.empty()) {
            const uint32_t l = nameLabel(contact);
            if (!l || !labelSet(l, name)) return envelope("failed", kProvider, "call", {}, {}, {}, "the phone has no name for that contact that could be changed");
            g_callName = l;
        }
        const std::string why = act == "ring" ? callGame(kGamemodes, kQueueCall, {p.calls, conversation, set, contact, speaker, flags, 0, 0, 0}, &r)
                                              : callGame(kGamemodes, kCallDo, {p.calls, act == "answer" ? 0ull : act == "hangup" ? 1ull : 5ull}, &r);
        const bool ok = why.empty() && uint32_t(r) != 0;
        if (act == "ring") g_callHandle = int(r), g_silent = ok && silent ? conversation : 0, g_silentUntil = nowMs() + 120000;
        return envelope(ok ? "dispatched" : "failed", kProvider, "call", callJson().set("asked", act).set("queued", act == "ring" ? Json(double(int32_t(r))) : Json()), {}, {},
                        ok ? "" : why.empty() ? "there is no call that takes this" : why);
    });
}

// ---- A screen of one's own ------------------------------------------------------------------------
int g_layer = 0, g_screenConn = -1;
uint64_t g_screenGen = 0;
void screenOff() {
    // The answer is looked at on purpose: as the last statement of a function the call could become a jump, and ViceHook
    // would not see whose layer it is.
    volatile BOOL off = FALSE;
    if (auto f = hook<BOOL (*)(int)>("phoneScreenShow")) guarded([&] { off = f(0); });
    if (auto f = hook<void (*)(int)>("layerFree"); f && g_layer > 0) guarded([&] { f(g_layer); });
    g_layer = 0, g_screenConn = -1;
}
bool screenOpen() {
    BOOL on = FALSE;
    if (auto f = hook<BOOL (*)()>("phoneScreenOpen")) guarded([&] { on = f(); });
    return on != FALSE;
}
uint32_t colourOf(const Json& j, uint32_t other) { const Json* c = j.get("rgba"); return c && c->isNum() ? uint32_t(int64_t(c->n)) : other; }
Json opScreen(const Json& req, int conn, uint64_t gen, std::string& err) {
    if (simAdapter()) return envelope("unsupported", kProvider, "screen", {}, {}, {}, "the simulator has no phone");
    // "mine": the end of a script; a screen that was asked to stay is left alone.
    if (req.boolean("off", false)) { if (!req.boolean("mine", false) || g_screenConn == conn) screenOff(); return envelope("dispatched", kProvider, "screen", Json::object().set("shown", false)); }
    const Json* items = req.get("items");
    if (!items) return envelope("verified", kProvider, "screen", Json::object().set("shown", g_layer > 0).set("open", screenOpen()));
    if (!items->isArr() || items->a.empty() || items->a.size() > 500) { err = "phone.screen: items is a list of 1 to 500"; return {}; }
    auto begin = hook<int (*)(int)>("layerBegin");
    auto end = hook<void (*)()>("layerEnd");
    auto show = hook<BOOL (*)(int)>("phoneScreenShow");
    auto rect = hook<void (*)(float, float, float, float, uint32_t)>("drawRect");
    auto text = hook<void (*)(const char*, float, float, float, uint32_t, int)>("drawText");
    auto image = hook<void (*)(int, float, float, float, float, float)>("drawImage");
    auto load = hook<int (*)(const char*)>("createTexture");
    if (!begin || !end || !show || !rect || !text || !image || !load) return envelope("unsupported", kProvider, "screen", {}, {}, {}, "this ViceHook cannot draw on the phone");
    std::vector<int> pictures;
    for (const Json& i : items->a) {
        int t = -1;
        const std::string path = i.str("path");
        if (i.str("kind") == "image") {
            guarded([&] { t = load(path.c_str()); });
            if (t < 0) return envelope("failed", kProvider, "screen", {}, {}, {}, "the picture could not be read: " + path);
        }
        pictures.push_back(t);
    }
    BOOL ok = FALSE;
    const unsigned fault = guarded([&] {
        const int l = begin(g_layer);
        if (l < 1) return;
        g_layer = l;
        for (size_t n = 0; n < items->a.size(); ++n) {
            const Json& i = items->a[n];
            const std::string kind = i.str("kind"), words = i.str("text");
            const float x = float(i.num("x", 0)), y = float(i.num("y", 0)), w = float(i.num("w", 1)), high = float(i.num("h", 1));
            if (kind == "rect") rect(x, y, w, high, colourOf(i, 0x000000FF));
            else if (kind == "image") image(pictures[n], x, y, w, high, float(i.num("opacity", 1)));
            else if (kind == "text") text(words.c_str(), x, y, float(i.num("size", 0.03)), colourOf(i, 0xFFFFFFFF), int(i.num("align", 0)));
        }
        end();
        ok = show(g_layer);
    });
    if (fault || !ok) { screenOff(); return envelope("failed", kProvider, "screen", {}, {}, {}, "the phone's screen cannot be drawn on here (ViceHook.log says why)"); }
    g_screenConn = req.boolean("stay", false) ? -1 : conn, g_screenGen = gen;
    return envelope("dispatched", kProvider, "screen", Json::object().set("shown", true).set("open", screenOpen()).set("items", double(items->a.size())), {}, {}, "drawn over the phone's own screen, seen while the phone is out");
}

// ---- Every frame, a client leaving, unloading ---------------------------------------------------------
void tick(double) {
    if (g_silent) silence();
    if (g_callName) callNameOver();
    if (g_own.empty()) return;
    holdSaves();
    static double next = 0;
    if (nowMs() < next) return;
    next = nowMs() + 500;
    const Here h = here();
    if (!h.ok()) return;
    std::vector<uint32_t> over;
    for (const Own& o : g_own) if (nowMs() >= o.until) over.push_back(o.key);
    std::string left;
    for (const uint32_t k : over) if (!takeOff(h, k, left).empty()) for (Own& o : g_own) if (o.key == k) o.until = nowMs() + 5000;
}
void disconnect(int conn, uint64_t gen) { if (g_layer && g_screenConn == conn && g_screenGen == gen) screenOff(); }
void shutdown() {
    if (g_layer) screenOff();
    if (g_callName) labelClear(g_callName);
    std::string left;
    if (const Here h = here(); !g_own.empty() && h.ok()) takeOff(h, 0, left);
    if (g_own.empty()) return;
    // One could not be taken off and nobody will do it now: what waits is forgotten, and this session makes no save any more.
    if (auto f = hook<void (*)(uint32_t)>("dropHeldSaves")) guarded([&] { f(~0u); });
    if (auto f = hook<uint32_t (*)(DWORD)>("holdGameSaves")) guarded([&] { f(0x7FFFFFFF); });
}

const OpModule kPhone{kProvider, available, {
    {"phone.own", opOwn, "inside?: bool, what the calls stand on", "the game's own tables of messages", true},
    {"phone.message", opMessage, "text; from?: contact; name?: how the contact is called; answers?: 1 to 3 texts; seconds?: 600; quiet?: bool; key?: which of the game's messages stands in", "read back from the game's own table of messages", true},
    {"phone.contacts", opContacts, "", "the game's own table of messages", true},
    {"phone.clear", opClear, "key?: one message, or all", "the tables compared with those before", true},
    {"phone.call", opCall, "do: state | ring | answer | hangup | skip; ring: contact, conversation, set, speaker, name?, flags?, silent?: bool, the line stays open without the recorded words", "none: do: state shows what came of it", true},
    {"phone.screen", opScreen, "items: [{ kind: rect | text | image, x, y, w, h, rgba, text, size, align, path, opacity }] | off: true; stay?: bool", "none: dispatch only"},
}, {tick, disconnect, shutdown}};

}  // namespace
}  // namespace ks
