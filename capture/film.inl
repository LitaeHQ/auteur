// Filming frame by frame, the side that takes the pictures (part of capture.cpp). The addon (addon/src/engine/film.cpp)
// holds the game in the state of one film frame and says so in the block both share (FilmDesk in addon/src/frametap.h).
// Here the game's own frames are watched: the first one that shows that state and has come to rest is kept, and packing
// and writing go on beside it.
//
// Which frame shows a state is not guessed: before the first frame the addon makes the camera cut a few times, and the
// frames are looked at for how many later each cut shows (lag), and for how long the picture goes on changing after it.
#include "../addon/src/frametap.h"

#include <filesystem>
#include <future>

// Game frames a picture is left at least where the wait is not fixed: measured against a wait of 60, it is as near to that
// after 4 as after 16, and not after 2.
constexpr int kFilmLeast = 4;

struct FilmJob { Raw raw; int frame = 0; int waited = 0; bool steady = false; float change = 0; bool confirmed = false; float offM = 0, offDeg = 0; int ticks = 0; };

struct Film {
    int id = 0;
    int64_t take = 0;
    Target t;
    Display disp;
    std::shared_ptr<Cap> cap;
    ComposeOpts co;
    JVal q;
    std::string dir, ext;
    int settle = -1;       // game frames after the first that shows the state; -1: until the picture stands still
    int maxSettle = 24;
    std::atomic<bool> stop{false}, running{true};
    std::thread th;
    std::mutex m;
    std::condition_variable room, work;
    std::deque<FilmJob> queue;
    bool noMore = false;
    // what is known so far (under m)
    int cuts = 0, cutsSeen = 0, cutsApart = 0, settleAfterCut = 0, learned = -1;
    int64_t lag = 0, lagLeast = 0;  // presents from a state to its first picture: the most and the least that was seen
    float floor = 0, cutChange = 0;
    std::vector<float> curve;  // how much the picture changed in each frame after a cut, the worst of the cuts
    int taken = 0, saved = 0, unsteady = 0;
    std::atomic<int> missed{0}, tooSoon{0};  // frames that were gone before they were looked at, or had not come to rest
    int64_t firstAt = 0, lastAt = 0;
    double waitedSum = 0;
    std::string why, lastError;
};
static std::mutex g_filmsLock;
static std::map<int, std::shared_ptr<Film>> g_films;
static int g_filmNext = 1;

// How bright each point of a small copy of the frame is, 0 to 255 in the steps the frame is stored in.
static void filmGlance(const Raw& r, std::vector<float>& out) {
    out.resize(size_t(r.w) * r.h);
    for (int y = 0; y < r.h; ++y) {
        const uint8_t* row = r.px.data() + size_t(y) * r.stride;
        for (int x = 0; x < r.w; ++x) {
            float v;
            if (r.half) {
                const auto* p = reinterpret_cast<const uint16_t*>(row) + size_t(x) * 4;
                // The bits of a half float grow with its value about as its logarithm does: enough to see a change.
                v = (p[1] & 0x8000) ? 0.f : float(p[1]) * (255.f / 0x4400);
            } else if (r.pq) v = float(reinterpret_cast<const uint32_t*>(row)[x] >> 10 & 1023) / 4.f;
            else { const uint8_t* p = row + size_t(x) * 4; v = 0.114f * p[0] + 0.587f * p[1] + 0.299f * p[2]; }
            out[size_t(y) * r.w + x] = v;
        }
    }
}
// How different two of them are where they differ most: the mean of the worst hundredth. A hand that moves changes few
// points, and the mean of the whole picture would not show it.
static float filmChange(const std::vector<float>& a, const std::vector<float>& b, std::vector<float>& d) {
    if (a.size() != b.size() || a.empty()) return 255;
    d.resize(a.size());
    for (size_t i = 0; i < a.size(); ++i) d[i] = std::fabs(a[i] - b[i]);
    const size_t n = std::max<size_t>(1, d.size() / 100);
    std::nth_element(d.begin(), d.begin() + (n - 1), d.end(), std::greater<float>());
    double s = 0;
    for (size_t i = 0; i < n; ++i) s += d[i];
    return float(s / double(n));
}

static std::string filmName(const Film& f, int frame) {
    char b[32];
    snprintf(b, sizeof b, "%05d.%s", frame, f.ext.c_str());
    return b;
}

