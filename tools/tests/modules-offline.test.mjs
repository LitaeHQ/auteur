// Every language module through the real MCP server, with no game: help names each call, each module's own checks hold,
// each documented example runs, and nothing is sent to a game. A module needs no server test of its own for that; its own
// test file is for its numbers, its refusals and its output.
//
// AUTEUR_ONLY=<module>,<module> tries only those.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Before the language is loaded: it reads what somebody saved on this computer, and some examples save.
const pipe = 'auteur-modules-offline-' + process.pid, data = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-modules-offline-'));
test.after(() => fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
Object.assign(process.env, { AUTEUR_PIPE: process.platform === 'win32' ? '\\\\.\\pipe\\' + pipe : path.join(os.tmpdir(), pipe), AUTEUR_DATA: path.join(data, 'here'), AUTEUR_SETUP: data, AUTEUR_CAPTURES: path.join(data, 'captures'), AUTEUR_BENCH: '1', AUTEUR_OFFLINE: '1' });
const { MODULES } = await import('../../mcp/lang/modules.mjs'), { API } = await import('../../mcp/lang/api.mjs');

// What may stand in the way of a check or an example here, and nothing else may: the game, a program that is not built or
// downloaded, the knowledge data (local files: a fresh clone has none), or a value that the example takes from an earlier one.
const GAME = /Can't reach the game|game is not (running|reachable)|no connected game|player is not in the world yet|a connected protocol-4 addon|needs the engine's|the addon that is running|the capture helper, which is not built|need vicerpf|needs the game: /;
const facts = fs.existsSync(new URL('../../mcp/knowledge/data/facts.json', import.meta.url));
const DATA = facts ? /reading '[^']*(@| )[^']*'\)|is not in the knowledge|knowledge base/
  : /Cannot read properties of undefined|knowledge base|Unknown kind|No \w+ (called|named)|no native named|on this machine yet|not built on this machine|=> false|It was not so|"sig":"undefined"/;
const missing = new RegExp(`ERROR: (?:ReferenceError: )?(?!(?:${[...new Set(API.map(e => e.name.split('.')[0]))].join('|')})\\b)\\w+ is not defined`);
// These examples show what is answered when there is no game, or one that is not good enough.
const REFUSES = new Set(['game.handoff', 'game.readiness', 'blocking.walkPlan', 'aisle.check', 'camRoute.plan', 'observations.budget', 'setLayout.rehearse', 'anim.sequence', 'anim.motion', 'layoutSolve.check', 'storyRehearsal.review']);
// Examples that need something else: a file of the game, an own call that somebody saved, or what was filmed on this computer.
const ELSE = new Set(['game.log', 'game.recipeCard', 'game.castRecipe', 'hooks.methods', 'film.video', 'film.compare', 'film.takes']);
// A check for the game or the simulator (`in`) is run there.
const LIVE = /\bgame\b|\bsim\b/;
// These need it as well, and answer false without saying so.
const UNSAID = new Set(['the next script finds and uses it', 'setup.get: a game answers', 'readiness: distinguish simulator and matching game player evidence without executing a take']);

