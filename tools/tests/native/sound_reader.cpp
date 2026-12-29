// The capture helper's reader of a game's sound (capture/soundtap.cpp) against a made-up game: this process writes the rings
// as the addon does and reads them itself. Nothing is played. Built and run by tools/tests/sound_reader.test.mjs; what a
// recording says it lacks is printed as "lost: ...", with the times of the test's own clock beside it.
#include "../../../capture/soundtap.cpp"

#include <cstring>

int64_t qpcNow100ns() { LARGE_INTEGER f, c; QueryPerformanceFrequency(&f); QueryPerformanceCounter(&c); return c.QuadPart / f.QuadPart * 10000000 + c.QuadPart % f.QuadPart * 10000000 / f.QuadPart; }
void AudioCap::stop() { stop_ = true; if (th_.joinable()) th_.join(); }

int main(int argc, char** argv) {
    // The gaps are measured by the clock, so a busy computer must not make some of its own. This program nearly only sleeps.
    SetPriorityClass(GetCurrentProcess(), HIGH_PRIORITY_CLASS);
    const std::string what = argc > 1 ? argv[1] : "";
    HANDLE m = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, sizeof(SoundTapHeader), (L"Local\\AuteurSound-" + std::to_wstring(GetCurrentProcessId())).c_str());
    auto* h = static_cast<SoundTapHeader*>(MapViewOfFile(m, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(SoundTapHeader)));
    h->version = kSoundTapVersion; h->streams = kSoundStreams; h->magic = kSoundTapMagic; h->late = 1000;  // from before this recording
    std::atomic<bool> game{what != "never"}, files{what == "files" || what == "never"}, done{false};
    std::atomic<uint64_t> owner{100};
    std::thread play([&] {
        int64_t last = qpcNow100ns();
        for (double at[2]{}; !done; Sleep(10)) {
            const int64_t now = qpcNow100ns(), n = (now - last) * 48 / 10000;
            last = now;
            for (int k = 0; k < 2; ++k) {
                if (!(k ? files : game)) continue;
                SoundTapStream& s = h->stream[k];
                const uint64_t who = k ? 7 : owner.load();
                if (s.owner != who) s.owner = 0, s.written = 0, s.rate = 48000, s.kind = k ? 1 : 2, s.owner = who;
                const int64_t w = s.written;
                for (int64_t i = 0; i < n; ++i) { float* d = &s.data[size_t((w + i) % kSoundRing) * 2]; d[0] = d[1] = float(0.25 * std::sin(6.283185307 * (k ? 1000 : 440) * at[k]++ / 48000)); }
                InterlockedIncrement64(&s.seq); s.atFrame = w; s.at = now; InterlockedIncrement64(&s.seq);
                InterlockedExchange64(&s.written, w + n);
            }
        }
    });
    Sleep(50);
    AudioCap cap; std::string why; uint64_t frames = 0;
    // Held up for half a second all the same: the reader rightly says that no sound came, so ask again. Any other no is final.
    bool started = false;
    for (int i = 0; i < 40 && !started; ++i) {
        started = cap.startTap(GetCurrentProcessId(), [&](const int16_t*, uint32_t n, int64_t, bool) { frames += n; }, why);
        if (!started && why.find("within half a second") == std::string::npos) break;
    }
    if (!started) { printf("no recording: %s\n", why.c_str()); done = true; play.join(); return 1; }
    const int64_t begun = qpcNow100ns();
    const auto at = [&] { return double(qpcNow100ns() - begun) / 1e7; };
    Sleep(1000);
    double off = 0, on = 0;
    if (what == "gap" || what == "files") { off = at(); game = false; Sleep(800); owner = 200; game = true; on = at(); }  // another output: a new stream
    if (what == "brief") { game = false; Sleep(100); owner = 200; game = true; }
    if (what == "gone") { off = at(); game = false; }
    if (what == "late") h->late = h->late + 37;
    Sleep(1000);
    cap.stop();
    printf("silent: %.2f to %.2f\nlost: %s\n", off, on, cap.lost.c_str());
    done = true; play.join();
    return 0;
}
