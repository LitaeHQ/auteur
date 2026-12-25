// The game's own sound: what it hands to Windows, before the volume mixer. Its Auteur addon copies the samples into
// shared memory (addon/src/engine/soundtap.cpp); here the streams are laid on one clock and mixed. While this reads, the
// shared `wantedUntil` is moved on; left alone, the addon stops copying two seconds later.
#include "../addon/src/soundtap.h"
#include "media.h"

#include <algorithm>
#include <array>
#include <memory>

namespace {
struct Shared {
    HANDLE map = nullptr;
    SoundTapHeader* head = nullptr;
    ~Shared() {
        if (head) UnmapViewOfFile(head);
        if (map) CloseHandle(map);
    }
};
// Where a stream has been read to, and which place on our 48 kHz line that is.
struct Place { uint64_t owner = 0; int64_t next = 0; double at = 0; bool set = false; };
constexpr int64_t kLine = 1 << 17;  // frames of the line that are being mixed: 2.7 s

int64_t frameTime(SoundTapStream& s, int64_t frame) {
    for (int tries = 0; tries < 50; ++tries) {
        const int64_t q = s.seq;
        MemoryBarrier();
        const int64_t f = s.atFrame, t = s.at;
        MemoryBarrier();
        if (!(q & 1) && s.seq == q) return t + (frame - f) * 10000000 / int64_t(s.rate ? s.rate : 1);
        YieldProcessor();
    }
    return qpcNow100ns();
}
}  // namespace

