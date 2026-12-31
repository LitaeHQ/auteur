// Auteur - Protocol 4 Runtime: capabilities, envelopes, entity ledger, resource leases,
// async operations, groups, reactive rules, evidence, probes, and engine-module dispatch.
#pragma once
#include "engine/engine.h"

#include <deque>
#include <functional>
#include <map>
#include <set>
#include <string>
#include <vector>

namespace ks {

constexpr const char* kRuntimeVersion = "1.0.0";
constexpr int kProtocolVersion = 4;
constexpr int kCapabilityRevision = 5;  // 5: typed native buffers and persistent native refusals

// ---- Standard Protocol 4 Envelope -----------------------------------------------------------
// States: verified, dispatched, partial, unsupported, unavailable, refused, timed_out, failed
Json envelope(const std::string& state, const std::string& provider, const std::string& target,
              Json value, Json verification = Json(), std::vector<std::string> warnings = {},
              const std::string& reason = "");

// ---- Runtime Identity & Lifecycle -----------------------------------------------------------
void runtimeInit();
void runtimeShutdown();
void runtimeOnClientDisconnect(int connId, uint64_t connGen);
void runtimeTick(double deadlineMs);
void runtimeTickPaused(double deadlineMs);  // while the game is paused: only what ends or watches the pause goes on
std::string runtimeInstanceId();
void runtimeRecordStats(double frameMs, size_t activeRuns, size_t runningJobs);

// Which client a request came from. A connection may name itself once, in its first hello ("client"); what it
// creates afterwards carries that label in the ledger, so two clients of one game can tell their work apart.
// The label belongs to the connection, not to a request: a script cannot give itself another one.
bool runtimeNameConn(int connId, uint64_t connGen, const std::string& label);  // false: this connection said hello before
std::string runtimeConnClient(int connId, uint64_t connGen);
// Who a connection is, for the answer to somebody who wants to end its work: client "name", or the number of one without.
std::string runtimeWho(int connId, uint64_t connGen);
const std::string& runtimeRequestClient();  // the label of the client whose request is being answered now ("" for none)
// What stays in the game without an agent (mcp/resident/): its connections are named "stay:...", and may say in their hello
// what they run ("stays"). While such a connection is there, what it made is not deleted or stopped by somebody else in
// passing. runtimeStaysFor: what `owner` runs, when that is another than who asks now; "" when nothing stands in the way.
void runtimeStays(int connId, uint64_t connGen, const std::string& title);
void runtimeStaysGone(int connId, uint64_t connGen);
std::string runtimeStaysFor(const std::string& owner);
std::vector<std::string> runtimeStaying();  // the titles, for hello
// The entities a named client's requests addressed by handle. What a client created is in the ledger; this is what
// it acted on that it did not create (a passer-by it moved and animated). A handle counts when a request that
// is not a plain listing carries it as text; the newest 512 per client are kept.
void runtimeNoteAddressed(int connId, uint64_t connGen, const Json& request);
Json opClientAddressed(const Json& req, std::string& err);  // { client } -> { client, handles, dropped }
struct RequestClientScope {
    RequestClientScope(int connId, uint64_t connGen);  // a negative connId leaves the current label as it is
    explicit RequestClientScope(const std::string& label);
    ~RequestClientScope();
    RequestClientScope(const RequestClientScope&) = delete;
    RequestClientScope& operator=(const RequestClientScope&) = delete;
  private:
    std::string prev_;
    bool set_ = false;
};

// Called when the addon creates an entity or a native returns one.
void ledgerRecordSpawn(Ent e, const std::string& kind, uint64_t model, const std::string& source,
                       const std::string& owner, const std::vector<std::string>& tags = {});
void ledgerTouch(Ent e, const std::string& kind, uint64_t model, const std::string& source);
bool ledgerLookup(const std::string& idOrHandle, Ent& out);
std::string ledgerIdOf(Ent e);
void ledgerMarkGone(Ent e, const std::string& reason);
std::vector<Ent> ledgerActive(const std::string& kindFilter = "");
// Names and tags: how a later script finds what an earlier one made. A name is unique (giving it to another entity
// moves it, previousHolder says from which); ledgerLookup resolves an id or a name.
bool ledgerSetName(Ent e, const std::string& name, std::string& previousHolder, std::string& err);
bool ledgerTag(Ent e, const std::vector<std::string>& add, const std::vector<std::string>& remove);
struct LedgerView {
    const std::string& id;
    Ent ent;
    const std::string& kind;
    uint64_t model;
    const std::string& source;
    const std::string& owner;
    const std::string& name;
    const std::vector<std::string>& tags;
    bool alive;
    double createdAtMs;
    const std::string& client;
};
void ledgerForEach(const std::function<void(const LedgerView&)>& fn);
// The ledger's file (Auteur.ledger): kept across a reload of the plugins, for the same game process.
void ledgerRestore();
void ledgerTick();
void ledgerFlush();

// A request of a client that went well: the last of each kind about an entity is kept (engine/scene_state.cpp).
void sceneNote(const Json& req);

// ---- Resource Leases & Appearance Policies --------------------------------------------------
bool leaseAcquire(const std::string& key, int connId, uint64_t connGen, const std::string& ownerLabel, std::string& conflictErr);
void leaseRelease(const std::string& key, int connId = -1);
void leaseReleaseForConn(int connId, uint64_t connGen);
void leaseReleaseAll();
Json leaseList();

struct AppearancePolicy {
    bool stayUndressed = false;
    bool lockHair = false;
    bool lockCosmetics = false;
    bool lockBody = false;
};
AppearancePolicy& policyFor(Ent e);
void policyResetAll();

// ---- Evidence Registry (in-session build-scoped observations & quarantines) -----------------
void evidenceRecord(const std::string& id, const std::string& level, const std::string& detail);
Json evidenceList();

// ---- Async Operation Scheduler --------------------------------------------------------------
struct AsyncOp {
    std::string id;
    std::string op;
    std::string provider;
    std::string target;
    int connId = -1;
    uint64_t connGen = 0;
    std::string script;             // whose script asked (borrowed.h): what it takes from the game in a later frame is that one's
    std::string state = "running";  // running, verified, partial, failed, cancelled, timed_out
    double startedMs = 0;
    double updatedMs = 0;
    Json result;
    std::string error;
    // Returns true when finished (fills result or error & state).
    std::function<bool(AsyncOp&, double)> step;
    std::function<void(AsyncOp&)> cleanup;
};
std::string operationStart(AsyncOp op);
// Ends an operation with an envelope, from inside its step: returns true. An operation knows fewer states than an
// envelope does, so "dispatched" (sent, not confirmed) ends it as partial and anything not ok as failed.
bool finishOperation(AsyncOp& self, Json env);
// Answers a request `frames` game frames from now, with the envelope `verify` builds then. For an operation whose
// effect cannot be told on the frame that asked for it (the game applies a heading, a position, a camera on a later
// frame, and a running task may undo it): the handler applies the change and returns this. The pipe holds the
// request meanwhile; nothing else waits.
Json settleLater(const std::string& op, const std::string& provider, const std::string& target, int connId, uint64_t connGen,
                 int frames, std::function<Json()> verify);
// The same for an effect that may be there sooner: looked at in every frame, answered as soon as it is verified, after `frames` in any case.
Json settleSoon(const std::string& op, const std::string& provider, const std::string& target, int connId, uint64_t connGen,
                int frames, std::function<Json()> verify);
// Something that was answered as done and did not last: told to every client with its next answer.
void lateNotice(const std::string& text);
// Somebody who stood at `at` when a call answered: watched for `ms` more, and a fall from there is told the same way. 0 ms ends the watch.
void lateFall(Ent e, Vec3 at, double ms);
// The conditions of `holder` ("conds", as in an "until") now: `missing` is the first that does not hold, -1 when all do. false: they cannot be read.
bool condsHold(const Json& holder, int& missing, std::string& err);
Json operationGet(const std::string& id, std::string& err);
Json operationCancel(const std::string& id, std::string& err);
Json operationList();

// ---- Op registry: an engine module adds its operations from its own file --------------------
// A module is one .cpp under engine/ or runtime/ that declares a static OpModule. Nothing else has to be edited:
// build.bat compiles every .cpp in those folders, and the operations appear in `capabilities` and `describe`.
//
//   static Json opThingDo(const Json& req, int connId, uint64_t connGen, std::string& err) { ... return envelope(...); }
//   static const OpModule kThing{"engine.thing", thingAvailable, {
//       {"thing.do", opThingDo, "entity: handle; amount: number", "reads the amount back one frame later", false},
//   }};
//
// An operation that takes frames starts an AsyncOp (operationStart) and returns {"_asyncOpId": id}, or the
// "dispatched" envelope with the id when the request says "async": true; mark it mayPark so the pipe waits for it.
using OpFn = Json (*)(const Json& req, int connId, uint64_t connGen, std::string& err);
struct OpInfo {
    const char* name;
    OpFn fn;
    const char* params = "";        // one line for `describe`: "field: what; field: what"
    const char* verification = "";  // how the answer is confirmed, or "none: dispatch only"
    bool mayPark = false;           // can answer with an async operation
    // Looks at the request before anything else, also where the operation cannot run here: a request that is wrong is
    // refused the same in the simulator, in another game build and in the game. false with err set refuses it.
    bool (*judge)(const Json& req, std::string& err) = nullptr;
};
struct OpHooks {
    void (*tick)(double deadlineMs) = nullptr;                    // every game frame, inside the frame budget
    void (*disconnect)(int connId, uint64_t connGen) = nullptr;   // a client went away: release what it held
    void (*shutdown)() = nullptr;                                 // the addon unloads (plugins reload, the game quits)
    bool always = false;                                          // tick also in a frame whose time is used up: a frame without it shows in the picture
};
struct OpModule {
    OpModule(const char* provider, bool (*available)(std::string* why), std::initializer_list<OpInfo> ops, OpHooks hooks = {});
};
const OpInfo* findRegisteredOp(const std::string& op);

// ---- Protocol 4 Pipe Op Dispatch ------------------------------------------------------------
// Returns true if `op` was handled by the Protocol 4 runtime (sync result in `out` or error in `err`).
// If `asyncOut` is non-empty, caller can return it or park; for v1 most ops return either immediate
// envelope or an operation handle, and long ops like teleport/spawn/metaped.strip run synchronously
// within bounded non-blocking steps or via operation.* / parked wait.
bool isRuntimeOp(const std::string& op);
bool isAsyncRuntimeOp(const std::string& op);
// Start a parked Protocol 4 op that steps on frames until done (returns an opaque token id).
bool startRuntimeOp(const std::string& op, const Json& req, int connId, uint64_t connGen,
                    std::string& opIdOut, Json& immediateOut, std::string& err);
bool pollRuntimeOp(const std::string& opId, Json& resultOut, std::string& errOut);
void cancelRuntimeOp(const std::string& opId);
Json dispatchRuntimeOp(const std::string& op, const Json& req, int connId, uint64_t connGen, std::string& err);
// What the simulator's ViceHook.dll answers in place of the game's memory. false: it has no answer, or this is the game.
bool simAnswers(const std::string& op, const Json& req, Json& res, std::string& err);

// ---- Subsystem Handlers (implemented in engine/*.cpp & runtime/*.cpp) -----------------------
// Capabilities
Json opCapabilities();
Json opDescribe(const Json& req, std::string& err);
Json opRuntimeStats();

// Ledger, Entities, Spawning, World, Ground/Teleport
bool entityExists(Ent e);
std::string entityKind(Ent e);
Json inspectEntityData(Ent e);
bool deleteEntitySafe(Ent e, std::string& why);
Json opEntityResolve(const Json& req, std::string& err);
Json opEntityInspect(const Json& req, std::string& err);
Json opEntityInspectMany(const Json& req, std::string& err);
Json opEntityTrack(const Json& req, std::string& err);
Json opEntityRelease(const Json& req, std::string& err);
Json opEntityDelete(const Json& req, std::string& err);
Json opEntityDeleteSettled(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opEntityMove(const Json& req, std::string& err);
Json opEntityFace(const Json& req, std::string& err);
// The same, answered a frame later: what a client gets. (Callers inside the addon that place many entities in one
// frame use the immediate forms above and verify as a whole.)
Json opEntityMoveSettled(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opEntityFaceSettled(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opEntityFreeze(const Json& req, std::string& err);
Json opEntityHeal(const Json& req, std::string& err);
Json opLedgerList(const Json& req);
Json opLedgerDelta(const Json& req);
Json opLedgerPrune();
Json opSpawnCreate(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opSpawnMany(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opSpawnList(const Json& req);
Json opWorldDiscover(const Json& req, std::string& err);
// Ground height under (x, y): requests collision there and probes it. false while it isn't streamed in.
bool sampleGroundZ(float x, float y, float* zOut, bool* waterOut);
// How far above the ground an entity of this kind is put so that it stands on it: a ped's position is its middle.
float groundLift(const std::string& kind);
float standHeight(Ent e);  // the same for one entity: a dog stands lower than a person
bool floorNear(Vec3 at, float& z);
bool feetOnFloor(Vec3& at, float* aboveOut = nullptr);

// Where the player is and which way the view points, for placing and turning things "in front of me".
struct ViewFrame {
    bool ok = false;          // the player ped could be read
    bool fromCamera = false;  // camPos and viewYawDeg are the gameplay camera's; otherwise the player ped's
    Vec3 playerPos{};
    float playerHeadingDeg = 0;
    Vec3 camPos{};
    float viewYawDeg = 0;     // 0 = north, counter-clockwise, like a heading
};
ViewFrame readViewFrame();
// A "facing" request: "me", "camera", "oppositeView" (everyone turned against the view direction) or [x, y, z].
struct Facing {
    enum Mode { None, Point, Fixed } mode = None;
    Vec3 point{};
    float deg = 0;
};
bool parseFacing(const Json* spec, const ViewFrame& view, Facing& out, std::string& err);
float facingHeadingDeg(const Facing& f, Vec3 from, float fallbackDeg);
Json opWorldGround(const Json& req, std::string& err);
Json opWorldTeleport(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opWorldScenarios(const Json& req, std::string& err);
Json opWorldPools(const Json& req, std::string& err);

// MetaPed, Looks, Body, Vehicle Mods & Presets
bool metapedAvailable(std::string* why = nullptr);
bool looksAvailable(std::string* why = nullptr);
bool bodyAvailable(std::string* why = nullptr);
bool vmodsAvailable(std::string* why = nullptr);
bool presetsAvailable(std::string* why = nullptr);
Json opMetaPedInspect(const Json& req, std::string& err);
Json opMetaPedComponents(const Json& req, std::string& err);
Json opMetaPedProbe(const Json& req, std::string& err);
Json opMetaPedEquip(const Json& req, std::string& err);
Json opMetaPedRemove(const Json& req, std::string& err);
Json opMetaPedStrip(const Json& req, std::string& err);
Json opMetaPedRestore(const Json& req, std::string& err);
Json opMetaPedBatch(const Json& req, std::string& err);
Json opLooksList(const Json& req, std::string& err);
Json opLooksApply(const Json& req, std::string& err);
Json opLooksCopy(const Json& req, std::string& err);
Json opBodySchema(const Json& req, std::string& err);
Json opBodyRead(const Json& req, std::string& err);
Json opBodyApply(const Json& req, std::string& err);
Json opBodyReset(const Json& req, std::string& err);
Json opVehicleParts(const Json& req, std::string& err);
Json opVehicleSlots(const Json& req, std::string& err);
Json opVehicleFit(const Json& req, std::string& err);
Json opVehicleRemovePart(const Json& req, std::string& err);
Json opVehiclePresets(const Json& req, std::string& err);
Json opVehicleApplyPreset(const Json& req, std::string& err);
Json opVehiclePaint(const Json& req, std::string& err);
Json opVehicleSnapshot(const Json& req, std::string& err);
Json opVehicleRestore(const Json& req, std::string& err);
Json opPolicySet(const Json& req, std::string& err);
Json opPolicyGet(const Json& req, std::string& err);
void tickAppearancePolicies();

// Protagonists: player control between Jason and Lucia (engine/protagonists.cpp)
bool protagonistAvailable(std::string* why = nullptr);
Json opProtagonistSwitch(const Json& req, int connId, uint64_t connGen, std::string& err);

// Tasks, Scenarios, Blips, Camera, Groups, Rules
bool cameraAvailable(std::string* why = nullptr);
bool blipsAvailable(std::string* why = nullptr);
void cameraForceReleaseAll();
bool cameraDirected();  // a camera of cam.* is on the screen or held
void cameraReleaseForConn(int connId, uint64_t connGen);
void groupsClearAll();
Json opPedHold(const Json& req, std::string& err);
Json opPedRelease(const Json& req, std::string& err);
Json opPedFace(const Json& req, std::string& err);
Json opPedScenario(const Json& req, std::string& err);
Json opPedScenarioState(const Json& req, std::string& err);
Json opPedStop(const Json& req, std::string& err);
Json opPedDrive(const Json& req, std::string& err);
Json opPedFly(const Json& req, std::string& err);
Json opPedBehavior(const Json& req, std::string& err);
// Keeps a ped from fleeing or panicking: blocks ambient event reactions, keeps its task, and switches flee-from-combat
// off. Returns how many calm natives this build has and took. `freeze` also pins it in place.
int applyPedCalm(Ent ped, bool freeze);
Json opPedCalm(const Json& req, std::string& err);
Json opEntityAttach(const Json& req, std::string& err);
Json opEntityDetach(const Json& req, std::string& err);
Json opEntityAttachments(const Json& req, std::string& err);
Json opBlipAdd(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opBlipUpdate(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opBlipRemove(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opGroupCreate(const Json& req, std::string& err);
Json opGroupApply(const Json& req, std::string& err);
Json opGroupLayout(const Json& req, std::string& err);
Json opGroupInspect(const Json& req, std::string& err);
Json opGroupDestroy(const Json& req, std::string& err);
Json opSceneStart(const Json& req, std::string& err);
Json opSceneStatus(const Json& req, std::string& err);
Json opSceneStop(const Json& req, std::string& err);
Json opCameraAcquire(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opCameraLookAt(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opCameraStatus(const Json& req, std::string& err);
Json opCameraRelease(const Json& req, int connId, uint64_t connGen, std::string& err);

// Script VM, Script Objects, Anim/AnimScene, Scenario Points, Probes, Tracing
bool scriptVmAvailable(std::string* why = nullptr);
bool scriptObjectsAvailable(std::string* why = nullptr);
Json opScriptThreads(const Json& req, std::string& err);
Json opScriptDescribe(const Json& req, std::string& err);
Json opScriptStart(const Json& req, std::string& err);
Json opScriptStatus(const Json& req, std::string& err);
Json opScriptStop(const Json& req, std::string& err);
Json opScriptTypes(const Json& req, std::string& err);
Json opScriptType(const Json& req, std::string& err);
Json opObjectDescribe(const Json& req, std::string& err);
Json opObjectRelease(const Json& req, std::string& err);
// The engine methods of a managed object's type: slot, name hash, argument and result cells.
Json opObjectMethods(const Json& req, std::string& err);
// Calls an engine method of the managed object at obj (this is added in front of args). method: a name ("SetEntity"),
// its hash ("0x..."), or a slot number. out16 receives the result cells; info describes the method that ran.
bool engineMethodCall(uint64_t obj, const Json& method, const uint64_t* args, size_t nargs, uint64_t* out16, Json& info, std::string& err);
// An object that a native without arguments makes, kept alive for a module: made, where it is on this frame (0: nowhere), let go.
bool heldMake(uint64_t native, uint64_t (&holder)[4], std::string& why);
uint64_t heldAt(const uint64_t (&holder)[4]);
void heldDrop(uint64_t (&holder)[4]);
Json opAnimDictionary(const Json& req, std::string& err);
Json opAnimPlay(const Json& req, std::string& err);
Json opAnimState(const Json& req, std::string& err);
Json opAnimSceneDescribe(const Json& req, std::string& err);
Json opAnimSceneCreate(const Json& req, std::string& err);
Json opAnimSceneBind(const Json& req, std::string& err);
Json opAnimSceneStart(const Json& req, std::string& err);
Json opAnimSceneState(const Json& req, std::string& err);
Json opAnimSceneStop(const Json& req, std::string& err);
Json opScenarioFind(const Json& req, std::string& err);
Json opScenarioInspect(const Json& req, std::string& err);
Json opScenarioUse(const Json& req, std::string& err);
Json opProbePlan(const Json& req, std::string& err);
Json opProbeRun(const Json& req, std::string& err);
Json opTraceStart(const Json& req, int connId, uint64_t connGen, std::string& err);
Json opTraceStatus(const Json& req, int connId, uint64_t connGen);
Json opTraceStop(const Json& req, int connId, uint64_t connGen, std::string& err);
void traceRecordOp(const std::string& op, const Json& req, const Json& res, bool ok);
void traceReleaseForConn(int connId, uint64_t connGen);

// Helper for parsing entity from a request field ("entity", "ped", "vehicle", "target")
bool parseReqEnt(const Json& req, const char* field, Ent& out, std::string& err);
// Helper for parsing [x,y,z] vector from request
bool parseReqVec3(const Json& req, const char* field, Vec3& out, std::string& err);

}  // namespace ks
