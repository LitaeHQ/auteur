// Auteur - parts that go by a description read at run time (from_file.h) are on trial the first time. Before such a part is
// switched on its name is written to Auteur.tried-<timestamp>.txt, beside ViceHook.dll; when the game still runs half a minute
// later, it has passed. A name without that mark in a file left by a game that is gone means the game ended just then: the part
// stays off for this description until somebody asks to try it again. builds.cpp includes this once, inside its own namespace.
#pragma once

class Trials {
    enum State : uint8_t { New, Trying, Passed, Off };
    struct One { State state = New; uint64_t since = 0; std::string why; };
    std::array<One, kParts> parts_;
    std::wstring file_;
    uint64_t sum_ = 0;

    static std::string process() {  // this run of the game: Windows gives a process id out again
        FILETIME began{}, a{}, b{}, c{};
        GetProcessTimes(GetCurrentProcess(), &began, &a, &b, &c);
        char t[48];
        std::snprintf(t, sizeof t, "%lu-%08lX%08lX", GetCurrentProcessId(), began.dwHighDateTime, began.dwLowDateTime);
        return t;
    }
    bool save() const {
        std::string o = "SUM " + hex(sum_) + "\n";
        for (size_t i = 0; i < kParts; ++i) if (parts_[i].state != New)
            o += std::string(kPartInfo[i].id) + (parts_[i].state == Passed ? " passed" : parts_[i].state == Off ? " off" : " trying " + process()) + "\n";
        const std::wstring temp = file_ + L".new";
        HANDLE f = CreateFileW(temp.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (f == INVALID_HANDLE_VALUE) return false;
        DWORD wrote = 0;
        const bool ok = WriteFile(f, o.data(), DWORD(o.size()), &wrote, nullptr) && wrote == o.size();
        CloseHandle(f);
        return ok && MoveFileExW(temp.c_str(), file_.c_str(), MOVEFILE_REPLACE_EXISTING);
    }

public:
    static constexpr uint64_t kTrialMs = 30000;
    bool on() const { return !file_.empty(); }
    void open(const std::wstring& file, uint64_t sum) {
        file_ = file; sum_ = sum;
        std::string text;
        if (!readAll(file, &text, 1 << 16)) return;
        const std::string head = "SUM " + hex(sum) + "\n", me = process();
        if (text.compare(0, head.size(), head)) return;  // of another description: this one starts anew
        for (size_t p = head.size(), e; p < text.size() && (e = text.find('\n', p)) != std::string::npos; p = e + 1) {
            char id[64] = {}, word[16] = {}, who[48] = {};
            const int n = std::sscanf(text.substr(p, e - p).c_str(), "%63s %15s %47s", id, word, who), i = numberOf(kPartInfo, id);
            if (n < 2 || i < 0) continue;
            One& o = parts_[i];
            if (!std::strcmp(word, "passed")) o.state = Passed;
            else if (!std::strcmp(word, "trying") && me == who) { o.state = Trying; o.since = GetTickCount64(); }  // the addon was loaded anew
            else o.state = Off;
        }
        save();
    }
    // May this part be switched on? Written down before the answer is given.
    bool enter(size_t part, std::string* why) {
        if (!on()) return true;
        One& o = parts_[part];
        if (o.state == Off) { *why = "the game ended right after this part was first used with the addresses found for this build, so it stays off; game.adapt({ retry: true }) tries it again"; return false; }
        if (o.state != New) return true;
        o.state = Trying; o.since = GetTickCount64();
        if (save()) return true;
        o.state = New;
        *why = "it cannot be written down that this part is tried for the first time (" + std::string("Auteur.tried") + ")";
        return false;
    }
    void tick() {
        const uint64_t now = GetTickCount64();
        bool any = false;
        for (One& o : parts_) if (o.state == Trying && now - o.since >= kTrialMs) { o.state = Passed; any = true; }
        if (any) save();
    }
    void leave() {  // the game quits, or the addon is loaded anew: nothing went wrong
        bool any = false;
        for (One& o : parts_) if (o.state == Trying) { o.state = New; any = true; }
        if (any && on()) save();
    }
    int retry() {
        int n = 0;
        for (One& o : parts_) if (o.state == Off) { o.state = New; ++n; }
        if (n) save();
        return n;
    }
    const char* word(size_t part) const { return !on() ? nullptr : parts_[part].state == Trying ? "trying" : parts_[part].state == Off ? "off" : parts_[part].state == Passed ? "passed" : nullptr; }
};
