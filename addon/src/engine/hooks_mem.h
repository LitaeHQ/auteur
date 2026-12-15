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
Json opHookUnwatch(const Json& req, std::string& err);
Json opHookOverride(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opHookEvents(const Json& req, std::string& err);
Json opHookList(const Json& req, std::string& err);
Json opHookClear(const Json& req, std::string& err);

// Direct Native Call (bypasses ViceHook fault-swallowing & repairs native lock leaks)
Json opNativeCallDirect(const Json& req, std::string& err);

// Guarded Memory & Pattern Workbench
Json opMemBase(const Json& req, std::string& err);
Json opMemRead(const Json& req, std::string& err);
Json opMemWrite(const Json& req, std::string& err);
Json opMemScan(const Json& req, std::string& err);
Json opMemDeref(const Json& req, std::string& err);

}  // namespace ks
