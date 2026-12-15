// Simulator stand-ins for what the addon watches by itself (addon/src/auteur.cpp, watchGame).
// GET_PLAYER_WANTED_LEVEL answers the level a test wrote to the file "wanted" in the simulator's folder (none: 0).
SIM_NATIVE(GET_PLAYER_WANTED_LEVEL) {
    (void)a; (void)argc; (void)e;
    FILE* f = _wfopen((g_dir + L"wanted").c_str(), L"r");
    int level = 0;
    if (f) { if (fscanf(f, "%d", &level) != 1) level = 0; fclose(f); }
    r[0] = uint64_t(level);
}