// What people ask, and the call that help has to come with. With source kinds: only what can be done with those files.
const ASKED = [
  ["Check the supplied RGBA PNG for straight versus premultiplied alpha using the provided composites on several backdrops.", 'alphaDesk.schema'],
  ["From the existing measured marker tracks, solve a rigid body and turn it over as an editable Blender proxy.", 'bodySolve.plan'],
  ["From the existing measured marker tracks, solve a rigid body and turn it over as an editable Blender proxy.", 'bodySolve.plan', ['pinned-motion-batches']],
  ["Keep our original delivery sample addresses after 3:2 pulldown for a witnessed editable cut, not another capture.", 'cadenceReview.plan'],
  ["Keep our original delivery sample addresses after 3:2 pulldown for a witnessed editable cut, not another capture.", 'cadenceReview.plan', ['hard-cadence-movie', 'trusted-pulldown-recipe', 'native-stereo-wav']],
  ["Repair occluded coverage in this authored camera edit using permitted camera offsets and alternate cut frames.", 'cameraEditorial.repair'],
  ["Find an authored timed dolly through moving scenery without occluding its line of sight.", 'chaseRoute.plan'],
  ["Vectorize the supplied PNG matte into editable SVG contours and keep the holes and fine bridges.", 'contourProof.schema'],
  ["Compare these supplied camera schedules for look room and match on action before we deliver portrait and wide.", 'cutAudition.plan'],
  ["Pack the supplied PNG texture tiles into a texture atlas with explicit mipmaps and no tile bleed.", 'filteredAtlas.schema'],
  ["Check the supplied consecutive native SDR source frames for a local luminance oscillation on the same pixels.", 'framePulse.schema'],
  ["Grade these supplied SDR reference plates and verify held-out dailies with protected controls.", 'gradeDailies.schema'],
  ["Recover look room at an authored portrait cut with only a local crop shift.", 'cutAudition.plan'],
  ["Can you verify the supplied packed GLB material and check the normal map and roughness lighting response against these witnesses?", 'materialWitness.schema'],
  ["Pack these supplied named object ID coverage masks into a Cryptomatte EXR without dropping overlapping ranks.", 'matteLedger.schema'],
  ["Use our supplied native PNGs from fixed calibrated views to triangulate the moving 3D markers, with a withheld third camera.", 'motionWitness.plan'],
  ["Use our supplied native PNGs from fixed calibrated views to triangulate the moving 3D markers, with a withheld third camera.", 'motionWitness.plan', ['pinned-marker-view-stills']],
  ["Find which supplied original source matches these actual proxy frames and return witnessed native frame addresses.", 'pictureMatchback.schema'],
  ["Match on action across two independent supplied camera plates using colored stage markers and native cuts.", 'plateMatch.plan'],
  ["Refresh my First Look editorial timeline after stale scope. Keep unrelated clips and cut addresses.", 'reviewRelay.schema'],
  ["Verify the detached signatures on our review archive against the pinned recipient policy and technical role quorum.", 'reviewSeal.plan'],
  ["Verify the detached signatures on our review archive against the pinned recipient policy and technical role quorum.", 'reviewSeal.plan', ['review-archive', 'trusted-review-policy']],
  ["Use supplied calibrated depth to resolve staging floor gaps and separate exploratory placement from an offline layout handoff.", 'sceneDocket.schema'],
  ["Extract a view-only screening copy of one approved window from our review archive, no source takes.", 'screeningWindow.plan'],
  ["Extract a view-only screening copy of one approved window from our review archive, no source takes.", 'screeningWindow.plan', ['review-archive']],
  ["I have an authored set and supplied unlabeled survey marks; I need to restage the motif with a clear doorway route and an offline handoff.", 'setJourney.plan'],
  ["Audit a supplied original movie for visible prop movement and recovery while protecting my fixed reference card.", 'takeWitness.plan'],
  ["Use our original movie to verify the green gantry card visibly shifts left, lifts and returns clear, with fixed references.", 'takeWitness.plan'],
  ["Check the attached video: that orange prop travels across the floor before it leaves the frame, and the stationary markers are the controls.", 'takeWitness.plan'],
  ["Did the cart move in the delivered recording and disappear from view while the background stayed unchanged?", 'takeWitness.plan'],
  ["Use my Take Witness report for a native trim with independently supplied audio.", 'witnessedCut.plan'],
];

const only = process.env.AUTEUR_ONLY?.split(','), modules = MODULES.filter(m => !only || only.includes(m.name));
const own = new Set(modules.flatMap(m => m.api.map(e => e.name))), entries = API.filter(e => !only || own.has(e.name));

