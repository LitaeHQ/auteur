// One build's description, made from its file. all.h includes this once for every build, with GTA_BUILD (the timestamp) and
// GTA_BUILD_FILE set. No #pragma once: it is meant to be read again each time.
#define GTA_JOIN2(a, b) a##b
#define GTA_JOIN(a, b) GTA_JOIN2(a, b)
static const Known* GTA_JOIN(build_, GTA_BUILD)() {
    static Known k;
    if (k.stamp) return &k;
#define BUILD(stamp_, image_, code_end_) k.imageSize = image_; k.codeEnd = code_end_;
#define AT(id, rva_, bytes_) k.at[size_t(Addr::id)] = {rva_, bytes_};
#define OFFSET(id, value_, state_) k.field[size_t(Fld::id)] = value_;
#define LAYOUT(part, state_) k.layout[size_t(GamePart::part)] = #state_;
#include GTA_BUILD_FILE
#undef BUILD
#undef AT
#undef OFFSET
#undef LAYOUT
    k.stamp = GTA_JOIN(GTA_BUILD, u);
    return &k;
}
static const bool GTA_JOIN(listed_, GTA_BUILD) = list(GTA_JOIN(GTA_BUILD, u), &GTA_JOIN(build_, GTA_BUILD));
#undef GTA_JOIN
#undef GTA_JOIN2
#undef GTA_BUILD
#undef GTA_BUILD_FILE
