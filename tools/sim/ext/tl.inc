// Scene state (mcp/lang/modules/scene_state.mjs): the weather the game shows, held as the hash last set. A transition
// (4th argument true) puts the new weather in "next" and keeps "prev" until the simulated clock of a real transition
// would end, which the simulator does not model: it stays half-way, as a slow transition would look at first.
static uint32_t tlWeatherPrev = 0x614A1F91u;  // joaat("sunny")
static uint32_t tlWeatherNext = 0x614A1F91u;
SIM_NATIVE(SET_WEATHER_TYPE) {
    (void)argc; (void)e;
    const uint32_t h = uint32_t(a[0]);
    if (a[3] != 0 && asFloat(a[4]) > 0.0f) tlWeatherNext = h;
    else tlWeatherPrev = tlWeatherNext = h;
}
SIM_NATIVE(GET_PREV_WEATHER_TYPE_HASH_NAME) { (void)a; (void)argc; (void)e; r[0] = tlWeatherPrev; }
SIM_NATIVE(GET_NEXT_WEATHER_TYPE_HASH_NAME) { (void)a; (void)argc; (void)e; r[0] = tlWeatherNext; }
SIM_NATIVE(CLEAR_OVERRIDE_WEATHER) { (void)a; (void)r; (void)argc; (void)e; }
SIM_NATIVE(CLEAR_WEATHER_TYPE_PERSIST) { (void)a; (void)r; (void)argc; (void)e; }
SIM_NATIVE(_SET_WEATHER_TYPE_FROZEN) { (void)a; (void)r; (void)argc; (void)e; }
// The wanted level lives in the file coord.inc reads; these two write it.
static void tlWriteWanted(int level) {
    FILE* f = _wfopen((g_dir + L"wanted").c_str(), L"w");
    if (f) { fprintf(f, "%d", level); fclose(f); }
}
SIM_NATIVE(CLEAR_PLAYER_WANTED_LEVEL) { (void)a; (void)r; (void)argc; (void)e; tlWriteWanted(0); }
SIM_NATIVE(VI_RAISE_PLAYER_WANTED_LEVEL) { (void)r; (void)argc; (void)e; tlWriteWanted(int(int32_t(a[2]))); }
