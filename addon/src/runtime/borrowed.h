// What Auteur has borrowed from the game: a scene, a streaming focus, a loaded place, a script camera, a held model.
// The game keeps such a thing until it is told otherwise, and one left behind can stop the rest of the world from loading.
// So whatever takes one writes it here, once, with how it goes back. It goes back by itself when its owner is over: the
// script that asked (it returned, failed or was stopped), the job, or the client whose connection dropped.
#pragma once
#include <cstdint>
#include <functional>
#include <string>

#include "json.h"

namespace ks {

struct BorrowOwner {
    int conn = -1;
    uint64_t gen = 0;
    std::string script;  // the script's own mark, "job:name", or "" when the client did not say: then the connection counts
    bool operator==(const BorrowOwner& o) const { return conn == o.conn && gen == o.gen && script == o.script; }
};

// Who asks now. The pipe, the jobs and the operations that take more frames set it around their work.
const BorrowOwner& borrower();
struct BorrowScope {
    explicit BorrowScope(BorrowOwner who);
    ~BorrowScope();
    BorrowScope(const BorrowScope&) = delete;
    BorrowScope& operator=(const BorrowScope&) = delete;
  private:
    BorrowOwner prev_;
};

// Gives the thing back. false: not yet (it is still in use, or takes another frame), ask again. now: there is no later.
using GiveBack = std::function<bool(bool now)>;

// The same thing (what + key) borrowed by two owners goes back when the last of them is over.
void borrow(const std::string& what, const std::string& key, GiveBack back);
void borrowReturned(const std::string& what, const std::string& key);  // it went back another way

// Every native called by its name or number passes here once it has run: the table in borrowed.cpp knows which take
// something, and which give it back.
void borrowNative(uint64_t id, const uint64_t* cells, size_t n, const uint64_t* result);

void borrowScriptOver(int conn, uint64_t gen, const std::string& script);
void borrowClientLeft(int conn, uint64_t gen);
void borrowTick();
void borrowReturnAll();  // the addon unloads

}  // namespace ks