static void filmPack(std::shared_ptr<Film> f) {
    CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    for (;;) {
        FilmJob j;
        {
            std::unique_lock<std::mutex> l(f->m);
            f->work.wait(l, [&] { return !f->queue.empty() || f->noMore; });
            if (f->queue.empty()) break;
            j = std::move(f->queue.front());
            f->queue.pop_front();
        }
        f->room.notify_all();
        Composed c;
        std::string why;
        std::vector<uint8_t> bytes;
        const int64_t shownAt = j.raw.t, number = j.raw.number;
        const std::string name = filmName(*f, j.frame), path = f->dir + "\\" + name;
        const bool png = f->ext == "png";
        bool ok = compose(*f->cap, f->t.hwnd, Overlays{}, f->co, f->disp, c, why, &j.raw) && encodeImage(c.img, png, int(f->q.num("quality", 92)), bytes, why) &&
                  writeFile(widen(path + ".part"), bytes, why);
        // Under its name only when it is whole: a file that is there is a picture, whatever ended the take.
        if (ok && !MoveFileExW(widen(path + ".part").c_str(), widen(path).c_str(), MOVEFILE_REPLACE_EXISTING)) { ok = false; why = "could not be renamed (" + std::to_string(GetLastError()) + ")"; }
        JOut o;
        o.add("frame", j.frame).add("saved", ok).add("confirmed", j.confirmed).add("steady", j.steady).add("settle", j.waited).add("change", std::round(j.change * 100) / 100.0)
            .add("offMm", std::round(j.offM * 100000) / 100.0).add("offDeg", std::round(j.offDeg * 1000) / 1000.0).add("ticks", j.ticks).add("shown", number).add("clockMs", round1(ms100ns(shownAt)));
        if (ok) o.add("file", name).add("width", c.img.w).add("height", c.img.h).add("bytes", uint64_t(bytes.size()));
        else o.add("error", why);
        const std::string line = o.done() + "\n";
        std::lock_guard<std::mutex> l(f->m);
        // One line a frame, written at once: what a take that is cut off had done is in it.
        const HANDLE h = CreateFileW(widen(f->dir + "\\frames.jsonl").c_str(), FILE_APPEND_DATA, FILE_SHARE_READ, nullptr, OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
        DWORD w = 0;
        if (h != INVALID_HANDLE_VALUE) { WriteFile(h, line.data(), DWORD(line.size()), &w, nullptr); CloseHandle(h); }
        if (w != line.size()) f->lastError = "the list of frames could not be written";
        if (ok) ++f->saved; else f->lastError = "frame " + std::to_string(j.frame) + ": " + why;
    }
    CoUninitialize();
}

static void filmLoop(std::shared_ptr<Film> f) {
    CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_ABOVE_NORMAL);
    const int packers = std::clamp(int(std::thread::hardware_concurrency()) / 4, 2, 6);
    std::vector<std::thread> pack;
    for (int i = 0; i < packers; ++i) pack.emplace_back(filmPack, f);
    FilmDesk& d = *f->cap->filmDesk();
    d.measured = 0;
    d.settle = f->settle;
    d.slack = 1;
    d.busy = 0;
    std::vector<float> now, before, scratch;
    uint64_t index = 0;
    int64_t number = 0;    // the newest frame looked at
    float change = 255;
    std::string why;
    // One new frame of the game: false when none came for a moment.
    const auto next = [&](int ms) {
        if (!f->cap->waitFrame(index, ms)) return false;
        Raw r;
        if (!f->cap->read(r, why, 4, true)) return false;
        index = r.index;
        number = r.number;
        std::swap(now, before);
        filmGlance(r, now);
        change = filmChange(now, before, scratch);
        return true;
    };

    // The addon begins to cut as soon as somebody watches. Whoever has no picture yet does not: the game may first have to
    // make the textures again, and cuts in that time are seen by nobody.
    for (const int64_t until = qpcNow100ns() + 120000000; !f->stop && !f->cap->closedByWindow() && !next(200) && qpcNow100ns() < until;) {}
    if (!index) { std::lock_guard<std::mutex> l(f->m); f->why = "no picture of the game came for 12 s: " + (why.empty() ? f->cap->tapWhy() : why); }
    MemoryBarrier();
    if (index) d.reader = f->take;

    struct Look { int64_t number; float change; };
    std::vector<Look> looks;
    struct Flip { int k; int64_t at, seen; };  // the game frame it was asked for in, and the newest present then
    std::vector<Flip> flips;
    int round = 0;
    const auto measure = [&] {
        std::vector<int64_t> lags;
        std::vector<int> settles;
        std::vector<float> floors, curve;
        float seen = 0, most0 = 0, rest0 = 0;  // of the cuts nobody could see: the largest change, and what stayed after it
        size_t fewest = SIZE_MAX;
        for (size_t k = 0; k < flips.size(); ++k) {
            // Presents and game frames are counted from different starts. Where one stands to the other was noted at each cut.
            const int64_t from = flips[k].seen, to = k + 1 < flips.size() ? flips[k + 1].seen : INT64_MAX;
            std::vector<Look> w;
            for (const Look& l : looks) if (l.number > from && l.number <= to) w.push_back(l);
            fewest = std::min(fewest, w.size());
            if (w.size() < 8) continue;
            size_t top = 0;
            for (size_t i = 1; i < w.size(); ++i) if (w[i].change > w[top].change) top = i;
            std::vector<float> tail;
            for (size_t i = w.size() - 5; i < w.size(); ++i) tail.push_back(w[i].change);
            std::sort(tail.begin(), tail.end());
            const float rest = tail[2];
            if (w[top].change > most0) most0 = w[top].change, rest0 = rest;
            if (w[top].change < rest * 3 + 2) continue;  // a cut nobody can see: a black sky on both sides
            lags.push_back(w[top].number - flips[k].at);
            floors.push_back(tail.back());
            seen = std::max(seen, w[top].change);
            size_t quiet = w.size() - 1;
            while (quiet > top + 1 && w[quiet - 1].change <= rest * 1.5f + 0.5f) --quiet;
            settles.push_back(int(w[quiet].number - w[top].number));
            for (size_t i = top; i < w.size(); ++i) { if (curve.size() <= i - top) curve.push_back(0); curve[i - top] = std::max(curve[i - top], w[i].change); }
        }
        std::lock_guard<std::mutex> l(f->m);
        f->cuts = int(flips.size());
        f->cutsSeen = int(lags.size());
        if (lags.empty()) {
            f->why = fewest < 8 ? "too few pictures of the game came while the camera cut (" + std::to_string(fewest) + " between two cuts)"
                                : "none of the camera's cuts could be seen in the picture: the largest change was " + jnum(round1(most0)) + ", and " + jnum(round1(rest0)) + " went on after it (is it black, a surface of one colour, or another camera's picture?)";
            return false;
        }
        const auto [least, most] = std::minmax_element(lags.begin(), lags.end());
        f->lag = *most;
        f->cutsApart = int(*most - *least);
        // One present sooner than seen is allowed for in any case: a picture of the next frame would look right.
        f->lagLeast = std::min(*least, *most - std::max<int64_t>(1, d.per));
        d.slack = int(*most - f->lagLeast);
        f->floor = floors.empty() ? 1.f : *std::max_element(floors.begin(), floors.end());
        f->settleAfterCut = settles.empty() ? 0 : *std::max_element(settles.begin(), settles.end());
        f->cutChange = seen;
        f->curve = curve;
        return true;
    };

    std::vector<int> waits;
    int64_t done = 0;
    // The first game frame that may be kept of each film frame, and whether it is one.
    const auto take = [&](FilmSlot& slot) {
        const int per = std::max(1, int(d.per)), least = std::min(kFilmLeast, f->maxSettle) * per, longest = f->maxSettle * per;
        const int64_t seq = slot.seq;
        MemoryBarrier();
        const int frame = slot.frame, settle = slot.settle;
        const int64_t since = slot.since;
        const auto until = [&] { const int64_t u = slot.until; return u == kFilmStands ? INT64_MAX : u + f->lagLeast - 1; };
        const auto say = [&](int result) { slot.result = result; MemoryBarrier(); slot.doneSeq = seq; };
        if (seq <= 0 || seq < d.first || slot.doneSeq == seq) return;
        if (number > until()) { ++f->missed; return say(2); }
        const int waited = int(number - since - f->lag);
        if (waited < std::max(0, settle)) return;
        const bool quiet = change <= std::max(f->floor * 1.5f, f->floor + 1.f), steady = waited >= (settle < 0 ? least : 1) && quiet;
        if (settle < 0 && !steady && waited < longest) return;
        // What was enough so far was not for this one: it is shown again until it is.
        if (settle >= 0 && f->settle < 0 && !steady) { if (d.settle < std::min(longest, f->learned + 2)) d.settle = std::max(int(d.settle), settle + 1); ++f->tooSoon; return say(3); }
        FilmJob j;
        if (!f->cap->read(j.raw, why, 0)) return;
        MemoryBarrier();
        if (slot.seq != seq || j.raw.number > until()) { ++f->missed; return say(2); }
        j.frame = frame;
        j.waited = int(j.raw.number - since - f->lag);
        j.steady = steady;
        j.change = change;
        j.confirmed = (slot.flags & 1) != 0;
        j.offM = slot.offM, j.offDeg = slot.offDeg, j.ticks = slot.ticks;
        std::unique_lock<std::mutex> l(f->m);
        // A frame this side is held up at must not be told as taken before there is room for it.
        f->room.wait(l, [&] { return f->queue.size() < size_t(packers) + 3; });
        if (!f->taken) f->firstAt = qpcNow100ns();
        f->lastAt = qpcNow100ns();
        ++f->taken;
        f->unsteady += !steady;
        f->waitedSum += j.waited;
        f->queue.push_back(std::move(j));
        d.busy = f->queue.size() > size_t(packers);
        // The first ones wait until they stand still; what the longest of them needed is enough for the rest. The very
        // first comes after a cut and says nothing about the step from one frame to the next.
        if (f->settle < 0 && settle < 0 && d.settle < 0) {
            if (!steady) f->floor = std::max(f->floor, change);  // it does not get quieter than this here
            if (++done > 1) waits.push_back(waited);
            if (waits.size() >= 6) f->learned = std::min(longest, *std::max_element(waits.begin(), waits.end()));
            if (f->learned >= 0) d.settle = f->learned;
        }
        l.unlock();
        f->work.notify_one();
        say(1);
    };
    while (!f->stop) {
        if (f->cap->closedByWindow()) { std::lock_guard<std::mutex> l(f->m); f->why = "the game ended"; break; }
        const bool fresh = next(200);
        if (d.take != f->take) continue;  // the addon has not begun yet
        const int phase = d.phase;
        if (phase == kFilmOver) break;
        if (phase == kFilmMeasures) {
            if (d.round != round) { round = d.round; looks.clear(); flips.clear(); }
            const int flip = d.flip;
            if (flip > 0 && (flips.empty() || flips.back().k != flip)) flips.push_back({flip, d.flipAt, number - fresh});
            if (fresh) looks.push_back({number, change});
            continue;
        }
        if (phase != kFilmFilms || !round) continue;
        if (d.measured != round) { if (!flips.empty() && measure()) d.measured = round; flips.clear(); }
        if (!fresh || d.measured != round) continue;
        { std::lock_guard<std::mutex> l(f->m); d.busy = f->queue.size() > size_t(packers); }
        FilmSlot* open[kFilmSlots];
        for (int i = 0; i < kFilmSlots; ++i) open[i] = &d.slot[i];
        std::sort(open, open + kFilmSlots, [](FilmSlot* a, FilmSlot* b) { return a->seq < b->seq; });
        for (FilmSlot* s : open) take(*s);
    }
    { std::lock_guard<std::mutex> l(f->m); f->noMore = true; }
    f->work.notify_all();
    for (auto& t : pack) t.join();
    if (d.reader == f->take) d.reader = 0;
    f->cap.reset();
    f->running = false;
    CoUninitialize();
}