bool AudioCap::startTap(DWORD pid, Sink sink, std::string& why) {
    auto m = std::make_shared<Shared>();
    m->map = OpenFileMappingW(FILE_MAP_ALL_ACCESS, FALSE, (L"Local\\AuteurSound-" + std::to_wstring(pid)).c_str());
    m->head = m->map ? static_cast<SoundTapHeader*>(MapViewOfFile(m->map, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(SoundTapHeader))) : nullptr;
    if (!m->head) { why = "the game does not share its sound (its Auteur addon does so when asked: sound.tap)"; return false; }
    if (m->head->magic != kSoundTapMagic || m->head->version != kSoundTapVersion) { why = "the addon and the capture helper are of different versions: build both again and restart the game, which keeps the sound part it began with"; return false; }
    auto want = [m] { const int64_t until = qpcNow100ns() + 20000000; if (until > m->head->wantedUntil) m->head->wantedUntil = until; };
    want();
    // Samples have to be arriving: a hook that hears nothing is no recording.
    int64_t before[kSoundStreams];
    for (int i = 0; i < kSoundStreams; ++i) before[i] = m->head->stream[i].written;
    bool moves = false;
    for (int i = 0; i < 50 && !moves; ++i) {
        Sleep(10);
        for (int k = 0; k < kSoundStreams; ++k) moves |= m->head->stream[k].written != before[k];
    }
    if (!moves) { why = "the game handed no sound to Windows within half a second"; return false; }
    std::array<int64_t, kLostKinds> lostBefore{};
    sink_ = std::move(sink);
    stop_ = false;
    tapped = true;
    for (int i = 0; i < kLostKinds; ++i) lostBefore[i] = m->head->lost[i];
    const int64_t lateBefore = m->head->late;
    th_ = std::thread([this, m, want, lostBefore, lateBefore] {
        SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_ABOVE_NORMAL);
        Place place[kSoundStreams];
        // Streams that play already are heard from now on, not what is left in their rings; one that comes later from its start.
        for (int k = 0; k < kSoundStreams; ++k) { const uint64_t who = m->head->stream[k].owner; MemoryBarrier(); place[k] = Place{who, m->head->stream[k].written, 0, false}; }
        int64_t skipped = 0;
        std::vector<float> line(size_t(kLine) * 2, 0.0f);
        const int64_t t0 = qpcNow100ns() - 1000000;  // the line starts a tenth of a second back
        auto toLine = [&](int64_t t) { return double(t - t0) * kRate / 10000000; };
        int64_t sent = 0, moved = qpcNow100ns();
        // The game's own mix (kind 2) by itself: XAudio2 playing on must not hide that it is missing. Where nothing of it came
        // for 0.3 s, from when to when; `game` is when it last came, `begun` when the recording did.
        const int64_t begun = moved;
        int64_t game = begun, missing = 0;
        int gaps = 0;
        bool heard = false;
        std::string when;
        auto gap = [&](int64_t to, bool open) {
            if (to - game < 3000000) return;
            missing += to - game;
            if (++gaps > 4) return;
            char b[80];
            if (open) snprintf(b, sizeof b, "from %.1f s to the end", double(game - begun) / 1e7);
            else snprintf(b, sizeof b, "from %.1f to %.1f s", double(game - begun) / 1e7, double(to - begun) / 1e7);
            when += (when.empty() ? "" : ", ") + std::string(b);
        };
        std::vector<int16_t> out;
        for (bool last = false;;) {
            want();
            for (int k = 0; k < kSoundStreams; ++k) {
                SoundTapStream& s = m->head->stream[k];
                Place& p = place[k];
                const uint64_t who = s.owner;
                MemoryBarrier();
                const int64_t have = s.written;
                if (!who || !s.rate || s.owner != who) continue;  // free, or changing hands this moment
                if (p.owner != who) p = Place{who, 0, 0, false};
                if (have < p.next) p.next = have, p.set = false;  // the addon was loaded anew and counts from the start
                if (have - p.next > kSoundRing / 2) skipped += (have - kSoundRing / 4 - p.next) * 1000 / s.rate, p.next = have - kSoundRing / 4, p.set = false;
                if (have <= p.next) continue;
                moved = qpcNow100ns();
                if (s.kind == 2) gap(moved, false), game = moved, heard = true;
                // Blocks are handed over unevenly, the samples in them follow each other: the place is only taken anew
                // when it is clearly off (a stream that paused).
                const double by = toLine(frameTime(s, p.next));
                if (!p.set || std::fabs(by - p.at) > kRate * 0.06) p.at = by, p.set = true;
                const double step = double(kRate) / s.rate;
                for (int64_t n = p.next; n < have; ++n) {
                    const float* a = &s.data[size_t(n % kSoundRing) * 2];
                    const float* b = n + 1 < have ? &s.data[size_t((n + 1) % kSoundRing) * 2] : a;
                    // Every place of the line between this sample and the next one.
                    for (int64_t x = int64_t(std::ceil(p.at)); x < p.at + step; ++x) {
                        if (x < sent || x >= sent + kLine) continue;
                        const float w = float((x - p.at) / step);
                        float* d = &line[size_t(x % kLine) * 2];
                        d[0] += a[0] + (b[0] - a[0]) * w;
                        d[1] += a[1] + (b[1] - a[1]) * w;
                    }
                    p.at += step;
                }
                p.next = have;
            }
            // Up to a tenth of a second ago everything has arrived.
            const int64_t now = qpcNow100ns(), ready = std::min<int64_t>(sent + kLine / 2, int64_t(toLine(now)) - (last ? 0 : kRate / 10));
            if (ready > sent) {
                const uint32_t n = uint32_t(ready - sent);
                out.resize(size_t(n) * kChannels);
                for (uint32_t i = 0; i < n; ++i)
                    for (int c = 0; c < 2; ++c) {
                        float& v = line[size_t((sent + i) % kLine) * 2 + c];
                        out[size_t(i) * 2 + c] = int16_t(std::lround(std::clamp(v, -1.0f, 1.0f) * 32767));
                        v = 0;
                    }
                // A game that hands over nothing leaves a gap, which the timeline shows as silence it filled in.
                if (now - moved < 3000000 && sink_) { sink_(out.data(), n, t0 + sent * 10000000 / kRate, false); ++packets; lastPacketAt = now; }
                sent = ready;
            }
            if (sink_) sink_(nullptr, 0, 0, true);
            if (last) {
                gap(now, true);
                // In words, what is not in the recording. The counts start again when the addon is loaded anew.
                static const char* const why[kLostKinds] = {"more sound streams at once than the tap has rings for", "a stream in another layout than the output device's", "blocks longer than the tap takes", "sound objects whose pass was never finished"};
                auto say = [this](const std::string& s) { lost += (lost.empty() ? "" : "; ") + s; };
                for (int i = 0; i < kLostKinds; ++i) {
                    const int64_t n = m->head->lost[i], before = n < lostBefore[i] ? 0 : lostBefore[i];
                    if (n > before) say(std::to_string(n - before) + " blocks of about 10 ms: " + why[i]);
                }
                if (skipped) say(std::to_string(skipped) + " ms: this helper was held up and the ring ran over");
                if (const int64_t late = m->head->late - lateBefore; late > 0) say(std::to_string(late) + " passes of 10 ms: the computer was too busy, the game came too late to mix them");
                if (!heard && missing) say("the game's own sound: nothing of it came in the whole recording");
                else if (missing) say(when + (gaps > 4 ? " and " + std::to_string(gaps - 4) + " times more" : "") + ": nothing of the game's own sound (its sound output changed or went away)");
                break;
            }
            Sleep(10);
            last = stop_;
        }
    });
    return true;
}
