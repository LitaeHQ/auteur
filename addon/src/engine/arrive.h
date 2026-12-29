// Auteur - A good place to stand near a point, and whether one can walk away from it.
//
// arrive.cpp implements these and the operations world.spots and world.drawnRoom; world.cpp lands teleports on them.
#pragma once
#include "engine/perception.h"

#include <set>
#include <tuple>
#include <vector>

namespace ks {

struct KeepOff { Vec3 at{}; float m = 0; };

struct SpotAsk {
    Vec3 at{};              // on the floor meant: z is the floor's height, not the middle of a body
    float radius = 8;       // how far to the side, at most
    bool covered = false;   // the layer is under a roof or a deck: its ceiling is near
    bool flat = false;      // a roof, a deck, a room: the same height all over
    bool openSky = false;   // outdoors: nothing overhead
    bool under = false;     // with something overhead: under a bridge, not beside it
    int64_t interior = 0;   // stay in this interior
    float lengthM = 0, widthM = 0, heightM = 2;  // a vehicle's box; 0: a person
    float headingDeg = 0;
    // Other heights will do as well: so far up and down from at.z, never under lowest. Each metre of it costs a half.
    float upM = 0, downM = 0, lowest = -1e6f;
    bool road = false;      // the road itself is wanted: a car's place, or what was asked for
    int want = 1;           // so many, apart from each other
    float apartM = 1.2f;
    Ent ignore{};           // whoever is being placed
    std::vector<KeepOff> off;  // not here
};

struct Spot {
    Vec3 floor{};
    float offM = 0, cost = 0, headingDeg = 0;
    bool onRoad = false;
    bool unsure = false;  // steep, or at an edge: somebody put there may slide
};

// Looks at the points of growing rings round the one asked for, some a frame. A point is good when a level floor lies
// under it, a body has room there, it is dry and does not burn; being on a road, against a wall, at an edge or behind a
// wall from the point costs metres. Done as soon as no farther point can be cheaper.
class SpotSearch {
public:
    explicit SpotSearch(SpotAsk ask);
    bool step(int points);          // true: done
    std::vector<Spot> best() const; // cheapest first, `want` of them at most, apart from each other
    int tried = 0;
    int noFloor = 0, noRoom = 0, wet = 0, fire = 0, otherRoom = 0, uneven = 0;
    std::string atPoint;            // what was wrong with the point asked for itself; empty: nothing
    std::string why() const;        // when nothing was found: what was in the way, in words

private:
    bool look(Vec3 at, float off, Spot& out);
    bool lookBox(Vec3 floor, float deg);
    SpotAsk ask_;
    std::vector<Vec3> points_;      // x, y, distance
    size_t next_ = 0;
    int cheap_ = 0;
    std::vector<Spot> good_;
};

// The box of an entity's model, relative to its origin (metres).
bool sizeOf(Ent e, Vec3& lo, Vec3& hi);

// The nearest road's point and direction, from the game's own road map. Asked at the point and round it, because the game
// looks only a short way off.
bool roadNear(Vec3 at, Vec3& node, float& headingDeg);

// A way out on foot, looked for a little every frame by the game's own navigation: to a road, else over open ground.
class WayOut {
public:
    void start(Ent who, Vec3 floor);
    bool step(double now);   // true: done
    void stop();
    bool found = false, asked = false, refused = false;
    std::string to;
    float lengthM = 0;
    Vec3 end{};

private:
    Ent who_{};
    Vec3 from_{};
    int64_t room_ = 0;
    struct Goal { Vec3 at; const char* to; float withinM; };
    std::vector<Goal> goals_;
    size_t goal_ = 0;
    int64_t id_ = -1;
    double sinceMs_ = 0;
    bool running_ = false;
};

// Feels out the ground round a spot with probes, step by step as a body goes: a floor under each step, no wall, no deep
// water, up half a metre at most. The game's navigation knows no way from many a yard, bank and pavement; this tells
// those from a place that is shut in. Out of a room the way has to end outdoors.
class Stroll {
public:
    using Cell = std::tuple<int, int, int>;
    static Cell cellOf(Vec3 p);
    void start(Vec3 floor, Ent ignore, float jumpM, const Vec3* to = nullptr);  // to: this point, not just away
    bool step(int rays);                // true: done
    bool begun = false, found = false, capped = false;
    float lengthM = 0, jumpM = 0;       // jumpM: the deepest jump down on the way, 0 for none
    int cells = 0;
    std::vector<Vec3> path;
    std::set<Cell> seen;                // every place reached: whoever stands there is shut in as well
    Json json() const;

private:
    struct Node { Vec3 at; int from; float jump; };
    std::vector<Node> nodes_;
    std::set<std::tuple<int, float, int>> open_;  // jumps first, then the farthest
    Vec3 from_{};
    Ent ignore_{};
    float jumpMost_ = 0;
    bool aimed_ = false;
    Vec3 to_{};
    int64_t room_ = 0;
};
// As many steps as 3 ms of this frame allow. true: done.
bool strollOn(Stroll& s);

Json spotJson(const Spot& s);

}  // namespace ks