static void cmdFilmStart(const JVal& q, JOut& o) {
    JVal own = q;
    own.o["tap"].kind = JVal::Bool;
    own.o["tap"].b = true;
    Prepared p = prepare(own);
    auto f = std::make_shared<Film>();
    f->take = int64_t(q.num("take", 0));
    f->dir = q.str("dir");
    if (!f->take || f->dir.empty()) throw Fail{"filmStart: take and dir"};
    f->t = p.t;
    f->disp = p.disp;
    f->cap = p.cap;
    f->co = composeOpts(q, 7680);
    f->co.overlay = false;
    f->q = q;
    f->ext = q.str("format", "jpeg") == "png" ? "png" : "jpg";
    f->settle = std::clamp(int(q.num("settle", -1)), -1, 240);
    f->maxSettle = std::clamp(int(q.num("maxSettle", 24)), 1, 240);
    int w = 0, h = 0;
    f->cap->size(w, h);
    {
        std::lock_guard<std::mutex> l(g_filmsLock);
        for (auto& [id, k] : g_films) if (k->running && k->t.pid == f->t.pid) throw Fail{"take " + std::to_string(k->take) + " is being filmed now: stop it first"};
        while (g_films.size() >= 4 && !g_films.begin()->second->running) { auto& k = g_films.begin()->second; if (k->th.joinable()) k->th.join(); g_films.erase(g_films.begin()); }
        f->id = g_filmNext++;
        g_films[f->id] = f;
        f->th = std::thread(filmLoop, f);
    }
    o.add("film", f->id).add("sourceWidth", w).add("sourceHeight", h);
}

static std::shared_ptr<Film> filmOf(const JVal& q) {
    std::lock_guard<std::mutex> l(g_filmsLock);
    auto it = g_films.find(int(q.num("film", 0)));
    if (it == g_films.end()) throw Fail{"no such film"};
    return it->second;
}
static void filmJson(Film& f, JOut& o) {
    std::lock_guard<std::mutex> l(f.m);
    o.add("film", f.id).add("running", f.running.load()).add("taken", f.taken).add("saved", f.saved).add("unsteady", f.unsteady).add("missed", f.missed.load()).add("tooSoon", f.tooSoon.load()).add("waiting", int(f.queue.size()));
    if (f.taken > 1) o.add("msPerFrame", round1(ms100ns(f.lastAt - f.firstAt) / (f.taken - 1)));
    if (f.taken) o.add("meanSettle", round1(f.waitedSum / f.taken));
    JOut m;
    m.add("cuts", f.cuts).add("cutsSeen", f.cutsSeen).add("lag", double(f.lag)).add("cutsApart", f.cutsApart).add("settle", f.learned).add("settleAfterCut", f.settleAfterCut).add("floor", std::round(f.floor * 100) / 100.0).add("cutChange", round1(f.cutChange));
    std::string c = "[";
    for (size_t i = 0; i < f.curve.size() && i < 40; ++i) c += (i ? "," : "") + jnum(round1(f.curve[i]));
    m.raw("changeAfterCut", c + "]");
    o.raw("measured", m.done());
    if (!f.why.empty()) o.add("why", f.why);
    if (!f.lastError.empty()) o.add("lastError", f.lastError);
}
static void cmdFilmStatus(const JVal& q, JOut& o) { filmJson(*filmOf(q), o); }
// Ends the take here and waits until every picture that was taken is on the disk.
static void cmdFilmStop(const JVal& q, JOut& o) {
    auto f = filmOf(q);
    if (!q.flag("over", false)) f->stop = true;  // over: the addon has said that it is, and the last pictures are let come
    for (const int64_t until = qpcNow100ns() + int64_t(q.num("waitMs", 60000)) * 10000; f->running && qpcNow100ns() < until;) Sleep(5);
    if (f->running) f->stop = true;
    filmJson(*f, o);
}
static void endFilms() {
    std::vector<std::shared_ptr<Film>> all;
    { std::lock_guard<std::mutex> l(g_filmsLock); for (auto& [id, f] : g_films) all.push_back(f); }
    for (auto& f : all) f->stop = true;
    for (auto& f : all) if (f->th.joinable()) f->th.join();
}

static std::vector<std::string> filmFiles(const JVal& q, const char* key) {
    std::vector<std::string> out;
    if (auto v = q.get(key)) for (const JVal& f : v->a) if (f.kind == JVal::Str) out.push_back(f.s);
    if (out.empty()) throw Fail{std::string(key) + ": the pictures, in order"};
    return out;
}
struct FilmPicture { Image img; bool ok = false; std::string why; };
static FilmPicture filmOpen(const std::string& path) {
    CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    FilmPicture p;
    p.ok = decodeImage(widen(path), p.img, p.why);
    CoUninitialize();
    return p;
}