const called = e => e.name.split(/[ (]/)[0];  // "story.pass / leave / fail" is asked as story.pass; Ped.pose is shown as ped.pose(
const work = [
  ...(only ? [] : ASKED).map(([goal, call, sources]) => ({ what: `asked: ${goal}`, tool: 'help', args: sources ? { goal, scope: 'supplied', sources } : { goal },
    judge: (text, r) => !r.isError && (sources ? JSON.parse(text).stages[0].route.method === call : text.includes(call)) })),
  ...entries.map(e => ({ what: `help ${e.name}`, tool: 'help', args: { goal: called(e) }, judge: (text, r) => !r.isError && text.toLowerCase().includes(called(e).replace(/^[A-Z]\w*(?=\.)/, '').toLowerCase()) })),
  ...modules.flatMap(m => m.checks.filter(c => !LIVE.test(String(c.in)) && !UNSAID.has(c.name)).map(c => ({ what: `check ${m.name}: ${c.name}`, kind: 'check', tool: 'run', args: { code: c.code, timeout_s: c.timeoutS ?? 60 },
    judge: (text, r) => (r.isError ? GAME.test(text) || DATA.test(text) : /(^|\n)=> true\b/.test(text) || GAME.test(text) || (!facts && DATA.test(text))) }))),
  ...entries.map(e => ({ what: `example ${e.name}`, kind: 'example', of: called(e).split('.')[0], tool: 'run', args: { code: e.example },
    judge: (text, r) => ELSE.has(e.name) || (r.isError ? GAME.test(text) || DATA.test(text) || missing.test(text)
      : REFUSES.has(e.name) || (!facts && DATA.test(text)) || !/^=> \{\s*(?:"[^"]+": ?[^{["]*,\s*)*"state": ?"(blocked|failed|violated|refused[\w-]*|contradicted|invalid)"/m.test(text)) })),
];

// An example may need what the one before it saved (setup.note after setup.save), so those of one namespace go to one server, in order.
const roots = [...Map.groupBy(work.filter(w => w.of), w => w.of).values()].sort((a, b) => b.length - a.length), loads = [0, 0];
for (const jobs of roots) { const i = loads[0] <= loads[1] ? 0 : 1; loads[i] += jobs.length; for (const w of jobs) w.server = i; }
work.filter(w => !w.of).forEach((w, n) => { w.server = n; });

// A picture that comes back is one, of the kind it says.
const isPicture = c => { const b = Buffer.from(c.data, 'base64'); return c.mimeType === 'image/png' ? b.readUInt32BE(0) === 0x89504e47 && b.includes('IEND') : c.mimeType === 'image/jpeg' && b.readUInt16BE(0) === 0xffd8; };

test('every module: help names its calls and answers what people ask, its checks hold, its examples run, and nothing goes to a game', { timeout: 240000 }, async () => {
  const wrong = [], ran = { check: 0, example: 0 }, servers = [];
  // Every server has a data folder of its own, for some examples save something, and always the same work.
  for (let i = 0; i < (only ? 1 : 2); i++) { process.env.AUTEUR_DATA = path.join(data, String(i)); servers.push(await import('../mcp-call.mjs?modules-offline-' + i)); }
  await Promise.all(servers.map(async ({ call, close }, i) => {
    try {
      for (const job of work.filter(w => w.server % servers.length === i)) {
        const r = await call(job.tool, job.args), text = (r.content ?? []).filter(c => c.type === 'text').map(c => c.text).join('\n');
        const pictures = (r.content ?? []).filter(c => c.type === 'image');
        if (!job.judge(text, r) || !pictures.every(isPicture) || r._meta?.requests > 0) wrong.push(`${job.what} (${r._meta?.requests ?? 0} requests): ${text.slice(0, 300)}`);
        else if (job.kind && !r.isError) ran[job.kind]++;
      }
    } finally { close(); }
  }));
  assert.deepEqual(wrong, []);
  // Everything could also end as "needs the game" by mistake.
  if (!only) assert.ok(ran.check >= (facts ? 95 : 80) && ran.example >= (facts ? 550 : 500), `only ${ran.check} checks and ${ran.example} examples ran`);
});
