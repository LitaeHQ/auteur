// Match the player-targeted example at 0x4DEB9A45.cs:4196. Check the unaligned two-cell entity too.
SIM_NATIVE(PLAY_PED_AMBIENT_SPEECH_NATIVE) {
    truth::cannot("voices");
    if (!e || argc != 3 || !a[2]) return;
    const auto* p = reinterpret_cast<const uint8_t*>(a[2]);
    uint32_t cue, variant;
    memcpy(&cue, p + 0x10, 4);
    memcpy(&variant, p + 0x18, 4);
    if (cue == 0x65A7C535 && variant == 1 && !memcmp(p + 0x2C, a, 16))
        r[0] = uint64_t(e->ext["astraSpeech"] = 1);
}
SIM_NATIVE(IS_ANY_SPEECH_PLAYING) {
    if (e) {
        r[0] = uint64_t(e->ext["astraSpeech"]);
        e->ext["astraSpeech"] = 0;
    }
}

// Simulator-only ABI fixture. Two sentinel positions distinguish the write and the later pointer reuse.
SIM_NATIVE(PLAY_AMBIENT_SPEECH_FROM_POSITION_NATIVE) {
    if (argc != 3 || !a[2]) return;
    auto* p = reinterpret_cast<uint8_t*>(a[2]);
    if (asFloat(a[0]) == -321.f) {
        uint64_t text, cells;
        memcpy(&text, p + 20, 8);
        memcpy(&cells, p + 28, 8);
        const auto* nested = reinterpret_cast<const uint64_t*>(cells);
        const float xyz[] = {1.5f, -2.f, 3.f};
        if (memcmp(p, xyz, 12) || strcmp(reinterpret_cast<const char*>(text), "outer") ||
            strcmp(reinterpret_cast<const char*>(nested[0]), "inner")) return;
        memcpy(reinterpret_cast<void*>(nested[1]), p + 12, 8);
        r[0] = 1;
    } else if (asFloat(a[0]) == -322.f) {
        const int32_t answer = -42;
        memcpy(p, &answer, 4);
        r[0] = 1;
    }
}