// Numbered pictures to a video: every one is shown for exactly one frame of it. A few are decoded ahead, side by side.
static void cmdFilmVideo(const JVal& q, JOut& o) {
    const int64_t t0 = qpcNow100ns();
    const auto files = filmFiles(q, "files");
    const std::string out = q.str("out");
    const int fps = std::clamp(int(q.num("fps", 30)), 1, 120);
    if (out.empty()) throw Fail{"filmVideo: out, the .mp4 file to write"};
    std::deque<std::future<FilmPicture>> ahead;
    size_t asked = 0;
    Mp4Writer mp4;
    int W = 0, H = 0;
    std::string why;
    const int64_t second = 10000000;
    // The sound of another file (a live take of the same shot) under it, from second 0 of both.
    std::vector<int16_t> pcm;
    if (const std::string sound = q.str("sound"); !sound.empty() && !decodeSound(widen(sound), pcm, why)) throw Fail{sound + ": " + why};
    for (size_t i = 0; i < files.size(); ++i) {
        while (asked < files.size() && ahead.size() < 6) ahead.push_back(std::async(std::launch::async, filmOpen, files[asked++]));
        FilmPicture p = ahead.front().get();
        ahead.pop_front();
        if (!p.ok) throw Fail{files[i] + ": " + p.why};
        if (!i) {
            int w = 0, h = 0;
            fitSize(p.img.w, p.img.h, std::clamp(int(q.num("maxWidth", 3840)), 16, 4096), 0, w, h);
            W = std::max(2, w & ~1), H = std::max(2, h & ~1);
            // More than a recording gets: the pictures are there to be kept.
            mp4.askBitrate = int(std::clamp(q.num("megabits", 0) > 0 ? q.num("megabits", 0) * 1e6 : double(W) * H * fps * 0.2, 2e6, 120e6));
            if (!mp4.open(widen(out), W, H, fps, !pcm.empty(), why)) throw Fail{why};
        }
        Image fit;
        if (p.img.w == W && p.img.h == H) fit = std::move(p.img);
        else scaleBGRA(p.img.px.data(), p.img.w * 4, 0, 0, p.img.w, p.img.h, fit, W, H);
        const int64_t at = int64_t(i) * second / fps;
        if (!mp4.video(fit, at, int64_t(i + 1) * second / fps - at, why)) throw Fail{"frame " + std::to_string(i) + ": " + why};
        if (!pcm.empty()) {  // beside its picture; where the sound is over, silence
            const size_t from = i * size_t(kRate) / size_t(fps), to = (i + 1) * size_t(kRate) / size_t(fps);
            std::vector<int16_t> part((to - from) * kChannels, 0);
            for (size_t k = 0; k < part.size() && from * kChannels + k < pcm.size(); ++k) part[k] = pcm[from * kChannels + k];
            if (!mp4.audio(part.data(), uint32_t(to - from), from, why)) throw Fail{"the sound at frame " + std::to_string(i) + ": " + why};
        }
    }
    if (!mp4.finish(why)) throw Fail{why};
    const Probe pr = probeFile(widen(out));
    o.add("path", out).add("width", W).add("height", H).add("fps", fps).add("pictures", int(files.size())).add("encoder", mp4.encoder).add("bitrate", mp4.bitrate).raw("file", pr.json()).add("ms", round1(ms100ns(qpcNow100ns() - t0)));
}

// Two passes of one shot against each other, picture by picture: the mean difference of the colours (0 to 255), of the
// worst hundredth of a small copy, and the ratio of signal to noise in decibels.
static void cmdFilmCompare(const JVal& q, JOut& o) {
    const auto a = filmFiles(q, "a"), b = filmFiles(q, "b");
    if (a.size() != b.size()) throw Fail{"filmCompare: a and b have the same number of pictures"};
    struct Diff { double mean = 0, psnr = 0; float worst = 0; std::string why; };
    const auto one = [&](size_t i) {
        Diff d;
        FilmPicture x = filmOpen(a[i]), y = filmOpen(b[i]);
        if (!x.ok || !y.ok || x.img.w != y.img.w || x.img.h != y.img.h) { d.why = !x.ok ? x.why : !y.ok ? y.why : "they are not of one size"; return d; }
        double sum = 0, sq = 0;
        for (size_t k = 0; k < x.img.px.size(); ++k) if ((k & 3) != 3) { const double e = double(x.img.px[k]) - y.img.px[k]; sum += std::fabs(e); sq += e * e; }
        const double n = double(x.img.px.size()) * 3 / 4;
        d.mean = sum / n;
        d.psnr = sq > 0 ? 10 * std::log10(255.0 * 255.0 / (sq / n)) : 99;
        Raw r[2];
        std::vector<float> g[2], s;
        const Image* im[2] = {&x.img, &y.img};
        for (int k = 0; k < 2; ++k) {
            Image t;
            scaleBGRA(im[k]->px.data(), im[k]->w * 4, 0, 0, im[k]->w, im[k]->h, t, std::max(1, im[k]->w / 8), std::max(1, im[k]->h / 8));
            r[k].w = t.w, r[k].h = t.h, r[k].stride = t.w * 4, r[k].px = std::move(t.px);
            filmGlance(r[k], g[k]);
        }
        d.worst = filmChange(g[0], g[1], s);
        return d;
    };
    std::string arr = "[";
    std::deque<std::future<Diff>> ahead;
    size_t asked = 0;
    for (size_t i = 0; i < a.size(); ++i) {
        while (asked < a.size() && ahead.size() < 6) ahead.push_back(std::async(std::launch::async, one, asked++));
        const Diff d = ahead.front().get();
        ahead.pop_front();
        JOut e;
        if (!d.why.empty()) e.add("error", d.why);
        else e.add("mean", std::round(d.mean * 100) / 100).add("worst", std::round(d.worst * 100) / 100.0).add("psnr", round1(d.psnr));
        arr += (i ? "," : "") + e.done();
    }
    o.raw("frames", arr + "]");
}

