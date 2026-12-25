#pragma once
// Auteur - In-process VM Native Wiretap Hook, Direct Native Call (with lock-depth repair),
// and Guarded Memory/Pattern Workbench (GTA VI build 1794606036).
#include "runtime/runtime.h"

namespace ks {

bool hooksMemAvailable(std::string* why = nullptr);
void hooksMemTick();
void hooksMemShutdown();

// Native VM Wiretap & Override Hooks
Json opHookStatus(const Json& req, std::string& err);
Json opHookWatch(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opHookUnwatch(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opHookOverride(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opHookEvents(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opHookList(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opHookClear(const Json& req, int connId, uint64_t connGen, std::string& err);
void hooksReleaseForConn(int connId, uint64_t connGen);  // a client went away: its watches end

// Direct Native Call (bypasses ViceHook fault-swallowing & repairs native lock leaks)
Json opNativeCallDirect(const Json& req, std::string& err);

// Calls an engine handler (a native or an engine type's method: void(NativeContext*)) at an absolute address in the
// game image on the current game script fiber, under SEH, repairing a native lock it leaked when it faulted.
// Returns 0 or the exception code; ret receives retc cells.
unsigned callEngineHandlerGuarded(uint64_t handlerAddr, uint64_t* args, int argc, uint64_t* ret, int retc,
                                  uint64_t* faultRip = nullptr, uint32_t* lockLeak = nullptr);

// Guarded Memory & Pattern Workbench
Json opMemBase(const Json& req, std::string& err);
Json opMemRead(const Json& req, std::string& err);
Json opMemWrite(const Json& req, std::string& err);
Json opMemScan(const Json& req, std::string& err);
Json opMemDeref(const Json& req, std::string& err);

}  // namespace ks
