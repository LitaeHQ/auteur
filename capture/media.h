// Sound of one process (WASAPI process loopback), and Media Foundation: an H.264 + AAC MP4 writer, and a reader that
// checks a written file and decodes frames from it (the contact sheet of a clip comes from the file itself, so a
// sheet is also the proof that the clip decodes).
#pragma once
#include "common.h"

#include <functional>
#include <thread>

constexpr int kRate = 48000, kChannels = 2;

// Sound of a process and the processes it started, as 16-bit stereo at 48 kHz, with the QPC time of each packet.
class AudioCap {
public:
    using Sink = std::function<void(const int16_t* data, uint32_t frames, int64_t qpc, bool silent)>;
    bool start(DWORD pid, Sink sink, std::string& why);     // what Windows plays for it, after the volume mixer
    bool startTap(DWORD pid, Sink sink, std::string& why);  // what it hands to Windows, before it (soundtap.cpp)
    bool tapped = false;
    std::string lost;  // after stop(): what the game played and the tap could not keep, in words; empty when nothing
    void stop();
    ~AudioCap() { stop(); }
    uint64_t packets = 0;
    std::atomic<int64_t> lastPacketAt{0};

private:
    std::thread th_;
    std::atomic<bool> stop_{false};
    void* client_ = nullptr;   // IAudioClient
    void* capture_ = nullptr;  // IAudioCaptureClient
    HANDLE ev_ = nullptr;
    Sink sink_;
};

// Lays packets on a timeline that starts at `start` (QPC): a gap (the process played nothing, so Windows sent
// nothing) becomes silence, a packet that reaches back before what was already written is trimmed. So the sound
// lines up with the picture whatever the process does.
struct AudioTimeline {
    int64_t start = 0;
    uint64_t written = 0, padded = 0, trimmed = 0;
    int peak = 0;
    double sumsq = 0;
    uint64_t heard = 0;  // frames that came from the process (not padding)
    std::function<void(const int16_t*, uint32_t, uint64_t at)> out;
    void packet(const int16_t* d, uint32_t n, int64_t qpc, bool silent);
    void padTo(int64_t qpc);
    void pad(uint64_t frames);
    std::string json() const;  // { present, silent, peakDb, rmsDb, writtenMs, fromProcessMs, silenceFilledMs, lateTrimmedMs }
};

bool mfInit(std::string& why);

class Mp4Writer {
public:
    bool open(const std::wstring& path, int w, int h, int fps, bool audio, std::string& why);
    bool video(const Image& frame, int64_t t100ns, int64_t dur100ns, std::string& why);
    bool audio(const int16_t* d, uint32_t frames, uint64_t atFrame, std::string& why);
    bool finish(std::string& why);
    ~Mp4Writer();
    std::string encoder;  // "hardware" or "software" H.264
    const std::wstring& file() const { return at_; }  // where it is written until finish gives it its name
    int bitrate = 0;
    int askBitrate = 0;   // set before open: bits a second; 0: by the size and rate, for a recording

private:
    void* w_ = nullptr;  // IMFSinkWriter
    DWORD v_ = 0, a_ = 0;
    int W = 0, H = 0;
    bool audio_ = false;
    std::mutex m_;
    std::wstring path_, at_;
    struct Start;
    static void start(Start& s);
    bool take(Start& s, std::string& why);
};
// Whether an encoder of the graphics card never came back from its start: this process then ends without waiting for it.
bool encoderStands();

// What a media file holds: duration, video frames, sound, whether frames decode.
struct Probe {
    bool ok = false;
    std::string why;
    double durationMs = 0, audioMs = 0;
    int videoFrames = 0, audioSamples = 0, width = 0, height = 0;
    bool hasAudio = false;
    std::string json() const;
};
Probe probeFile(const std::wstring& path);
// Decodes n frames spread over the file (at the middle of n equal parts), with their times in ms.
bool decodeFrames(const std::wstring& path, int n, int maxW, std::vector<Image>& out, std::vector<double>& atMs, std::string& why);

bool writeWav(const std::wstring& path, const std::vector<int16_t>& pcm, std::string& why);
// The sound track of a media file, decoded to 16-bit stereo at 48 kHz: what a player would play, so a claim about a
// clip's sound is checked on the file and not on what was handed to the encoder.
bool decodeSound(const std::wstring& path, std::vector<int16_t>& pcm, std::string& why);

// Where a process' sound goes: its sessions on the active outputs, as Windows' volume mixer lists them. Only reads.
struct SoundOutputs {
    int endpoints = 0;     // active outputs of this PC
    int sessions = 0;      // of the process, on any of them
    bool active = false;   // one of them is playing now
    std::string json() const;
};
SoundOutputs soundOutputs(DWORD pid);
