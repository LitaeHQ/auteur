// Auteur - What stands in the game's scripts at the places story.cpp has numbers for: read in the running game, build 1794606036,
// on December 29. story_proof.cpp looks whether another build has the same there.
#pragma once
#include <cstdint>
#include <string>

namespace ks {
// A class by its place in a program: its identity (type record +0x10), the size of an object (+0x70), kinds and number of fields (+0x7C, +0x80).
struct StoryClass { uint32_t program, place; uint64_t identity; uint32_t size, kinds, fields; const char* what; };
constexpr StoryClass kStoryClasses[] = {
    {0x08D17348, 20563, 0xB4140AC34B09028Bull, 0x00030018, 0x00050000, 2, "what ties the nodes to their missions"},
    {0x08D17348, 12027, 0x69E1F4D958930CA6ull, 0x000300B8, 0x00130000, 6, "what runs the nodes"},
    {0x17CA1D94, 4883, 0xC9B96DA99E566EC4ull, 0x01030078, 0x000D0000, 7, "the behaviour of a mission's node"},
    {0x17CA1D94, 1316, 0x35D4C7240A9E5AACull, 0x0002001C, 0x00060000, 6, "a mission that takes 1 result"},
    {0x17CA1D94, 2293, 0x5CCD7730774944E5ull, 0x00020024, 0x00060000, 7, "a mission that takes 2 results"},
    {0x17CA1D94, 537, 0x16A2BA4BA3D0C830ull, 0x00020028, 0x00060000, 8, "a mission that takes 3 results"},
    {0x17CA1D94, 1430, 0x3A48571F839379A0ull, 0x0002002C, 0x00060000, 9, "a mission that takes 4 results"},
    {0x17CA1D94, 4424, 0xB5DACFE62A7D6EA8ull, 0x00020030, 0x00060000, 10, "a mission that takes 5 results"},
};
// A function of a mission's framework by its place in the program's code (program +0xE8): its first 24 bytes.
struct StoryCode { uint32_t program, place; uint64_t bytes[3]; const char* what; };
constexpr StoryCode kStoryCode[] = {
    {0xB63FE7D7, 0x020055, {0x8B03B6A75B1196D6ull, 0x20B6D1BBE040680Dull, 0x1460A1DD8B03D6A6ull}, "passing a mission"},
    {0xB63FE7D7, 0x00B810, {0xB714DD8B0380AB37ull, 0x087A6250B6A794DBull, 0x5D856C7EF125C9B2ull}, "leaving a mission"},
    {0xB63FE7D7, 0x018F01, {0x20C2F68CB77BAB37ull, 0xA7947BE1769F2932ull, 0x5E6C36C2F68CB7B6ull}, "a mission's pause menu"},
    {0x0206057F, 0x02D1AF, {0x087AB6A770DB96D6ull, 0xA2BD11C2AAE04068ull, 0x087AC7A6208CB7DBull}, "passing an encounter"},
    {0x0206057F, 0x00F91D, {0xB714658B03CBAB37ull, 0x087A6250B6A794DBull, 0x5D856C7EF1FDC9B2ull}, "leaving an encounter"},
    {0x0206057F, 0x036135, {0x20C2F68CB7EFAB37ull, 0xA7947BE1769F2932ull, 0x5E6C36C2F68CB7B6ull}, "an encounter's pause menu"},
};
// Whether the functions kStoryCode has of this program stand there: asked before one of them is called.
bool storyCodeHolds(uint32_t program, std::string* why);
}  // namespace ks