// ---- Joins -------------------------------------------------------------------------------------
// A film whose changed frames were filmed again has places where a picture of one take follows one of another. Whether that can
// be seen is measured: a small copy of every picture is cut into blocks, each block is looked for in the picture before, and
// what matters is what does not go on: more left over than in the steps beside it, a block that goes another way than before
// and after, a part of the picture that becomes brighter at once. A pan or a car that drives has a lot of change and no jump.
constexpr int kJoinW = 480, kJoinBlock = 15, kJoinCells = 6;
struct JoinPlane { int w = 0, h = 0; std::vector<float> px; float at(int x, int y) const { return px[size_t(std::clamp(y, 0, h - 1)) * w + std::clamp(x, 0, w - 1)]; } };
struct JoinPicture { JoinPlane fine, rough; std::string why; };
static JoinPlane joinPlane(const Image& p, int w, int h) {
    JoinPlane out{w, h, std::vector<float>(size_t(w) * h)};
    Image s;
    scaleBGRA(p.px.data(), p.w * 4, 0, 0, p.w, p.h, s, w, h);
    for (size_t i = 0; i < out.px.size(); ++i) out.px[i] = 0.114f * s.px[i * 4] + 0.587f * s.px[i * 4 + 1] + 0.299f * s.px[i * 4 + 2];
    return out;
}
static JoinPicture joinOpen(const std::string& path) {
    JoinPicture r;
    FilmPicture p = filmOpen(path);
    if (!p.ok) { r.why = p.why; return r; }
    const int w = kJoinW, h = std::max(kJoinBlock * 2, int(std::lround(double(p.img.h) * w / p.img.w / kJoinBlock)) * kJoinBlock);
    r.fine = joinPlane(p.img, w, h);
    r.rough = joinPlane(p.img, w / 5, h / 5);
    return r;
}
struct JoinStep { std::vector<float> left, dx, dy, tone; };  // of each block of the later picture; tone: of each part of the picture
static float joinLeft(const JoinPlane& a, const JoinPlane& b, int x0, int y0, int size, int dx, int dy, float most) {
    float s = 0;
    for (int y = y0; y < y0 + size; ++y) {
        for (int x = x0; x < x0 + size; ++x) s += std::fabs(a.at(x + dx, y + dy) - b.px[size_t(y) * b.w + x]);
        if (s > most * size * size) break;
    }
    return s / float(size * size);
}
static JoinStep joinStep(const JoinPicture& a, const JoinPicture& b) {
    JoinStep r;
    const int nx = b.fine.w / kJoinBlock, ny = b.fine.h / kJoinBlock;
    for (int j = 0; j < ny; ++j)
        for (int i = 0; i < nx; ++i) {
            // Far first, on a fifth of the size and with what stands around the block, then near.
            float best = 1e9f;
            int rx = 0, ry = 0;
            for (int dy = -8; dy <= 8; ++dy)
                for (int dx = -8; dx <= 8; ++dx) {
                    const int x = std::clamp(i * 3 - 2, 0, b.rough.w - 7), y = std::clamp(j * 3 - 2, 0, b.rough.h - 7);
                    const float e = joinLeft(a.rough, b.rough, x, y, 7, dx, dy, best) + 0.05f * float(std::abs(dx) + std::abs(dy));
                    if (e < best) best = e, rx = dx, ry = dy;
                }
            float left = 1e9f;
            int mx = 0, my = 0;
            const auto close = [&](int cx, int cy, int by) {
                for (int dy = cy - by; dy <= cy + by; ++dy)
                    for (int dx = cx - by; dx <= cx + by; ++dx) {
                        const float e = joinLeft(a.fine, b.fine, i * kJoinBlock, j * kJoinBlock, kJoinBlock, dx, dy, left) + 0.02f * float(std::abs(dx) + std::abs(dy));
                        if (e < left) left = e, mx = dx, my = dy;
                    }
            };
            close(0, 0, 3);
            if (rx || ry) close(rx * 5, ry * 5, 4);
            r.left.push_back(left);
            r.dx.push_back(float(mx));
            r.dy.push_back(float(my));
        }
    for (int j = 0; j < kJoinCells; ++j)
        for (int i = 0; i < kJoinCells; ++i) {
            double s = 0;
            int n = 0;
            for (int y = b.fine.h * j / kJoinCells; y < b.fine.h * (j + 1) / kJoinCells; ++y)
                for (int x = b.fine.w * i / kJoinCells; x < b.fine.w * (i + 1) / kJoinCells; ++x, ++n) s += b.fine.px[size_t(y) * b.fine.w + x] - a.fine.px[size_t(y) * a.fine.w + x];
            r.tone.push_back(float(s / std::max(1, n)));
        }
    return r;
}
static double joinWorst(std::vector<float> v) {  // the mean of the worst hundredth, six blocks at least
    const size_t n = std::min(v.size(), std::max<size_t>(6, v.size() / 100));
    std::partial_sort(v.begin(), v.begin() + n, v.end(), std::greater<float>());
    double s = 0;
    for (size_t i = 0; i < n; ++i) s += v[i];
    return n ? s / double(n) : 0;
}
// files: pictures in the order they are shown. For each step from one to the next that has a step on both sides: what jumps in it.
static void cmdFilmJumps(const JVal& q, JOut& o) {
    const auto files = filmFiles(q, "files");
    if (files.size() < 4) throw Fail{"filmJumps: four pictures or more"};
    std::vector<JoinPicture> p(files.size());
    const auto each = [](size_t n, auto&& f) {
        std::atomic<size_t> next{0};
        std::vector<std::thread> th;
        for (int k = std::clamp(int(std::thread::hardware_concurrency()) / 2, 2, 12); k > 0; --k) th.emplace_back([&] { for (size_t i; (i = next++) < n;) f(i); });
        for (auto& t : th) t.join();
    };
    each(p.size(), [&](size_t i) { p[i] = joinOpen(files[i]); });
    for (size_t i = 0; i < p.size(); ++i) {
        if (!p[i].why.empty()) throw Fail{files[i] + ": " + p[i].why};
        if (p[i].fine.h != p[0].fine.h) throw Fail{files[i] + " has another shape than the first"};
    }
    std::vector<JoinStep> st(p.size() - 1);
    each(st.size(), [&](size_t i) { st[i] = joinStep(p[i], p[i + 1]); });
    std::string arr = "[";
    for (size_t i = 1; i + 1 < st.size(); ++i) {
        const JoinStep &a = st[i - 1], &b = st[i], &c = st[i + 1];
        std::vector<float> left, way, tone;
        for (size_t k = 0; k < b.left.size(); ++k) {
            left.push_back(std::max(0.f, b.left[k] - std::max(a.left[k], c.left[k])));
            way.push_back(std::hypot(b.dx[k] - (a.dx[k] + c.dx[k]) / 2, b.dy[k] - (a.dy[k] + c.dy[k]) / 2));
        }
        double all = 0;
        for (size_t k = 0; k < b.tone.size(); ++k) { const float d = b.tone[k] - (a.tone[k] + c.tone[k]) / 2; tone.push_back(std::fabs(d)); all += d; }
        JOut e;
        e.add("left", std::round(joinWorst(left) * 100) / 100).add("way", std::round(joinWorst(way) * 100) / 100).add("part", std::round(*std::max_element(tone.begin(), tone.end()) * 100) / 100.0).add("all", std::round(std::fabs(all) / double(tone.size()) * 100) / 100);
        arr += (i > 1 ? "," : "") + e.done();
    }
    o.add("first", 1).raw("steps", arr + "]");
}
// files: pictures in the order they are shown. For each step from one to the next: by how much the whole picture takes on another
// colour, as [red, green, blue] of 255. Every block is held against the place it has come from, so that a camera that sets off or a
// car that drives by is no other colour, and the middle one of all blocks counts, so that a lamp that goes on is none either.
static void cmdFilmTints(const JVal& q, JOut& o) {
    const auto files = filmFiles(q, "files");
    if (files.size() < 2) throw Fail{"filmTints: two pictures or more"};
    struct One { JoinPicture p; std::vector<float> c[3]; };
    constexpr int kBlock = kJoinBlock;
    std::vector<std::array<float, 3>> tint(files.size() - 1);
    std::vector<std::string> wrong(files.size());
    const auto open = [&](size_t i) {
        One r;
        const FilmPicture f = filmOpen(files[i]);
        if (!f.ok) { r.p.why = f.why; return r; }
        const int w = kJoinW, h = std::max(kBlock * 2, int(std::lround(double(f.img.h) * w / f.img.w / kBlock)) * kBlock);
        r.p.fine = joinPlane(f.img, w, h);
        r.p.rough = joinPlane(f.img, w / 5, h / 5);
        Image t;
        scaleBGRA(f.img.px.data(), f.img.w * 4, 0, 0, f.img.w, f.img.h, t, w, h);
        for (int c = 0; c < 3; ++c) { r.c[c].resize(size_t(w) * h); for (size_t k = 0; k < r.c[c].size(); ++k) r.c[c][k] = t.px[k * 4 + (2 - c)]; }
        return r;
    };
    // In runs of some pictures, so that a long film is not in memory at once.
    constexpr size_t kRun = 8;
    std::atomic<size_t> next{0};
    std::vector<std::thread> th;
    for (int n = std::clamp(int(std::thread::hardware_concurrency()) / 2, 2, 8); n > 0; --n) th.emplace_back([&] {
        for (size_t from; (from = next.fetch_add(kRun)) < tint.size();) {
            One a = open(from);
            for (size_t i = from; i < std::min(from + kRun, tint.size()); ++i) {
                One b = open(i + 1);
                if (!a.p.why.empty() || !b.p.why.empty()) { wrong[i] = a.p.why.empty() ? files[i + 1] + ": " + b.p.why : files[i] + ": " + a.p.why; return; }
                if (a.p.fine.h != b.p.fine.h) { wrong[i] = files[i + 1] + " has another shape than the one before"; return; }
                const JoinStep s = joinStep(a.p, b.p);
                const int nx = b.p.fine.w / kBlock, w = b.p.fine.w, h = b.p.fine.h;
                std::vector<float> d(s.dx.size());
                for (int c = 0; c < 3; ++c) {
                    for (size_t k = 0; k < d.size(); ++k) {
                        const int x0 = int(k) % nx * kBlock, y0 = int(k) / nx * kBlock, dx = int(s.dx[k]), dy = int(s.dy[k]);
                        float sum = 0;
                        for (int y = y0; y < y0 + kBlock; ++y) for (int x = x0; x < x0 + kBlock; ++x) sum += b.c[c][size_t(y) * w + x] - a.c[c][size_t(std::clamp(y + dy, 0, h - 1)) * w + std::clamp(x + dx, 0, w - 1)];
                        d[k] = sum / (kBlock * kBlock);
                    }
                    std::nth_element(d.begin(), d.begin() + d.size() / 2, d.end());
                    tint[i][c] = d[d.size() / 2];
                }
                a = std::move(b);
            }
        }
    });
    for (auto& t : th) t.join();
    for (const auto& w : wrong) if (!w.empty()) throw Fail{w};
    std::string arr = "[";
    for (size_t i = 0; i < tint.size(); ++i) { arr += i ? ",[" : "["; for (int c = 0; c < 3; ++c) { char t[24]; snprintf(t, sizeof t, "%s%.2f", c ? "," : "", tint[i][c]); arr += t; } arr += "]"; }
    o.raw("steps", arr + "]");
}
// The places of a picture that belong to one take whole (people, cars), each as [left, top, right, bottom] from 0 to 1, with a soft edge.
struct FadeKeep {
    std::vector<std::array<float, 4>> r;
    float at(float x, float y) const {
        float most = 0;
        for (const auto& b : r) {
            const float in = std::min({x - b[0], b[2] - x, y - b[1], b[3] - y});
            most = std::max(most, std::clamp(in / 0.012f + 0.5f, 0.f, 1.f));
        }
        return most;
    }
};
static std::vector<FadeKeep> fadeKeeps(const JVal& q, size_t n) {
    std::vector<FadeKeep> out(n);
    if (const JVal* k = q.get("keep"))
        for (size_t i = 0; i < n && i < k->a.size(); ++i)
            for (const JVal& b : k->a[i].a) if (b.a.size() == 4) out[i].r.push_back({float(b.a[0].n), float(b.a[1].n), float(b.a[2].n), float(b.a[3].n)});
    return out;
}
// A picture on a small scale: the colours and their brightness.
struct FadeSmall {
    std::vector<float> c[3], grey;
    int h = 0;
    std::string why;
    static constexpr int kW = 480, kTile = 8;
    void of(const Image& img) {
        h = std::max(1, int(std::lround(double(img.h) * kW / img.w / kTile))) * kTile;
        Image t;
        scaleBGRA(img.px.data(), img.w * 4, 0, 0, img.w, img.h, t, kW, h);
        for (auto& l : c) l.resize(size_t(kW) * h);
        grey.resize(size_t(kW) * h);
        for (size_t i = 0; i < grey.size(); ++i) { for (int k = 0; k < 3; ++k) c[k][i] = t.px[i * 4 + k]; grey[i] = 0.114f * c[0][i] + 0.587f * c[1][i] + 0.299f * c[2][i]; }
    }
};
// How far everything that belongs to a body stands elsewhere in b than in a: nobody takes a step twice in quite the same way. So a
// body goes over by moving from the one place to the other while it is mixed, and nobody sees its head or a foot twice. Outside of
// the places to keep it is nothing. In pixels of the small picture, on a grid; `at` reads between its points.
struct FadeMove {
    static constexpr int kStep = 2, kFar = 7, kHalf = 3;
    int nx = 0, ny = 0;
    std::vector<float> dx, dy;
    bool any() const { return !dx.empty(); }
    void at(float x, float y, float& u, float& v) const {
        const float gx = std::clamp(x / kStep, 0.f, float(nx - 1)), gy = std::clamp(y / kStep, 0.f, float(ny - 1));
        const int i = std::min(int(gx), nx - 2), j = std::min(int(gy), ny - 2);
        const float p = gx - i, q = gy - j;
        const auto mix = [&](const std::vector<float>& d) { const size_t k = size_t(j) * nx + i; return (d[k] * (1 - p) + d[k + 1] * p) * (1 - q) + (d[k + nx] * (1 - p) + d[k + nx + 1] * p) * q; };
        u = mix(dx), v = mix(dy);
    }
    void find(const FadeSmall& a, const FadeSmall& b, const FadeKeep& keep) {
        dx.clear(), dy.clear();
        if (keep.r.empty() || a.h != b.h) return;
        constexpr int w = FadeSmall::kW, side = 2 * kFar + 1;
        const int h = a.h;
        nx = w / kStep + 1, ny = h / kStep + 1;
        std::vector<float> gx(size_t(nx) * ny, 0), gy = gx, in = gx;
        for (int j = 0; j < ny; ++j) for (int i = 0; i < nx; ++i) in[size_t(j) * nx + i] = keep.at(float(i * kStep) / w, float(j * kStep) / h);
        const auto px = [&](const std::vector<float>& p, int x, int y) { return p[size_t(std::clamp(y, 0, h - 1)) * w + std::clamp(x, 0, w - 1)]; };
        for (int j = 0; j < ny; ++j) for (int i = 0; i < nx; ++i) {
            const size_t k = size_t(j) * nx + i;
            if (in[k] <= 0) continue;
            float cost[side][side], best = 1e9f;
            int bu = kFar, bv = kFar;
            for (int v = 0; v < side; ++v) for (int u = 0; u < side; ++u) {
                float sum = 0;
                for (int y = -kHalf; y <= kHalf; ++y) for (int x = -kHalf; x <= kHalf; ++x) sum += std::fabs(px(a.grey, i * kStep + x, j * kStep + y) - px(b.grey, i * kStep + x + u - kFar, j * kStep + y + v - kFar));
                // Where nothing tells one place from another, the nearest is meant.
                cost[v][u] = sum / ((2 * kHalf + 1) * (2 * kHalf + 1)) + 0.25f * std::hypot(float(u - kFar), float(v - kFar));
                if (cost[v][u] < best) best = cost[v][u], bu = u, bv = v;
            }
            const auto between = [](float l, float m, float r) { const float d = l - 2 * m + r; return d > 1e-3f ? std::clamp((l - r) / (2 * d), -0.5f, 0.5f) : 0.f; };
            gx[k] = float(bu - kFar) + (bu > 0 && bu < side - 1 ? between(cost[bv][bu - 1], best, cost[bv][bu + 1]) : 0);
            gy[k] = float(bv - kFar) + (bv > 0 && bv < side - 1 ? between(cost[bv - 1][bu], best, cost[bv + 1][bu]) : 0);
        }
        // One wrong place among right ones goes, then neighbours go together.
        const auto calm = [&](std::vector<float>& d) {
            std::vector<float> t = d;
            for (int j = 2; j < ny - 2; ++j) for (int i = 2; i < nx - 2; ++i) if (in[size_t(j) * nx + i] > 0) {
                float l[25];
                int n = 0;
                for (int y = -2; y <= 2; ++y) for (int x = -2; x <= 2; ++x) l[n++] = d[size_t(j + y) * nx + i + x];
                std::nth_element(l, l + 12, l + 25);
                t[size_t(j) * nx + i] = l[12];
            }
            for (int turn = 0; turn < 3; ++turn) {
                d = t;
                for (int j = 1; j < ny - 1; ++j) for (int i = 1; i < nx - 1; ++i) {
                    float sum = 0;
                    for (int y = -1; y <= 1; ++y) for (int x = -1; x <= 1; ++x) sum += d[size_t(j + y) * nx + i + x] * float((2 - std::abs(x)) * (2 - std::abs(y)));
                    t[size_t(j) * nx + i] = sum / 16;
                }
            }
            for (size_t k = 0; k < t.size(); ++k) t[k] *= in[k];
            d = t;
        };
        calm(gx), calm(gy);
        dx = std::move(gx), dy = std::move(gy);
    }
};
template <class F> static void fadeEach(size_t n, F&& f) {
    std::atomic<size_t> next{0};
    std::vector<std::thread> th;
    for (int k = std::clamp(int(std::thread::hardware_concurrency()) / 2, 2, 12); k > 0; --k) th.emplace_back([&] { for (size_t i; (i = next++) < n;) f(i); });
    for (auto& t : th) t.join();
}
// a, b: the same frames of two takes, which are gone over from a to b in even steps; keep: what is gone over whole, at one frame.
// around: the frames of a take around them. For every frame that could be the one: the largest change of a small tile that the join
// brings into one step, held against that tile's own changes from frame to frame. What a take does by itself is not counted.
static void cmdFilmPops(const JVal& q, JOut& o) {
    const auto a = filmFiles(q, "a"), b = filmFiles(q, "b"), around = filmFiles(q, "around");
    const int m = int(a.size());
    if (a.size() != b.size()) throw Fail{"filmPops: a and b have the same number of pictures"};
    constexpr int kW = FadeSmall::kW, kTile = FadeSmall::kTile, kReach = 4;
    constexpr float kLeast = 4;
    const auto keep = fadeKeeps(q, a.size());
    const auto open = [](const std::string& path) {
        FadeSmall r;
        FilmPicture p = filmOpen(path);
        if (p.ok) r.of(p.img); else r.why = path + ": " + p.why;
        return r;
    };
    std::vector<FadeSmall> pa(a.size()), pb(a.size()), pr(around.size());
    fadeEach(a.size() * 2 + around.size(), [&](size_t i) { if (i < a.size()) pa[i] = open(a[i]); else if (i < a.size() * 2) pb[i - a.size()] = open(b[i - a.size()]); else pr[i - a.size() * 2] = open(around[i - a.size() * 2]); });
    const int h = pa[0].h;
    for (const auto* l : {&pa, &pb, &pr}) for (const FadeSmall& p : *l) { if (!p.why.empty()) throw Fail{p.why}; if (p.h != h) throw Fail{"filmPops: the pictures have one shape"}; }
    const int nx = kW / kTile, ny = h / kTile, tiles = nx * ny;
    // What of a tile is not found again near by in the picture beside it, both ways: what comes and what goes.
    std::vector<std::vector<float>> own(pr.size() > 1 ? pr.size() - 1 : 0, std::vector<float>(tiles));
    fadeEach(own.size(), [&](size_t s) {
        for (int way = 0; way < 2; ++way) {
            const auto &from = pr[s + (way ? 1 : 0)].grey, &to = pr[s + (way ? 0 : 1)].grey;
            for (int t = 0; t < tiles; ++t) {
                const int x0 = t % nx * kTile, y0 = t / nx * kTile;
                float best = 1e9f;
                for (int dy = -kReach; dy <= kReach; ++dy) for (int dx = -kReach; dx <= kReach; ++dx) {
                    float sum = 0;
                    for (int y = y0; y < y0 + kTile && sum < best; ++y) for (int x = x0; x < x0 + kTile; ++x) sum += std::fabs(from[size_t(std::clamp(y + dy, 0, h - 1)) * kW + std::clamp(x + dx, 0, kW - 1)] - to[size_t(y) * kW + x]);
                    best = std::min(best, sum);
                }
                own[s][t] = std::max(own[s][t], best / (kTile * kTile));
            }
        }
    });
    std::vector<float> middle(tiles, 0), usual(tiles, kLeast);
    for (int t = 0; t < tiles && !own.empty(); ++t) { std::vector<float> v; for (const auto& s : own) v.push_back(s[t]); std::nth_element(v.begin(), v.begin() + v.size() / 2, v.end()); middle[t] = v[v.size() / 2]; }
    for (int t = 0; t < tiles; ++t) for (int j = -1; j <= 1; ++j) for (int i = -1; i <= 1; ++i) { const int x = t % nx + i, y = t / nx + j; if (x >= 0 && x < nx && y >= 0 && y < ny) usual[t] = std::max(usual[t], middle[y * nx + x]); }
    // How far the two takes are from each other in every tile of every frame, how much of the tile is kept whole, and how far they
    // are still from each other when the bodies have moved half the way from both sides.
    std::vector<std::vector<float>> apart(m, std::vector<float>(tiles)), whole(m, std::vector<float>(tiles)), moved = apart;
    const auto tileOf = [&](const FadeSmall& p, const FadeSmall& q, int t) {
        float sum = 0;
        for (int y = t / nx * kTile; y < (t / nx + 1) * kTile; ++y) for (int x = t % nx * kTile; x < (t % nx + 1) * kTile; ++x) {
            float most = 0;
            for (int c = 0; c < 3; ++c) {
                float d = 0;
                for (int j = -1; j <= 1; ++j) for (int i = -1; i <= 1; ++i) { const size_t k = size_t(std::clamp(y + j, 0, h - 1)) * kW + std::clamp(x + i, 0, kW - 1); d += q.c[c][k] - p.c[c][k]; }
                most = std::max(most, std::fabs(d) / 9);
            }
            sum += most;
        }
        return sum / (kTile * kTile);
    };
    fadeEach(size_t(m), [&](size_t n) {
        FadeMove go;
        go.find(pa[n], pb[n], keep[n]);
        FadeSmall half[2];
        if (go.any()) for (int side = 0; side < 2; ++side) {
            const FadeSmall& p = side ? pb[n] : pa[n];
            for (auto& l : half[side].c) l.resize(size_t(kW) * h);
            for (int y = 0; y < h; ++y) for (int x = 0; x < kW; ++x) {
                float u, v;
                go.at(float(x), float(y), u, v);
                const float sx = std::clamp(x + (side ? u : -u) / 2, 0.f, kW - 1.001f), sy = std::clamp(y + (side ? v : -v) / 2, 0.f, h - 1.001f);
                const int i = int(sx), j = int(sy);
                const float e = sx - i, f = sy - j;
                const size_t k = size_t(j) * kW + i;
                for (int c = 0; c < 3; ++c) half[side].c[c][size_t(y) * kW + x] = (p.c[c][k] * (1 - e) + p.c[c][k + 1] * e) * (1 - f) + (p.c[c][k + kW] * (1 - e) + p.c[c][k + kW + 1] * e) * f;
            }
        }
        for (int t = 0; t < tiles; ++t) {
            apart[n][t] = moved[n][t] = tileOf(pa[n], pb[n], t);
            whole[n][t] = keep[n].at((t % nx + 0.5f) / nx, (t / nx + 0.5f) / ny);
            if (go.any() && whole[n][t] > 0) moved[n][t] = tileOf(half[0], half[1], t);
        }
    });
    // How far the bodies are from each other where they are most, also when they have moved: gone over evenly, somebody would be seen
    // twice for a moment.
    float twice = 0;
    for (int n = 0; n < m; ++n) for (int t = 0; t < tiles; ++t) if (whole[n][t] > 0.5f) twice = std::max(twice, moved[n][t] / usual[t]);
    std::string arr = "[";
    for (int at = 0; at <= m + 1; ++at) {  // the last one: evenly, like everything else
        float worst = -1, by = 0, held = 0;
        int where = 0, when = 0;
        for (int t = 0; t < tiles; ++t) {
            float before = 0;
            for (int n = 0; n <= m; ++n) {
                const float k = n < m && at <= m ? whole[n][t] : 0, now = n < m ? (1 - k) * float(n + 1) / float(m + 1) + (n >= at ? k : 0) : 1;
                const float d = std::fabs(now - before) * (at > m ? moved : apart)[std::min(n, m - 1)][t];
                if (d / usual[t] > worst) worst = d / usual[t], by = d, held = usual[t], where = t, when = n;
                before = now;
            }
        }
        JOut e;
        e.add("times", std::round(worst * 100) / 100.0).add("by", round1(by)).add("own", round1(held)).add("frame", when).add("x", std::round((where % nx + 0.5) / nx * 1000) / 1000).add("y", std::round((where / nx + 0.5) / ny * 1000) / 1000);
        arr += (at ? "," : "") + e.done();
    }
    o.raw("at", arr + "]").add("twice", std::round(twice * 100) / 100.0);
}
// From one picture to another of the same view: share of b, mixed as light and not as the numbers in the file.
static void cmdFilmBlend(const JVal& q, JOut& o) {
    const auto a = filmFiles(q, "a"), b = filmFiles(q, "b"), out = filmFiles(q, "out");
    // There a picture is of b from the frame `whole` on, and of a before; without `whole` the bodies move over while they are mixed.
    const auto keep = fadeKeeps(q, a.size());
    const bool moves = !q.get("whole");
    const size_t whole = size_t(std::max(0, int(q.num("whole", 0))));
    const JVal* shares = q.get("shares");
    if (a.size() != b.size() || a.size() != out.size() || !shares || shares->a.size() != a.size()) throw Fail{"filmBlend: a, b, out and shares of the same number"};
    float light[256];
    for (int i = 0; i < 256; ++i) light[i] = std::pow(float(i) / 255.f, 2.2f);
    const int quality = std::clamp(int(q.num("quality", 92)), 1, 100);
    std::vector<std::string> wrong(a.size());
    fadeEach(a.size(), [&](size_t i) {
        FilmPicture x = filmOpen(a[i]), y = filmOpen(b[i]);
        if (!x.ok || !y.ok) { wrong[i] = (x.ok ? b[i] : a[i]) + ": " + (x.ok ? y.why : x.why); return; }
        if (x.img.w != y.img.w || x.img.h != y.img.h) { wrong[i] = b[i] + " has another size than " + a[i]; return; }
        const float u = float(std::clamp(shares->a[i].n, 0.0, 1.0));
        const int w = x.img.w, h = x.img.h;
        FadeMove go;
        std::vector<uint8_t> pa, pb;
        float sx = 1, sy = 1;
        if (moves && !keep[i].r.empty()) {
            FadeSmall sa, sb;
            sa.of(x.img), sb.of(y.img);
            go.find(sa, sb, keep[i]);
            pa = x.img.px, pb = y.img.px;
            sx = float(w) / FadeSmall::kW, sy = float(h) / sa.h;
        }
        // The light of a picture between its pixels.
        const auto read = [&](const std::vector<uint8_t>& p, float fx, float fy, int c) {
            fx = std::clamp(fx, 0.f, w - 1.001f), fy = std::clamp(fy, 0.f, h - 1.001f);
            const int l = int(fx), t = int(fy);
            const float e = fx - l, f = fy - t;
            const size_t k = (size_t(t) * w + l) * 4 + c;
            return (light[p[k]] * (1 - e) + light[p[k + 4]] * e) * (1 - f) + (light[p[k + size_t(w) * 4]] * (1 - e) + light[p[k + size_t(w) * 4 + 4]] * e) * f;
        };
        for (size_t k = 0; k < x.img.px.size(); ++k) {
            if ((k & 3) == 3) continue;
            // Rounded up from another share on for each pixel: a difference of two or three steps of 255 would otherwise come all at
            // once for a whole wall or sky, in the middle of the frames it is spread over.
            uint32_t r = uint32_t(k / 4) * 0x9E3779B1u;
            r = (r ^ (r >> 15)) * 0x85EBCA77u;
            const float up = float((r ^ (r >> 13)) & 1023u) / 1024.f;
            const int at = int(k / 4 % w), row = int(k / 4 / w);
            if (go.any()) {
                float dx, dy;
                go.at((at + 0.5f) / sx - 0.5f, (row + 0.5f) / sy - 0.5f, dx, dy);
                dx *= sx, dy *= sy;
                if (std::fabs(dx) + std::fabs(dy) > 0.05f) {
                    const int c = int(k & 3);
                    x.img.px[k] = uint8_t(std::clamp(std::pow(read(pa, at - u * dx, row - u * dy, c) * (1 - u) + read(pb, at + (1 - u) * dx, row + (1 - u) * dy, c) * u, 1 / 2.2f) * 255.f + up, 0.f, 255.f));
                    continue;
                }
            }
            if (x.img.px[k] == y.img.px[k]) continue;
            const float held = moves || keep[i].r.empty() ? 0.f : keep[i].at((at + 0.5f) / w, (row + 0.5f) / h), v = u * (1 - held) + (i >= whole ? held : 0.f);
            if (v <= 0) continue;
            if (v >= 1) { x.img.px[k] = y.img.px[k]; continue; }
            x.img.px[k] = uint8_t(std::clamp(std::pow(light[x.img.px[k]] * (1 - v) + light[y.img.px[k]] * v, 1 / 2.2f) * 255.f + up, 0.f, 255.f));
        }
        std::vector<uint8_t> bytes;
        std::string why;
        const std::string part = out[i] + ".part";
        const bool png = out[i].size() > 4 && out[i].compare(out[i].size() - 4, 4, ".png") == 0;
        if (!encodeImage(x.img, png, quality, bytes, why) || !writeFile(widen(part), bytes, why)) { wrong[i] = out[i] + ": " + why; return; }
        // Under a new file of the same name: what was there may be the picture of another take as well (a hard link).
        if (!MoveFileExW(widen(part).c_str(), widen(out[i]).c_str(), MOVEFILE_REPLACE_EXISTING)) wrong[i] = out[i] + " could not be written (" + std::to_string(GetLastError()) + ")";
    });
    for (const auto& l : wrong) if (!l.empty()) throw Fail{l};
    o.add("pictures", int(a.size()));
}
