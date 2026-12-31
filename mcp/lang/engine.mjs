// The GTA language: runs a script against the game. The names a script can use are listed in api.mjs; this file
// implements them. One Engine serves every script of a session (it keeps the pipe, the natives database and the
// knowledge base loaded); each script gets its own Session (logs, pictures, checks, stop flag).
//
// How it stays general: nothing here is written per vehicle, weapon or place. Things are found through the
// knowledge base; what the game can be asked comes from the natives database; what is safe comes
// from what has run before (learned.mjs); work that belongs inside the game (asking many entities at once, waiting
// for a condition, repeating something every frame) is handed to the addon as one request.
import { thingNamed } from '../knowledge/thing_names.mjs';
import { strangers, numberFirst, lostPerson, nearestOf, textForOptions } from './options.mjs';
import { accept, judged } from './accepts.mjs';
import { Besides, reads } from './besides.mjs';
import { awaitable } from './awaitable.mjs';
import { onOff, onlyNumbers } from './onoff.mjs';
import { oneOrAll, noLostOptions, whose, aName, nameOrOptions } from './given.mjs';
import { versionNamed } from '../knowledge/vehicle_versions.mjs';
import { methodName, joaatExact } from './method_names.mjs';
import vm from 'node:vm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { API, byName } from './api.mjs';
import { Bridge, GameError, GameLostError } from '../bridge.mjs';
import { withLook } from '../knowledge/look_parts.mjs';
import { Natives, buildCalls, readCalls, buildTemplate, readTemplate, buildCondition, modelKey, hex } from '../natives.mjs';
import * as files from '../gamefiles.mjs';
import { operations } from './api.mjs';
import { MODULES, MODULE_PROBLEMS } from './modules.mjs';
import { setRunningBuild } from '../knowledge/build_data.mjs';
import { updates } from '../adapt.mjs';
import { Observed } from './observed.mjs';
import { Learned } from './learned.mjs';
import { Stays } from '../resident/client.mjs';
import * as mistakes from './mistakes.mjs';
import { TURNS } from './attitude.mjs';
import { everyday } from './plain_models.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RAD = 180 / Math.PI;
const AsyncFunction = (async () => {}).constructor;
const round = (x, d = 2) => (typeof x === 'number' && Number.isFinite(x) ? Number(x.toFixed(d)) : x);
const lower = s => String(s).toLowerCase();
const deg = rad => round(((rad * RAD) % 360 + 360) % 360, 1);
// How a thing or a weapon is called in what is told besides (besides.mjs).
const NAMES = { model: h => files.modelName(modelText(h)) || null, weapon: h => files.weaponList().find(w => w.hash === h)?.name ?? null };
const modelText = m => (typeof m === 'number' ? '0x' + m.toString(16).toUpperCase() : m);

// fix: what to do instead, as a line that runs, or a function that makes it of the line that failed (mistakes.mjs).
export class GtaError extends Error {
  constructor(message, { fix, line } = {}) { super(message); if (fix) this.fix = fix; if (line) this.line = line; }
}

// Indexes read only when a script asks for them: the game's decompiled scripts and its animation clip catalogue.
// Either may be absent on a machine (not exported yet): the module then answers "not indexed", never throws.
const lazy = file => { let p; return () => (p ??= import('file:///' + path.join(HERE, '..', 'knowledge', file).replace(/\\/g, '/')).catch(() => null)); };
const scriptsIndex = lazy('scripts_index.mjs');
const clipsIndex = lazy('clips_index.mjs');

// Natives known to stop the game before anything was learned here. What the game itself teaches is in learned.mjs.
const REFUSED = [
  { re: /^GET_CLOSEST_(VEHICLE|PED)$/, why: 'it faults or hangs the game while the world around the point is still streaming in (it stopped the game twice). Use world.scan() / world.vehicles() / world.peds(): they read the game\'s own lists.' },
];

// Driving styles: the flags and aggressiveness for the game's drive tasks. See THIRD_PARTY_NOTICES.md for autodrive.cpp (MIT).
const STYLES = { calm: { flags: 786603, aggression: 0 }, fast: { flags: 786468, aggression: 0.5 },
  aggressive: { flags: 1074528293 | 256 | 512 | 2097152, aggression: 1 }, offroad: { flags: 786468 | 256 | 512 | 2097152 | 4194304, aggression: 1 } };

const SEATS = { driver: -1, pilot: -1, passenger: 0, copilot: 0, 'front passenger': 0 };
const cellsOf = handle => { const m = /^(0x[0-9a-f]+):(0x[0-9a-f]+)$/i.exec(String(handle)); return m ? [m[1], m[2]] : null; };

// Natives and operations that ask and do not act, for game.addressed().
const ADDRESS_READS = /^_?(GET|IS|HAS|DOES|CAN|WAS|ARE|HAVE|COUNT|FIND)_|^_?NETWORK_(GET|IS|HAS|DOES)_/;
// An operation directs the entity it names only when it is one of these (the others inspect, list or wait).
const ADDRESS_ACT_OPS = new RegExp('^(?:anim\\.play(?::(?:play|stop))?|(?:' + ['animscene.bind', 'animscene.start', 'body.apply', 'body.reset',
  'entity.attach', 'entity.detach', 'entity.face', 'entity.freeze', 'entity.heal', 'entity.move', 'entity.delete', 'group.apply', 'looks.apply', 'looks.copy',
  'metaped.equip', 'metaped.remove', 'metaped.strip', 'metaped.restore', 'metaped.batch', 'ped.behavior', 'ped.calm', 'ped.drive', 'ped.face', 'ped.fly',
  'ped.giveWeapon', 'ped.hold', 'ped.release', 'ped.scenario', 'ped.stop', 'scenario.use', 'scene.start', 'world.teleport', 'vehicle.applyPreset', 'vehicle.fit',
  'vehicle.paint', 'vehicle.removePart', 'vehicle.restore'].map(o => o.replace('.', '\\.')).join('|') + ')(?::.*)?)$');

// Where the time of a script went, by request and in sleep, for the tools that make the checks faster (AUTEUR_SPENT=1).
// Requests that were on their way side by side count each in full.
const SPENT = process.env.AUTEUR_SPENT === '1';
const spend = (s, what, since) => { if (!SPENT) return; const at = (s.spent ??= new Map()).get(what) ?? [0, 0]; s.spent.set(what, [at[0] + 1, at[1] + Date.now() - since]); };
// The same by the calls that stand in the script: how long each took, its requests, and what it waited in. Calls side by side share both.
const meter = (s, key) => {
  if (!SPENT) return null;
  const t0 = performance.now(), calls = s.calls, was = new Map(s.spent), list = (s.took ??= new Map()).get(key) ?? s.took.set(key, []).get(key);
  return () => { if (list.length < 200) list.push({ ms: Math.round((performance.now() - t0) * 10) / 10, requests: s.calls - calls, in: Object.fromEntries([...(s.spent ?? [])].map(([k, [n, ms]]) => [k, [n - (was.get(k)?.[0] ?? 0), ms - (was.get(k)?.[1] ?? 0)]]).filter(([, v]) => v[0])) }); };
};

export class Engine {
  constructor() {
    this.bridge = new Bridge();
    this.natives = new Natives();
    this.knowledge = undefined;  // the module, or null when it isn't there
    this.routines = new Map();
    this.running = new Map();
    this.sessions = new Set();   // the scripts running now
    this.jobPlans = new Map();   // game-side jobs started here: how to read their results
    this.als = new AsyncLocalStorage();
    this._shared = null;
    this._activeScripts = 0;
    this._helloKey = null;
    this._kbAttachedKey = null;
    this.playerHandle = null;
    this._lastLearnedSave = 0;
    this.stays = new Stays(this.bridge);  // what goes on in the game without an agent
    process.once('exit', () => { try { this.learned?.save(); } catch { /* exiting */ } });
  }

  #saveLearned(force = false) {
    if (!this.learned || !this.learned.dirty) return;
    const now = Date.now();
    if (!force && now - this._lastLearnedSave < 2000) return;
    this.learned.save();
    this._lastLearnedSave = now;
  }

  async hello() {
    await this.bridge.connect();
    let h = this.bridge.hello;
    if (!h) h = this.bridge.hello = await this.bridge.request('hello');
    if (this._updateFor !== h.instance) { this._updateFor = h.instance; this.updated = await updates(this.bridge).catch(() => null); if (this.updated?.words.length) this.updateNote = [...this.updated.words, this.updated.next].filter(Boolean).join(' '); }
    if (!this.natives.load(h.game_build)) {
      // Not a mistake of the script: what is only known still answers, and game.adapt() works (adapt.mjs).
      throw Object.assign(new GameError(`The game is build ${h.game_build}, and Auteur has no table of its natives yet: the game was updated. await game.adapt() reads the game's own program, makes the table and finds the addresses the addon needs, in one call (docs/new-build.md).`), { unknownBuild: h.game_build, fix: 'return await game.adapt()' });
    }
    setRunningBuild(h.game_build);  // the clips and scripts that answer are this build's
    if (!this.observed || this.observed.build !== String(h.game_build)) {
      if (this.observed) {
        this.knowledge = undefined;
        this.knowledgeStamp = Date.now();
        this._kbAttachedKey = null;
      }
      this.observed = new Observed(h.game_build);
      this.learned = new Learned(h.game_build);
      if (this.knowledge) this.observed.applyTo(this.knowledge);
    }
    const key = `${h.instance || ''}:${h.pid || ''}:${h.game_build || ''}`;
    if (this._helloKey !== key) {
      // Another game process than the one the last script talked to: everything that script left in the world is
      // gone with the old one, and the next script is told so.
      if (this._helloPid && h.pid && this._helloPid !== h.pid) this.restartedNote = `NOTE: the game was restarted since the last script (process ${this._helloPid} then, ${h.pid} now): what earlier scripts spawned, named or changed is gone, the player is wherever the game put them, and state.get() starts empty.`;
      this._helloPid = h.pid;
      this._helloKey = key;
      this.playerHandle = h.player || null;
      // What the journal says about game processes that stopped inside a native: learned once, refused from then on.
      this.justLearned = this.learned.takeJournal(files.diedInside(h), id => { const n = this.natives.byId(id); return n ? n.name : null; });
      // And about game processes that ended with operations under way: which ones, and whether the launcher logged a crash.
      this.justEnded = this.learned.takeEndings(files.deadProcesses(h, { exceptPid: h.pid }).map(d => ({ ...d, unfinished: d.unfinished.map(u => ({ ...u, op: files.requestOp(u.request) })) })));
    } else if (h.player && !this.playerHandle) {
      this.playerHandle = h.player;
    }
    const kbKey = `${this.knowledgeStamp || 0}:${this.natives.build}`;
    if (this.knowledge && this._kbAttachedKey !== kbKey) {
      this.knowledge.attach({ natives: this.natives, trust: n => this.trust(n) });
      this._kbAttachedKey = kbKey;
    }
    return h;
  }

  evidence() {
    const build = this.bridge.hello?.game_build;
    const warnings = [this.learned?.legacy, this.learned?.warning, this.observed?.warning].filter(Boolean);
    let verified;
    if (build != null) {
      const source = this.knowledge?.status().gameData?.build;
      if (source && String(source) !== String(build)) warnings.push('Game data ' + source + ' differs from runtime ' + build + '. Compatibility unverified. Check live values before relying on file figures.');
      try {
        const file = path.join(process.env.AUTEUR_DATA || path.join(HERE, '..', 'data'), 'verified-' + build + '.json');
        const st = fs.statSync(file);
        let v;
        if (this._verifiedCache && this._verifiedCache.file === file && this._verifiedCache.mtimeMs === st.mtimeMs && this._verifiedCache.size === st.size) {
          v = this._verifiedCache.data;
        } else {
          v = JSON.parse(fs.readFileSync(file, 'utf8'));
          this._verifiedCache = { file, mtimeMs: st.mtimeMs, size: st.size, data: v };
        }
        if (String(v.game_build) !== String(build)) warnings.push('Verification build ' + v.game_build + ' ignored for build ' + build);
        else if (v.format === 2) verified = v;
        else warnings.push('Legacy verification ignored. Run tools/check/verify.mjs for this build.');
      } catch (e) { if (e.code !== 'ENOENT') warnings.push(e.message); }
    }
    return { build, warnings, verified };
  }

  async know() {
    if (this.knowledge === undefined) {
      try {
        const file = path.join(HERE, '..', 'knowledge', 'index.mjs');
        if (!fs.existsSync(file)) throw new Error('no such file');
        this.knowledge = await import('file:///' + file.replace(/\\/g, '/') + (this.knowledgeStamp ? '?' + this.knowledgeStamp : ''));
        await this.knowledge.ready();
        if (this.observed) this.observed.applyTo(this.knowledge);
        if (this.natives.list.length) {
          this.knowledge.attach({ natives: this.natives, trust: n => this.trust(n) });
          this._kbAttachedKey = `${this.knowledgeStamp || 0}:${this.natives.build}`;
        }
      } catch { this.knowledge = null; }
    }
    return this.knowledge;
  }

  // How far a native can be relied on, best evidence first.
  trust(name) {
    const n = this.natives.find(name);
    const key = n ? n.name : String(name).toUpperCase();
    const stopped = this.learned && this.learned.isStopped(key);
    if (stopped) return `refused: ${stopped.why}`;
    if (REFUSED.some(r => r.re.test(key))) return 'refused: known to stop the game';
    const runs = this.learned ? this.learned.runs(key) : 0;
    const faults = this.learned ? this.learned.faults(key) : null;
    if (faults && !runs) return `faulted here ${faults.count}x (caught): the arguments were wrong for it`;
    if (runs) return `ran here ${runs}x without a fault` + (n ? `; name ${n.conf}` : '');
    return n ? `unproven here; name ${n.conf}` : 'unknown';
  }

  // what: a record (with pos, model, id or hash), or words. Gives the record to act on. An exact name, model or alias
  // is taken. Words that fit several things about equally are an error that lists them when `strict` (a wrong
  // destination is a wrong result), and otherwise the best is taken and the others are named in the result.
  async resolve(kind, what, { strict = false, kinds } = {}) {
    if (what && typeof what === 'object' && (Array.isArray(what.pos) || what.model || what.id || what.hash)) return what;
    if (typeof what !== 'string' || !what.trim()) throw new GtaError(`Expected the name of a ${kind} (or a record from facts), got ${JSON.stringify(what)}.`);
    // An everyday word is an ordinary passer-by, a uniform, a trade or a plain car, not the model whose name has those letters in it.
    const plain = everyday(kind, what); if (plain) return { ...(kind === 'vehicle' ? (await this.know())?.get(kind, plain) : null), kind, id: plain, model: plain, name: kind === 'vehicle' ? (await this.know())?.get(kind, plain)?.name ?? plain : plain };
    const weaponAliases = { ak: 'Assault Rifle', ak47: 'Assault Rifle', 'ak-47': 'Assault Rifle', 'ak 47': 'Assault Rifle', m4: 'Carbine Rifle', m4a1: 'Carbine Rifle', deagle: 'Heavy Pistol' };
    const trimmed = what.trim();
    const searchTerm = kind === 'weapon' && weaponAliases[lower(trimmed)] ? weaponAliases[lower(trimmed)] : trimmed;
    const q = lower(searchTerm);
    const K = await this.know();
    if (K) {
      const directRec = K.get(kind, q);
      if (directRec) return { ...directRec, kind, id: directRec.id || q, name: directRec.name || what };
      // "gun shop", "the nearest gas station": a kind of place means the nearest one of that kind.
      if (kind === 'place' && !(kinds && !kinds.includes('place')) && K.placeKind?.(what)) {
        const near = await this.here?.().catch(() => null), [r, ...more] = near ? K.all('place', { query: what, near, limit: 4 }).filter(x => Array.isArray(x.pos)) : [];
        if (r) return { ...r, alternatives: more.map(x => `${x.name} (${x.distanceM} m)`) };
      }
      const usable = x => {
        const full = K.get(x.kind, x.id);
        if (!full) return false;
        if (x.kind === 'vehicle' || x.kind === 'ped') return !!(full.model || full.id);
        if (x.kind === 'weapon') return !!(full.hash || full.id);
        if (x.kind === 'place' || x.kind === 'interior' || x.kind === 'area') return Array.isArray(full.pos);
        return false;
      };
      const hits = K.search(searchTerm, { kinds: kinds || [kind], limit: 8 }).filter(usable);
      if (hits.length) {
        const hit = hits[0];
        const rivals = hits.slice(1).filter(x => x.score >= hit.score * (strict ? 0.8 : 0.92));
        if (strict && hit.score < 135 && rivals.length)
          throw new GtaError(`"${what}" fits several ${kind}s about equally: ${[hit, ...rivals].slice(0, 7).map(x => `"${x.name}"${x.summary ? ` (${String(x.summary).split(' · ').slice(0, 2).join(', ')})` : ''}`).join('; ')}. Say which by its exact name, or pass a record from facts.query().`);
        const rec = K.get(hit.kind, hit.id) || {};
        return { ...rec, kind: hit.kind, id: hit.id, name: hit.name, alternatives: rivals.map(x => x.name) };
      }
    }
    throw new GtaError(`No ${kind} called "${what}".` + (K ? nearestOf(what, K.namesOf(kind)) + ` facts.find("${what}") searches by meaning.` : ' The knowledge base is not built yet (node mcp/knowledge/build.mjs --all).'));
  }

  // The names a misspelt one comes nearest to, for the end of an error.
  async nearest(kind, what) { const K = typeof what === 'string' ? await this.know().catch(() => null) : null; return K ? nearestOf(what, K.namesOf(kind)) : ''; }

  // A name that is handed to the game as it is, and that no list here holds: said, because the game may answer it with
  // nothing at all. kinds: where it could stand. A name in none of them can still be right, so this refuses nothing.
  async unheard(log, call, what, kinds) {
    const K = await this.know().catch(() => null), hash = /^0x[0-9a-f]+$/i.test(String(what)) ? '0x' + String(what).slice(2).toUpperCase().padStart(8, '0') : null;
    if (!K || typeof what !== 'string' || kinds.some(k => K.get(k, what) || hash && K.get(k, hash)) || hash?.length > 10 || hash && files.modelName(hash)) return;
    log(`NOTE: ${call}: no list here holds the name "${what}".${nearestOf(what, kinds.flatMap(k => K.namesOf(k)))}`);
  }

  // A piece of clothing: a record from facts (it carries the item's id), an item id ("0x..."), or words.
  async resolveClothing(what) {
    if (what && typeof what === 'object' && (what.id || what.hash)) return what;
    if (typeof what !== 'string' || !what.trim()) throw new GtaError(`Expected a clothing name (or a record from facts.find), got ${JSON.stringify(what)}.`);
    if (/^0x[0-9a-f]{1,8}$/i.test(what.trim())) return { kind: 'clothing', id: what.trim(), name: what.trim() };
    const K = await this.know();
    if (K) {
      const exact = K.get('clothing', what.trim());
      if (exact) return exact;
      const hit = K.search(what, { kinds: ['clothing'], limit: 5 })[0];
      if (hit) return K.get('clothing', hit.id) || { kind: 'clothing', id: hit.id, name: hit.name };
    }
    throw new GtaError(`No clothing called "${what}". facts.find("${what}", { kinds: ["clothing"] }) searches by meaning.`);
  }

  // ---- running scripts ----------------------------------------------------------------------------------
  async #execute(s, code, timeoutMs) {
    let timer;
    this.sessions.add(s);
    this._activeScripts++;
    try {
      // With the game closed a script can still ask what is known (facts, wiki, the decompiled scripts, clips, the
      // natives database): only a call that touches the game fails, with the reason the game could not be reached.
      try { s.h = await this.hello(); } catch (e) { if (!(e instanceof GameError)) throw e; s.offline = e; s.h = { offline: true, protocol: 0 }; if (/\bshot\s*\(/.test(code)) s.h.pid = files.runningGame() || undefined; }
      s.logFrom = s.offline ? 0 : files.logSize(s.h);
      s.deadline = this.bridge.clock() + timeoutMs;  // stands still while the game is paused, as every wait below
      if (!s.offline) await this.#saysWhatStays(s);
      if (this.updateNote) { s.logs.push('NOTE: ' + this.updateNote); this.updateNote = null; }
      if (this.restartedNote && !s.offline) { s.logs.push(this.restartedNote); this.restartedNote = null; }
      for (const p of MODULE_PROBLEMS) s.logs.push(`NOTE: part of the language is missing: ${p}. Its calls are not there (or are their older form) until that file is repaired.`);
      for (const name of this.justLearned || []) s.logs.push(`NOTE: an earlier game session stopped inside the native ${name}: it is refused from now on (native.call("${name}", args, { unsafe: true }) calls it anyway).`);
      this.justLearned = [];
      for (const e of this.justEnded || []) s.logs.push(`NOTE: an earlier game process ended (${e.at}) while ${e.op} was under way${e.crashed ? `, and the launcher's crash log has it: ${e.what}` : ''}. ${e.built && s.h && e.built === s.h.built ? `That was this same build of the addon: it is evidence against ${e.op}, not proof. Say so if you use it, and keep what you do right before and after it small.` : 'That was another build of the addon than the one running now, so it says little about this one.'}`);
      this.justEnded = [];
      // The player's own handle, folded into hello on current addons; only fetch once on older addons that omit it.
      if (s.offline && !this.natives.list.length) this.natives.load();
      // Which ped the player is can change between two scripts without Auteur doing it (the story switches
      // character, the user does): a handle remembered from an earlier script would make `me` mean someone else,
      // silently. So a script that speaks of the player asks once, before its first line; one that does not (a
      // lookup in what is known) pays nothing, and asks only if a call turns out to need the player after all.
      s.player = this.playerHandle || (s.h && s.h.player) || null;
      if (/\b(?:me|spawn|world|vehicle|cam|native|prefab|shot)\b|player/i.test(code)) await this.settle(s);
      if (/\bme\b|player/i.test(code) || !s.player) await this.refreshPlayer(s);
      s.controller.signal.throwIfAborted();
      const shared = this.#sharedScope();
      return await this.als.run(s, async () => {
        const done = new vm.Script(`(async () => {${code}\n})()`, { filename: 'script' }).runInContext(shared.context, { timeout: 10000 });
        const timeout = new Promise((_, reject) => { timer = this.bridge.after(timeoutMs, () => {
          const at = [...s.open].filter(o => o.used && !o.settled).at(-1);
          reject(new GtaError(`The script was stopped after ${Math.round(timeoutMs / 1000)} s${at ? `, while it waited for ${at.key}` : ''}. The run tool takes timeout_s (up to 600), and background: true for a long one; or wait for less.`, { fix: mistakes.howTo(at ? at.key : 'until'), line: at?.line })); s.stop("timeout"); }); });
        const cancelled = new Promise((_, reject) => s.controller.signal.addEventListener('abort', () => reject(s.controller.signal.reason), { once: true }));
        return await Promise.race([done, timeout, cancelled]);
      });
    } catch (e) {
      // What a script that dies must not leave going (a timeline that holds the camera): its owner said how to end it. First
      // nothing more goes out for it: a call it never awaited may still be on its way through the language.
      s.controller.abort(e);
      for (const end of s.onFail || []) await end().catch(() => {});
      throw e;
    } finally {
      for (const end of s.onEnd || []) await end().catch(() => {});  // and what ends with every script, dead or done
      timer?.();
      this.sessions.delete(s);
      this._activeScripts--;
      if (this._activeScripts === 0 && this._shared) {
        const keys = Object.getOwnPropertyNames(this._shared.context);
        if (keys.length !== this._shared.baseKeys.size) {
          for (const k of keys) if (!this._shared.baseKeys.has(k)) delete this._shared.context[k];
        }
      }
    }
  }

  // For up to half a minute after the world appears the game is still placing the player itself (loading picture, fade,
  // opening scene, player frozen): a teleport made then is undone and what is spawned lands in a world not loaded. A script
  // on a game that has just started waits for that to end. Only of a young game, and until it was once seen to have ended:
  // a script with too little time to wait must not say "done" for all that come after it.
  async settle(s) {
    const pid = s.h && s.h.pid;
    if (!pid || s.offline || s.h.simulator || this._settledPid === pid || !this.natives.list.length) return;
    // Said once per game process for every program that connects to it: the first pays, the rest read this file.
    // One file per game: with two games running, a shared one would make each wait again after the other.
    const mark = path.join(os.tmpdir(), `auteur-settled-${Number(pid)}`);
    const run = `${pid} ${s.h.started || ''}`.trim();  // Windows gives a process number out again
    let seen = null;
    try { seen = fs.readFileSync(mark, 'utf8'); } catch { /* nobody yet */ }
    const age = Date.now() - s.h.started, young = s.h.started > 0 ? age < 240000 : s.h.ticks < 20000;  // a loading picture runs at any number of frames
    if (!young || seen === run) { this._settledPid = pid; return; }
    const t0 = Date.now();
    let steady = 0, built = false;
    try {
      const { steps, plan } = buildCalls(this.natives, [{ name: 'GET_IS_LOADING_SCREEN_ACTIVE', args: [] }, { name: 'IS_SCREEN_FADED_IN', args: [] },
        { name: 'PLAYER_PED_ID', args: [] }, { name: '_IS_ENTITY_FROZEN', args: ['$3'] }, { name: 'IS_CUTSCENE_PLAYING', args: [] }]);
      built = true;
      const limit = Math.min(45000, Math.max(0, s.deadline - this.bridge.clock() - 5000));
      while (Date.now() - t0 < limit) {
        s.controller.signal.throwIfAborted();
        const [loading, seen, , frozen, scene] = readCalls(plan, (await this.bridge.request('batch', { steps })).results).map(r => r.result);
        steady = !loading && seen && !frozen && !scene ? steady + 1 : 0;
        if (steady >= 16) break;  // four seconds: it fades in, out and in again before it lets go of the player
        await new Promise(r => setTimeout(r, 250));
      }
      const took = Date.now() - t0;
      if (took > 800) s.logs.push(`NOTE: the game had just started and was still placing the player: this script waited ${(took / 1000).toFixed(1)} s for that${steady >= 16 ? '' : ', and it was not done yet: what it moves or spawns may be undone'}.`);
      if (steady < 16) return;
    } catch (e) { if (s.controller.signal.aborted) throw e; if (built) return; /* else a build without these natives: nothing to wait on */ }
    this._settledPid = pid;
    try { fs.writeFileSync(mark, run); } catch { /* the next program waits again */ }
  }

  // Asks the game which ped the player is now. Once per script: after it the script's handle is known good.
  async refreshPlayer(s) {
    if (s.playerFresh || s.offline || !this.natives.list.length) return;
    s.playerFresh = true;
    try {
      const { steps, plan } = buildCalls(this.natives, [{ name: 'PLAYER_PED_ID', args: [] }]);
      s.calls++;
      s.player = this.playerHandle = readCalls(plan, (await this.bridge.request('batch', { steps })).results)[0].result || null;
    } catch { s.playerFresh = false; }
  }

  async run(code, { timeoutMs = 120000, requestId, whole = false, file, folder } = {}) {
    const s = new Session(this, file, folder);
    code = mistakes.withoutFence(code);
    mistakes.readBefore(code, text => s.note(text));
    if (requestId != null) this.running.set(requestId, s);
    const t0 = Date.now();
    let value, error = null;
    try {
      value = await this.#execute(s, code, timeoutMs);
      // Calls still on their way when the script has returned were never awaited: their results went nowhere.
      value = await mistakes.settle(value);
      await mistakes.leftOpen(s, Math.min(10000, Math.max(0, s.deadline - this.bridge.clock())));
      if (s.flying > 0 || (value && typeof value.then === 'function')) {
        const n = s.flying;
        for (let i = 0; i < 40 && s.flying > 0; i++) await new Promise(r => setTimeout(r, 50));
        s.logs.push(`WARNING: the script ended while ${n || 'a'} game call(s) had not been awaited. Put await in front of every call that touches the game (me.*, spawn.*, world.*, native.*, entity methods): without it you get a Promise, not the value.${/forEach\(\s*async/.test(code) ? ' forEach waits for nothing: for (const x of list) { await ... }' : ''}`);
      }
      mistakes.unsaid(s, value);
    } catch (e) {
      error = this.#errorText(s, e, code);
    } finally {
      if (requestId != null) this.running.delete(requestId);
      s.stop(s.stopped || 'done');
      this.#over(s);
      this.#saveLearned(!!error);
    }
    const said = s.h && !s.offline ? files.logSince(s.h, s.logFrom) : [];
    const also = await s.besides.end();
    // A script that failed part-way may have left things in the world. What it created is in the ledger: said with
    // the error, so the next script can use it or clean it up instead of spawning everything again.
    let left;
    if (error && s.h && !s.offline && !s.lost && s.trail.length) {
      try {
        const r = await this.bridge.request('entity.find', { owner: 'auteur', sort: 'newest', limit: 40 }, { timeout: 4000 });
        const born = (Date.now() - t0) / 1000 + 1;
        left = ((r && r.value && r.value.entities) || []).filter(x => x.ageS <= born).map(x => `${x.id}${x.name ? ` "${x.name}"` : ''} ${files.modelName(x.model) || x.kind}${x.tags && x.tags.length ? ` [${x.tags.join(', ')}]` : ''}`);
      } catch { /* an addon without the ledger search, or a game that just went away */ }
    }
    // What the game did by itself while this ran, or since the script before it (it rode along with the answers).
    if (s.firstRuns && s.firstRuns.size) s.logs.push(`NOTE: first run on this game build of ${[...s.firstRuns].slice(0, 12).join(', ')}${s.firstRuns.size > 12 ? ` and ${s.firstRuns.size - 12} more` : ''}: ${error ? 'look at these first' : 'they returned without a fault, which says the call was accepted, not that it did what its name suggests'}. Check their effect.`);
    const fresh = this.bridge.notices.slice(this.bridge.noticesTold);
    this.bridge.noticesTold = this.bridge.notices.length;
    const notices = fresh.map(n => { const ago = Math.round((Date.now() - n.at) / 1000); return `${ago <= 1 ? 'just now' : ago + ' s ago'}: ${n.text}`; });
    return { ...(notices.length ? { notices } : {}), ...(also.length ? { also } : {}), ...(left && left.length ? { left } : {}), methods: [...s.methods], invoked: [...s.invoked], ...(s.spent && { spent: Object.fromEntries(s.spent) }), ...(s.took && { took: Object.fromEntries(s.took) }), ok: !error, value: error || value === undefined ? undefined : s.texts?.has(value) ? value : ser(value, 0, whole), ...(!error && s.texts?.has(value) ? { text: true } : {}), error, logs: s.logs, said, images: s.images, checks: s.checks, ms: Date.now() - t0, calls: s.calls, natives: s.nativeCalls,
      ...(error ? { trail: trailText(s.trail) } : {}), unconfirmed: unconfirmedOf(s.trail) };
  }

  // The script is over, however it ended: the game gets back what it borrowed (addon/src/runtime/borrowed.cpp). Nobody waits for
  // the answer. When this program is ended instead, the connection drops, and that gives back the same.
  #over(s) {
    if (s.mark && s.h?.borrowed && !s.lost) this.bridge.request('borrowed.over', { by: s.mark }, { timeout: 4000, noConnect: true }).catch(() => {});
  }

  // With no game to talk to, also how this user starts it. (A call kept with ext wraps the error, so its text counts.)
  #errorText(s, e, code) {
    const error = mistakes.describe(e, e instanceof GtaError || e instanceof GameError, { code, file: s.file, sess: s, natives: this.natives, globals: this._shared?.names ?? [] }), said = s.offline?.closed && s.offline.message;
    if (!said || !(error.includes(said) || /game is not (reachable|running)/.test(error))) return error;
    const { why, how } = files.closedNow(s.offline);
    return `${error.replace(said, () => why)}\n${how}`;
  }

  // A script that keeps running after the tool call returns (a watch, a timed event, a long drive).
  start(name, code, { timeoutMs = 30 * 60000, file, folder } = {}) {
    const old = this.routines.get(name);
    if (old && old.state === 'running') old.session.stop('replaced');
    const r = { name, code, started: Date.now(), state: 'running', result: null, session: null };
    this.routines.set(name, r);
    const s = new Session(this, file, folder);
    r.session = s;
    code = mistakes.withoutFence(code);
    (async () => {
      try {
        r.result = { ok: true, value: ser(await this.#execute(s, code, timeoutMs)) };
        r.state = 'finished';
      } catch (e) {
        r.result = { ok: false, error: this.#errorText(s, e, code), trail: trailText(s.trail) };
        r.state = s.stopped && s.stopped !== 'timeout' ? 'stopped' : 'failed';
      } finally {
        s.stop(s.stopped || 'done');
        this.#over(s);
        r.ended = Date.now();
        this.#saveLearned(true);
      }
    })();
    return r;
  }

  // Once for each game: what goes on in it without an agent, so that nobody undoes it by accident. A thing that stays is not told.
  async #saysWhatStays(s) {
    if (this._staysTold === s.h.pid || process.env.AUTEUR_STAYS !== undefined) return;
    this._staysTold = s.h.pid;
    await this.stays.comeBack().catch(e => s.logs.push(`NOTE: what stayed in the last game did not begin again: ${e.message}`));
    const names = (s.h.stays ?? []).map(n => `"${n}"`), n = s.h.stay_rules || 0;
    if (names.length || n) s.logs.push(`NOTE: without an agent goes on in this game: ${[...names, ...(n ? [`${n} rule${n > 1 ? 's' : ''}`] : [])].join(', ')}. routines.list() says what each owns. Leave it as it is unless the user asks.`);
  }

  // Ends a routine by its name, this server's own or one that stays in the game; without a name, everything that stays.
  async stopRoutine(name, opts = {}) {
    if (name === undefined) return (await this.stays.ask('stopAll', opts)) ?? [];
    name = String(name);
    const own = this.routines.get(name);
    if (own?.state === 'running') { this.stop(name); return { name, state: 'stopped', stays: false }; }
    const there = await this.stays.list(), it = there.find(r => r.name === name);
    if (it && it.state !== 'saved') return await this.stays.ask('stop', { name, ...opts }, { start: it.state === 'lost' });
    if (own) return { name, state: own.state, stays: false };
    throw new GtaError(`Nothing called "${name}" goes on by itself. There is: ${[...this.routines.keys(), ...there.map(r => r.name)].join(', ') || 'nothing'}.`);
  }

  // A failure that reached nobody (an async function in a forEach). It belongs in the answer of its script; as an unhandled
  // rejection it ended the thread, and every script in the background with it.
  lateFailure(e) {
    const s = this.als.getStore() ?? [...this.sessions].at(-1);
    if (!s || (s.stopped && s.stopped !== 'timeout') || s.controller.signal.aborted) return;
    s.logs.push(`WARNING: something nobody waited for failed: ${e?.message ?? e} Put await in front of the call; an async function in a forEach is not waited for either: for (const x of list) await ...`);
  }

  stop(name) {
    const r = this.routines.get(name);
    if (!r) return false;
    if (r.state === 'running') r.session.stop('stopped');
    return true;
  }

  listRoutines() {
    return [...this.routines.values()].map(r => ({
      name: r.name, state: r.state, seconds: Math.round(((r.ended || Date.now()) - r.started) / 1000),
      logs: r.session ? r.session.logs.slice(-15) : [], checks: r.session ? r.session.checks : [], result: r.result,
    }));
  }

  // What a script really has: its globals and the classes of its things. help makes its list of names from this (callables.mjs).
  language() { const { globals, classes, behind } = this.#sharedScope(); return { globals, classes, behind }; }

  // ---- the globals of a script (built once per Engine; per-script state comes from AsyncLocalStorage) ----
  #sharedScope() {
    if (this._shared) return this._shared;
    const E = this;
    const cur = () => {
      const st = E.als.getStore();
      if (!st) throw new GtaError('No active script session.');
      return st;
    };
    const s = new Proxy({}, {
      get: (_, k) => cur()[k],
      set: (_, k, v) => { cur()[k] = v; return true; },
      has: (_, k) => k in cur(),
      ownKeys: () => Reflect.ownKeys(cur()),
      getOwnPropertyDescriptor: (_, k) => Reflect.getOwnPropertyDescriptor(cur(), k),
    });
    const req = async (op, params, opts) => {
      const sess = cur();
      if (sess.stopped) throw new GtaError(`The script was stopped (${sess.stopped}).`);
      if (sess.offline) throw new GameError(sess.offline.unknownBuild ? sess.offline.message : sess.offline.message + ' (Calls that only read what is known still work with the game closed: facts.*, wiki.*, scripts.search / source / callers, anim.clips, native.find / info.)');
      // A script holds handles of one game process. When that process is gone and another answers (the game was
      // restarted, or its plugins reloaded), going on would aim old handles at a new world.
      if (sess.lost) throw new GameError(sess.lost);
      // { ...'piano' } is { 0: 'p', 1: 'i', ... }: a text that was passed where the options go.
      const letters = typeof params === 'string' ? params : params && typeof params[0] === 'string' && params[0].length === 1 ? Object.keys(params).filter(k => /^\d+$/.test(k)).map(k => params[k]).join('') : null;
      if (letters !== null) throw new GtaError(`${op} takes options, { name: value }, and got the text ${JSON.stringify(letters)}. help("the call") lists them.`);
      await E.bridge.connect();
      const now = E.bridge.hello;
      // (A reload of the plugins keeps the game process and its entities: handles stay good, so only the process counts.)
      if (now && sess.h && sess.h.pid && now.pid && now.pid !== sess.h.pid) {
        sess.lost = `The game this script started in is gone (process ${sess.h.pid}); another one answers now (process ${now.pid}). Entity handles from before do not belong to it: run the script again.`;
        throw new GameError(sess.lost);
      }
      sess.flying++;
      const sentAt = Date.now();
      // An operation that was under way when the game crashed before: said once per script, before it is sent again.
      const history = E.learned?.endings(op);
      if (history && history.crashed && history.built && sess.h && history.built === sess.h.built && !(sess.warnedOps ??= new Set()).has(op)) {
        sess.warnedOps.add(op);
        sess.logs.push(`NOTE: ${op} was under way in ${history.crashed} earlier crash(es) of the game (last ${history.last}${history.crash ? ': ' + history.crash : ''}). Evidence, not proof.`);
      }
      const step = { op, what: trailWhat(op, params, id => E.natives.byId(id)?.name), state: 'sent' };
      sess.trail.push(step);
      if (sess.trail.length > 400) sess.trail.splice(0, sess.trail.length - 400);
      const onSend = seen => {
        if (!seen) { sess.calls++; return; }
        if (!seen.has(sess)) { seen.add(sess); sess.calls++; }
      };
      try {
        // Whose script asks: what it borrows from the game (a scene, a loaded place, a focus) goes back when that script is over.
        const r = await E.bridge.request(op, now?.borrowed ? { ...params, by: sess.mark ??= randomUUID() } : params, { ...opts, signal: sess.controller.signal, onSend });
        step.state = r && typeof r === 'object' && typeof r.state === 'string' ? r.state : 'answered';
        // The addon's own word on fields of the request that nothing read (an option passed on as it was given).
        if (r && Array.isArray(r.unread) && r.unread.length) {
          const said = sess.unusedSaid ??= new Set();
          for (const k of r.unread) if (!said.has(op + ' ' + k)) { said.add(op + ' ' + k); sess.logs.push(`NOTE: ${op} did not use "${k}": it has no such option, or none that counts with the others given.`); }
          delete r.unread;
        }
        // What an answer that is not "verified" left open, in the addon's own words.
        if (step.state === 'partial' || step.state === 'dispatched') step.why = (Array.isArray(r.warnings) && r.warnings[0]) || r.reason || (r.verification && r.verification.method) || '';
        // A camera somebody else has: every picture after this is of another view, so it is said even when nobody reads the answer.
        if (r?.state === 'refused' && op.startsWith('camera.')) {
          const said = sess.unusedSaid ??= new Set(), why = `${op} did nothing: ${r.reason || 'the camera is held by somebody else'}`;
          if (!said.has(why)) { said.add(why); sess.logs.push(`NOTE: ${why}`); }
        }
        return r;
      } catch (e) {
        step.state = e instanceof GameLostError ? 'unknown' : 'refused';
        if (e instanceof GameLostError) sess.lost = e.message;
        // The game stopped answering: the addon's marker says which native it is inside, if any. Learned for good.
        if (e instanceof GameError && /didn't answer/.test(e.message)) {
          const id = files.insideNative(sess.h);
          const n = id ? E.natives.byId(id) : null;
          if (n) {
            E.learned.stopped(n.name, 'the game hung inside it');
            throw new GameError(`${e.message} It is stuck inside the native ${n.name}: that native is refused from now on.`);
          }
        }
        throw e;
      } finally { spend(sess, op, sentAt); sess.flying--; }
    };

    // What a call does besides what it was asked: said in one form, at the end of the answer (besides.mjs).
    const also = (call, text) => s.besides.say(call, text);

    // An operation only newer addon builds have. Tried under each name it may be served as; the name that worked is
    // remembered. An addon without it answers "unknown op": said as what it is, with what to use meanwhile.
    const engineOp = async (what, names, params, opts, instead) => {
      const known = (E.opNames ??= new Map()).get(names[0]);
      let last;
      for (const name of known ? [known] : names) {
        try { const r = await req(name, params, opts); E.opNames.set(names[0], name); return r; }
        catch (e) { if (!(e instanceof GameError) || !/unknown op/i.test(e.message)) throw e; last = e; }
      }
      throw new GtaError(`${what} is not in the addon build that is running (${s.h.auteur || 'unknown version'}: it has no "${names[0]}" operation). game.capabilities() lists what this build provides; tools\\sync.ps1 installs the current addon.${instead ? ' Meanwhile: ' + instead : ''}`);
    };
    // What an engine operation answered, or the reason it gave for not doing it.
    const settled = (what, r) => {
      if (r && (r.state === 'unsupported' || r.state === 'failed' || r.state === 'refused' || r.state === 'timed_out' || r.ok === false)) throw new GtaError(`${what}: ${r.state || 'failed'}${r.reason ? ' - ' + r.reason : ''}`);
      const v = r && r.value !== undefined ? r.value : r;
      return v && typeof v === 'object' && !Array.isArray(v) ? { ...v, ...(r && r.state ? { state: r.state } : {}) } : v;
    };

    // Several operations in one request, each answered as if it had been asked alone; { op: "wait", frames: n, ms } between them lets the
    // game go on (ms is for an addon from before it counted frames).
    const inOne = async (steps, what, opts) => (await req('batch', { steps }, opts)).results.map(r => { if (!r.ok) throw new GameError(r.error); return settled(what, r.result); });

    const refuse = (name, unsafe) => {
      if (unsafe) return;
      const n = E.natives.find(name);
      if (/^_?(?:DE)?ACTIVATE_HUD_CONTEXT$|^_?CLEAR_CURRENT_HUD_CONTEXTS$/i.test(name)) throw new GtaError(`${name} is refused: that is an old guess, in this build it is ${n?.name ?? 'something else'} and hides nothing. hud.visible(false) hides the game's own signs. A context the interface does not know ends the game.`);
      const key = n ? n.name : String(name).toUpperCase();
      const known = REFUSED.find(r => r.re.test(key));
      if (known) throw new GtaError(`${key} is refused: ${known.why} (native.call("${key}", args, { unsafe: true }) calls it anyway.)`);
      const stopped = E.learned ? E.learned.isStopped(key) : null;
      if (stopped) throw new GtaError(`${key} is refused: ${stopped.why}, in this game build. (native.call("${key}", args, { unsafe: true }) calls it anyway.)`);
    };

    // Natives: [{ name, args }] in one game frame; results decoded, entities wrapped. What ran is remembered as
    // evidence for the next script; what faulted too.
    const decodeBatch = (list, plan, rawResults) => readCalls(plan, rawResults).map((r, i) => {
      if (r.error) {
        if (/faulted/.test(r.error)) E.learned.faulted(plan[i].native.name, r.error);
        throw new GtaError(`${r.native}: ${r.error}` + (/faulted/.test(r.error) ? ` Its signature here is ${E.natives.signature(plan[i].native)} (${E.trust(r.native)}).` : ''));
      }
      if (r.skipped) throw new GtaError(`${list[i].name} was not run: an earlier call of the same batch failed.`);
      E.learned.ran(plan[i].native.name);
      if (r.bufs) return { value: r.result, bufs: r.bufs.map(readBuf) };  // what the native wrote through its pointers
      return plan[i].ret === 'entity' ? (r.result ? new Entity(r.result) : null) : r.result;
    });
    const calls = async (list, { unsafe = false, stopIfNull } = {}) => {
      if (s.offline) await req('batch', {});  // says why the game can't be reached
      if (!E.natives.list.length) throw new GtaError('The natives database was not found (upstream/vicehook/data).');
      for (const c of list) refuse(c.name, unsafe);
      const { steps, plan } = buildCalls(E.natives, list);
      if (stopIfNull !== undefined && plan[stopIfNull]) steps[plan[stopIfNull].step].stop_if_null = true;
      const b = await req('batch', { steps });
      if (b.stopped_null && stopIfNull !== undefined) {
        s.nativeCalls += stopIfNull + 1;
        return decodeBatch(list.slice(0, stopIfNull + 1), plan.slice(0, stopIfNull + 1), b.results);
      }
      s.nativeCalls += list.length;
      return decodeBatch(list, plan, b.results);
    };
    const call1 = async (name, ...args) => (await calls([{ name, args }]))[0];
    // Run native calls and then wait for a condition in one batch request (one round trip instead of two).
    const callsWithUntil = async (list, conds, { timeout = 1500, every = 0, unsafe = false, stopIfNull, steady } = {}) => {
      if (s.offline) await req('batch', {});
      if (!E.natives.list.length) throw new GtaError('The natives database was not found (upstream/vicehook/data).');
      for (const c of list) refuse(c.name, unsafe);
      const { steps, plan } = buildCalls(E.natives, list);
      if (stopIfNull !== undefined && plan[stopIfNull]) steps[plan[stopIfNull].step].stop_if_null = true;
      const ms = Math.min(timeout, left());
      steps.push({ op: 'until', conds, timeout: ms, every, ...(steady ? { steady } : {}) });
      const b = await req('batch', { steps }, { timeout: ms + 15000 });
      if (b.stopped_null && stopIfNull !== undefined) {
        s.nativeCalls += stopIfNull + 1;
        return { stoppedNull: true, results: decodeBatch(list.slice(0, stopIfNull + 1), plan.slice(0, stopIfNull + 1), b.results), wait: null };
      }
      s.nativeCalls += list.length;
      const results = decodeBatch(list, plan, b.results);
      const waitStep = b.results[steps.length - 1];
      if (!waitStep || !waitStep.ok) throw new GtaError((waitStep && waitStep.error) || 'wait failed');
      return { stoppedNull: false, results, wait: waitStep.result };
    };

    // ---- conditions the game checks itself, every frame ----
    const fix = e => (e && e.handle === 'player' ? (s.player ? { handle: s.player } : (() => { throw new GtaError('The player is not in the world yet.'); })()) : e);
    const condOf = (call, cmp, value, extra) => { try { return buildCondition(E.natives, call.map(fix), cmp, value, extra); } catch (e) { throw new GtaError(e.message); } };
    const toward = to => (to instanceof Entity ? { toEntity: cellsOf(fix(to).handle) } : { to: vec(to) });
    const cond = {
      // [NAME, ...args] then a comparison with its result: cond.native(["GET_ENTITY_SPEED", car], ">", 30)
      native: (call, cmp = '!=', value = 0) => {
        if (!Array.isArray(call) || typeof call[0] !== 'string') throw new GtaError('A condition is [NATIVE_NAME, ...args], a comparison ("==", "!=", "<", "<=", ">", ">=") and a value.');
        if (!['==', '!=', '<', '<=', '>', '>='].includes(cmp)) throw new GtaError(`Unknown comparison "${cmp}": use ==, !=, <, <=, > or >=.`);
        refuse(call[0], false);
        return condOf(call, cmp, value);
      },
      // within `meters` of a point, or of another entity wherever that is by then (the game measures each frame)
      near: (entity, pos, meters = 10, { flat = false } = {}) => condOf(['GET_ENTITY_COORDS', entity, false], '<', meters, { as: flat ? 'dist2d' : 'dist', ...toward(pos) }),
      far: (entity, pos, meters = 10, { flat = false } = {}) => condOf(['GET_ENTITY_COORDS', entity, false], '>', meters, { as: flat ? 'dist2d' : 'dist', ...toward(pos) }),
      hurt: (entity, below) => condOf(['GET_ENTITY_HEALTH', entity], '<', below),
      wanted: (stars = 1) => condOf(['GET_PLAYER_WANTED_LEVEL', me], '>=', stars),
      gone: entity => condOf(['DOES_ENTITY_EXIST', entity], '==', 0),
      dead: entity => condOf(['IS_ENTITY_DEAD', entity], '==', 1),
      faster: (entity, kmh) => condOf(['GET_ENTITY_SPEED', entity], '>', kmh / 3.6),
      slower: (entity, kmh) => condOf(['GET_ENTITY_SPEED', entity], '<', kmh / 3.6),
      inVehicle: (ped, yes = true) => condOf(['GET_VEHICLE_PED_IS_USING', ped, false], '==', yes ? 1 : 0, { as: 'entity' }),
      inSeat: (vehicle, seat, ped) => condOf(['GET_PED_IN_VEHICLE_SEAT', vehicle, seatIndex(seat)], '==', 1, { as: 'same', cells: cellsOf(fix(ped).handle) }),
      higher: (entity, meters) => condOf(['GET_ENTITY_HEIGHT_ABOVE_GROUND', entity, false], '>', meters),
      lower: (entity, meters) => condOf(['GET_ENTITY_HEIGHT_ABOVE_GROUND', entity, false], '<', meters),
    };
    // Calls a setter and lets the game say, checked every frame inside it, when it reads back so. false: not within `timeout`.
    const tookHold = async ([name, ...args], seen, timeout = 700) => !(await callsWithUntil([{ name, args }], [seen], { timeout })).wait.timed_out;
    // Calls that change something, and then all of `conds` seen to hold for `frames` frames in a row, in one request: the answer comes
    // as soon as the effect is there and stays, and not after a wait long enough for the slowest case. { ok, missing, results }.
    // An addon from before "steady" says of one condition that it held once: there the old wait and a second look take its place.
    const holds = async (list, conds, { timeout = 700, frames = 3 } = {}) => {
      const r = await callsWithUntil(list, conds, { timeout, steady: frames });
      if (r.wait.held !== undefined || r.wait.timed_out) return { ok: !r.wait.timed_out, missing: r.wait.missing ?? 0, waitedMs: r.wait.waited_ms, results: r.results };
      await sleep(100);
      for (let i = 0; i < conds.length; i++) if ((await awaitConds([conds[i]], { timeout: 1 })).timed_out) return { ok: false, missing: i, results: r.results };
      return { ok: true, missing: -1, results: r.results };
    };
    const isCond = c => c && typeof c === 'object' && ((typeof c.id === 'string' && typeof c.cmp === 'string') || Number.isInteger(c.key));
    const left = () => Math.max(1000, (s.deadline || E.bridge.clock() + 60000) - E.bridge.clock());
    // One request: the addon looks every frame and answers when a condition holds or the time is up.
    const awaitConds = async (conds, { timeout = 10000, every = 0 } = {}) => {
      const ms = Math.min(timeout, left());
      return await req('until', { conds, timeout: ms, every }, { timeout: ms + 15000 });
    };

    // ---- flow ----
    // A pause of the game does not count in a wait, unless this script made it (game.pause) and waits inside it.
    const stoodStill = () => !!E.bridge.paused && E.bridge.paused !== s.ownPause;
    const sleep = async ms => {
      let left = Math.max(0, Number(ms) || 0);
      while (left > 0) {
        if (s.stopped) throw new GtaError(`The script was stopped (${s.stopped}).`);
        const at = Date.now();
        await new Promise(r => setTimeout(r, Math.min(200, left)));
        if (!stoodStill()) left -= Date.now() - at;
        spend(s, 'sleep', at);
      }
    };
    // until(fn): a JavaScript condition, polled from here. until.native / .near / .any: checked inside the game.
    const until = async (fn, { timeout = 10000, every = 100, soft = false } = {}) => {
      if (isCond(fn)) return await until.any({ it: fn }, { timeout, soft }).then(r => (r.timedOut ? false : r.value));
      if (typeof fn !== 'function') throw new GtaError('until(fn): fn is an async function that returns something truthy when the wait is over. For a condition the game checks itself: until.native([NAME, ...args], ">", value), until.near(entity, pos, meters), until.any({ name: cond... }).');
      let left = timeout, at = Date.now();
      for (;;) {
        const v = await fn();
        if (v) return v;
        const now = Date.now();
        if (!stoodStill()) left -= now - at;
        at = now;
        if (left <= 0) { if (soft) return false; throw new GtaError(`until(): the condition did not hold within ${timeout} ms. Log what it reads; { soft: true } gives false instead of an error.`, { fix: src => mistakes.withSoft(src) }); }
        await sleep(every);
      }
    };
    until.any = async (named, opts = {}) => {
      const names = Object.keys(named || {});
      if (!names.length || !names.every(n => isCond(named[n]))) throw new GtaError('until.any({ name: condition, ... }): conditions come from cond.native(), cond.near(), cond.gone(), cond.dead(), cond.faster(), cond.slower(), cond.inVehicle(), cond.higher(), cond.lower().');
      const r = await awaitConds(names.map(n => named[n]), opts);
      if (r.timed_out) {
        if (opts.soft) return { fired: null, timedOut: true, value: round(r.value, 3), waitedMs: r.waited_ms };
        throw new GtaError(`${names.length === 1 && names[0] === 'it' ? 'The condition did not hold' : `None of ${names.join(', ')} happened`} within ${opts.timeout ?? 10000} ms (${names.length > 1 ? 'the first one' : 'it'} read ${round(r.value, 3)}). { soft: true } returns instead of throwing.`);
      }
      return { fired: names[r.fired], value: round(r.value, 3), waitedMs: r.waited_ms, frames: r.frames };
    };
    until.native = async (call, cmp, value, opts) => (await until.any({ it: cond.native(call, cmp, value) }, opts)).value;
    until.near = async (entity, pos, meters = 10, opts) => (await until.any({ near: cond.near(entity, pos instanceof Entity ? pos : await point(pos), meters) }, opts)).value;
    const log = (...values) => {
      const line = values.map(v => (typeof v === 'string' ? v : v && typeof v.then === 'function' ? '[a Promise: this call needs await]' : JSON.stringify(ser(v)))).join(' ');
      s.logs.push(line.length > 2000 ? line.slice(0, 2000) + '...' : line);
      if (s.logs.length > 400) s.logs.splice(0, s.logs.length - 400);
    };
    const shot = async ({ maxWidth = 1280, focus, distance, height, angleDeg, fov } = {}) => {
      if (s.images.length >= 6) throw new GtaError('A script can attach at most 6 pictures.');
      let camInfo = null;
      if (focus !== undefined) {
        let target = focus;
        if (focus instanceof Group) {
          const infos = await focus.inspect();
          const alive = infos.filter(x => x.exists && Array.isArray(x.pos));
          if (alive.length) {
            target = [
              alive.reduce((a, x) => a + x.pos[0], 0) / alive.length,
              alive.reduce((a, x) => a + x.pos[1], 0) / alive.length,
              alive.reduce((a, x) => a + x.pos[2], 0) / alive.length,
            ];
          }
        } else if (focus instanceof Entity) {
          target = await handleOf(focus);
        }
        camInfo = await req('camera.lookAt', {
          target,
          ...(distance !== undefined ? { distance } : {}),
          ...(height !== undefined ? { height } : {}),
          ...(angleDeg !== undefined ? { angleDeg } : {}),
          ...(fov !== undefined ? { fov } : {}),
        }).catch(e => ({ ok: false, state: 'failed', reason: e.message, value: { focusVerified: false } }));
      }
      try {
        const img = await files.screenshot(s.h, { maxWidth });
        if (camInfo) img.focusVerified = !!(camInfo.value && camInfo.value.focusVerified);
        s.images.push(img);
        return camInfo ? { focusVerified: !!(camInfo.value && camInfo.value.focusVerified), camera: camInfo } : undefined;
      } finally {
        if (focus !== undefined) {
          await req('camera.release', {}).catch(() => {});
        }
      }
    };
    // check(): record whether the game ended up the way the request wanted. The result lists every check, so a
    // script's answer says what was verified and not only what was sent. expect() is a check that stops the script.
    // The answer of a call is no yes by being there: one that says it failed, or did it in part, fails the check. What could not be read back passes, and its state is said.
    const fellShort = v => (Array.isArray(v) ? v.some(fellShort) : !!v && typeof v === 'object' && ['failed', 'unsupported', 'partial', 'refused'].includes(v.state));
    const check = async (label, value) => {
      let ok, got;
      try { got = typeof value === 'function' ? await value() : await value; ok = !!got && !fellShort(got); } catch (e) { ok = false; got = e.message; }
      s.checks.push({ label: String(label), ok, ...(ok && got?.state === 'dispatched' ? { got: { state: got.state, reason: got.reason } } : ok || got === false || got === undefined ? {} : { got: ser(got) }) });
      return ok;
    };
    const expect = async (label, value) => {
      if (!(await check(label, value))) throw new GtaError(`Expected: ${label}. It was not so${s.checks[s.checks.length - 1].got !== undefined ? ` (got ${JSON.stringify(s.checks[s.checks.length - 1].got)})` : ''}.`);
      return true;
    };

    // A name that matched more than one thing: the choice is said, never silent.
    const picked = (fn, what, rec) => {
      if (typeof what === 'string' && rec.alternatives && rec.alternatives.length)
        log(`${fn}(${JSON.stringify(what)}) took "${rec.name}"; it also matched: ${rec.alternatives.join(', ')}. Pass the exact name, or a record from facts, to choose.`);
    };

    // ---- entities ----
    // entity.$.NATIVE_NAME(...rest): any native that takes the entity first, as a method. ped.task.X(...) is
    // TASK_X(ped, ...). Nothing is listed here: the natives database is the list (native.find shows it).
    const bound = (self, prefix) => new Proxy({}, {
      get: (_, prop) => {
        if (typeof prop !== 'string' || prop === 'then') return undefined;
        const name = prefix + prop.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
        return (...args) => call1(name, self, ...args);
      },
    });

    class Entity {
      constructor(handle) { this.handle = handle; }
      get kind() { return 'entity'; }
      get displayName() { return this.label || this.handle; }
      get $() { return bound(this, ''); }
      toJSON() {
        // seen: what a world.scan() read about it in that frame (its methods read the game again)
        return { [this.kind]: this.handle, ...(this.label ? { name: this.label } : {}), ...(this.seen || {}) };
      }
      async resolve() { return await typed(await handleOf(this)); }
      async inspect() { return await req('entity.inspect', { entity: await handleOf(this) }); }
      async exists() { return await call1('DOES_ENTITY_EXIST', this); }
      async pos() { return await call1('GET_ENTITY_COORDS', this, false); }
      // Where its nose points, by its rotation: GET_ENTITY_HEADING says 53 for 60 on a tilted thing, and 315 for 45 upside down.
      async heading() { return round((await ctx.turning.rotOf(this))[2], 1) % 360; }
      async speed() { return round((await call1('GET_ENTITY_SPEED', this)) * 3.6, 1); }
      async model() {
        const cached = s.models.get(this.handle);
        if (cached) return cached;
        const key = modelText(await call1('GET_ENTITY_MODEL', this));
        if (key) s.models.set(this.handle, key);
        return key;
      }
      async name() { const m = await this.model(); return (this.label = files.modelName(m) || `model ${m}`); }
      async health() { return await call1('GET_ENTITY_HEALTH', this); }
      async info() {
        const [exists, pos, turned, speed, model, health, maxHealth, height, dead] = await calls([
          { name: 'DOES_ENTITY_EXIST', args: [this] }, { name: 'GET_ENTITY_COORDS', args: [this, false] }, { name: 'GET_ENTITY_ROTATION', args: [this, 2] },
          { name: 'GET_ENTITY_SPEED', args: [this] }, { name: 'GET_ENTITY_MODEL', args: [this] }, { name: 'GET_ENTITY_HEALTH', args: [this] },
          { name: 'GET_ENTITY_MAX_HEALTH', args: [this, false] }, { name: 'GET_ENTITY_HEIGHT_ABOVE_GROUND', args: [this, false] }, { name: 'IS_ENTITY_DEAD', args: [this] }]);
        const key = modelText(model);
        if (key) s.models.set(this.handle, key);
        this.label = files.modelName(key) || undefined;
        const [pitch, roll, heading] = ctx.turning.degrees(turned).map(v => round(v, 1));
        return { [this.kind]: this.handle, exists, name: this.label || `model ${key}`, model: key, pos, heading, pitch, roll, speedKmh: round(speed * 3.6, 1), health, maxHealth, heightAboveGroundM: round(height, 1), dead };
      }
      // [x, y] is the floor there; a person's or animal's height near the floor stands them on it, exact: true takes it as given.
      // Tilted too (pitch, roll, rot, hold): that is entity.turn at another place.
      async setPos(p, { heading, pitch, roll, rot, hold, exact = false } = {}) {
        const tilt = ctx.turning.read({ heading, ...(pitch !== undefined ? { pitch } : {}), ...(roll !== undefined ? { roll } : {}), ...(rot !== undefined ? { rot } : {}), ...(hold !== undefined ? { hold } : {}) }, 'entity.setPos');
        if (tilt) return await ctx.turning.turn(this, tilt, { to: Array.isArray(p) && p.length === 2 ? p.map(Number) : Array.isArray(p) ? vec(p) : await point(p), exact, call: 'entity.setPos' });
        if (heading !== undefined && !Number.isFinite(Number(heading))) throw new GtaError(`entity.setPos: heading is degrees, and it got ${JSON.stringify(heading)}.`);
        const pos = Array.isArray(p) && p.length === 2 ? p.map(Number) : Array.isArray(p) ? vec(p) : await point(p);
        if ((s.h.protocol || 3) < 4) { await call1('SET_ENTITY_COORDS_NO_OFFSET', this, vec(p), false, false, false, -1); return { state: 'dispatched' }; }
        const moved = await req('entity.move', { entity: await handleOf(this), pos, ...(heading !== undefined ? { heading } : {}), ...(exact ? { exact: true } : {}) });
        // A vehicle put high up hangs there asleep like one that is made there.
        if (exact && this instanceof Vehicle && await call1('GET_ENTITY_HEIGHT_ABOVE_GROUND', this, false).catch(() => 0) > 6) await call1('SET_VEHICLE_FORWARD_SPEED', this, 1, false).catch(() => {});
        return moved;
      }
      async move(p, heading, options = {}) { return await this.setPos(p, { ...options, ...(heading !== undefined ? { heading } : {}) }); }
      async setHeading(d) { return await this.face(Number(d)); }
      async face(targetOrDeg, opts = {}) {
        const body = { entity: await handleOf(this), ...opts };
        if (typeof targetOrDeg === 'number') { if (!Number.isFinite(targetOrDeg)) throw new GtaError('entity.setHeading(degrees) or entity.face(degrees | entity | [x, y, z]): that is no number.'); body.heading = targetOrDeg; }
        else if (targetOrDeg instanceof Entity) body.target = await handleOf(targetOrDeg);
        else body.target = targetOrDeg === 'camera' ? await call1('GET_FINAL_RENDERED_CAM_COORD') : await point(targetOrDeg);
        // A prop's front is mostly not its heading: turn the side that is its front (modules/fronts.mjs).
        const front = body.target === undefined || this instanceof Ped || this instanceof Vehicle ? null : await this.front?.({ look: false });
        if (front?.turnDeg) {
          const [from, to] = await Promise.all([this.pos(), targetOrDeg instanceof Entity ? targetOrDeg.pos() : body.target]);
          delete body.target; body.heading = ((-Math.atan2(to[0] - from[0], to[1] - from[1]) * RAD - front.turnDeg) % 360 + 360) % 360;
        }
        const turned = await req('entity.face', body);
        if (front) turned.front = front.front === 'known' ? { turnDeg: front.turnDeg, sure: front.sure } : `${front.says} ${front.turnDeg ? `The side ${front.turnDeg}° from its heading` : 'Its heading'} was turned to the target.`;
        return turned;
      }
      async setHealth(n) {
        const want = Math.trunc(Number(n));
        if (!Number.isFinite(want)) throw new GtaError('entity.setHealth(n): a number (entity.info() says the health they have now and at most).');
        if (await tookHold(['SET_ENTITY_HEALTH', this, want, 'none', false, false], want > 0 ? condOf(['GET_ENTITY_HEALTH', this], '==', want) : cond.dead(this))) return { health: Math.max(0, want), state: 'verified' };
        const [health, most] = await calls([{ name: 'GET_ENTITY_HEALTH', args: [this] }, { name: 'GET_ENTITY_MAX_HEALTH', args: [this, false] }]);
        return { health, maxHealth: most, state: 'partial', reason: want > most ? `their most is ${most}` : 'the game holds it at another value' };
      }
      async freeze(on = true) {
        const frozen = onOff(on, 'entity.freeze', GtaError), took = await tookHold(['FREEZE_ENTITY_POSITION', this, frozen], condOf(['_IS_ENTITY_FROZEN', this], '==', frozen ? 1 : 0));
        return { frozen: took ? frozen : !frozen, state: took ? 'verified' : 'failed' };
      }
      async invincible(on = true) {
        const safe = onOff(on, 'entity.invincible', GtaError), took = await tookHold(['SET_ENTITY_INVINCIBLE', this, safe], condOf(['GET_ENTITY_CAN_BE_DAMAGED', this], '==', safe ? 0 : 1));
        // Something that is gone cannot be damaged either: that is not what was asked.
        if (took && safe && !await call1('DOES_ENTITY_EXIST', this)) return { invincible: false, state: 'failed', reason: 'it no longer exists' };
        return { invincible: took ? safe : !safe, state: took ? 'verified' : 'failed' };
      }
      async attachTo(other, { offset = [0, 0, 0], rot = [0, 0, 0], bone = 0, collision = false } = {}) {
        return await req('entity.attach', { entity: await handleOf(this), to: await handleOf(other), offset: vec(offset), rot: vec(rot), bone, collision });
      }
      async detach() { return await req('entity.detach', { entity: await handleOf(this) }); }
      async attachments() { return await req('entity.attachments', { entity: await handleOf(this) }); }
      async distance(other) {
        const b0 = Array.isArray(other) ? null : other;
        const [a, b] = await calls([{ name: 'GET_ENTITY_COORDS', args: [this, false] }, ...(b0 ? [{ name: 'GET_ENTITY_COORDS', args: [b0, false] }] : [])]);
        const to = b0 ? b : vec(other);
        return round(Math.hypot(a[0] - to[0], a[1] - to[1], a[2] - to[2]), 1);
      }
      async delete({ force = false } = {}) {
        s.models.delete(this.handle);
        s.maxPass.delete(this.handle);
        if ((s.h.protocol || 3) >= 4) {
          // Where it stood, for whatever comes in its place: afterwards nobody can say.
          const [pos, raw] = await calls([{ name: 'GET_ENTITY_COORDS', args: [this, false] }, { name: 'GET_ENTITY_ROTATION', args: [this, 2] }]).catch(() => []);
          const rot = Array.isArray(raw) ? ctx.turning.degrees(raw).map(v => round(v, 1)) : null, tilted = rot && (Math.abs(rot[0]) > 2 || Math.abs(rot[1]) > 2);
          const r = await req('entity.delete', { entity: await handleOf(this), force });
          return { deleted: !!(r.value && r.value.deleted), ...(Array.isArray(pos) && rot && pos.some(Boolean) ? { stood: { pos: pos.map(v => round(v, 2)), ...(tilted ? { rot } : { heading: rot[2] }) } } : {}), state: r.state, ...(r.reason ? { reason: r.reason } : {}) };
        }
        const kind = this.kind === 'entity' ? (await typed(this.handle)).kind : this.kind;
        const { wait: r } = await callsWithUntil(
          [{ name: kind === 'vehicle' ? 'DELETE_VEHICLE' : kind === 'ped' ? 'DELETE_PED' : 'DELETE_ENTITY', args: [{ ref: this }] }],
          [cond.gone(this)], { timeout: 1500 });
        return { deleted: !r.timed_out };
      }
    }
    class Ped extends Entity {
      get kind() { return 'ped'; }
      get task() { return bound(this, 'TASK_'); }
      async vehicle() { const v = await call1('GET_VEHICLE_PED_IS_USING', this, false); return v ? new Vehicle(v.handle) : null; }
      async seat() {
        if (s.h.multi) {
          const mine = await handleOf(this);
          const [v, maxP, drv] = await calls([
            { name: 'GET_VEHICLE_PED_IS_USING', args: [this, false] },
            { name: 'GET_VEHICLE_MAX_NUMBER_OF_PASSENGERS', args: ['$1'] },
            { name: 'GET_PED_IN_VEHICLE_SEAT', args: ['$1', -1] },
          ], { stopIfNull: 0 });
          if (!v) return null;
          const veh = new Vehicle(v.handle);
          if (typeof maxP === 'number') s.maxPass.set(veh.handle, maxP);
          if (drv && drv.handle === mine) return -1;
          if (typeof maxP !== 'number' || maxP < 0) return null;
          const n = Math.min(maxP, 30);
          if (n <= 0) return null;
          const list = [];
          for (let i = 0; i < n; i++) list.push({ name: 'GET_PED_IN_VEHICLE_SEAT', args: [veh, i] });
          const res = await calls(list);
          for (let i = 0; i < n; i++) {
            const p = res[i];
            if (p && p.handle === mine) return i;
          }
          return null;
        }
        const v = await this.vehicle();
        if (!v) return null;
        const mine = await handleOf(this);
        let passengers = s.maxPass.get(v.handle);
        let start = -1;
        if (passengers === undefined) {
          const [maxP, drv] = await calls([
            { name: 'GET_VEHICLE_MAX_NUMBER_OF_PASSENGERS', args: [v] },
            { name: 'GET_PED_IN_VEHICLE_SEAT', args: [v, -1] },
          ]);
          passengers = maxP;
          s.maxPass.set(v.handle, passengers);
          if (drv && drv.handle === mine) return -1;
          start = 0;
        }
        if (typeof passengers !== 'number' || passengers < 0) return null;
        const n = Math.min(passengers, 30);
        if (start >= n) return null;
        const list = [];
        for (let i = start; i < n; i++) list.push({ name: 'GET_PED_IN_VEHICLE_SEAT', args: [v, i] });
        const res = await calls(list);
        for (let i = start; i < n; i++) {
          const p = res[i - start];
          if (p && p.handle === mine) return i;
        }
        return null;
      }
      async isPlayer() { return await call1('IS_PED_A_PLAYER', this); }
      // Tasks end at once, the last steps take a moment: verified once they stand still.
      async stop() {
        const still = await tookHold(['CLEAR_PED_TASKS', this, true, true], cond.slower(this, 1), 1500);
        return { stopped: still, state: still ? 'verified' : 'dispatched', ...(still ? {} : { speedKmh: await this.speed() }) };
      }
      async hold(opts = {}) { return await req('ped.hold', { ped: await handleOf(this), ...opts }); }
      async release() { return await req('ped.release', { ped: await handleOf(this) }); }
      async scenario(nameOrHash, opts = {}) { return await anim.scenario(this, nameOrHash, opts); }
      async scenarioState() { return await req('ped.scenarioState', { ped: await handleOf(this) }); }
      async behavior(style = {}) { return await req('ped.behavior', { ped: await handleOf(this), ...style }); }
      async metaped() { return await req('metaped.inspect', { ped: await handleOf(this) }); }
      async strip(opts = {}) { noLostOptions(opts, ['categories'], 'ped.strip', GtaError); if (opts.stayUndressed !== undefined) opts = { ...opts, stayUndressed: onOff(opts.stayUndressed, 'ped.strip: stayUndressed', GtaError) }; return await req('metaped.strip', { ped: await handleOf(this), ...opts }, { timeout: 30000 }); }
      async equip(item, opts = {}) { return await globals.metaped.equip(this, item, opts); }
      async probe(item, opts = {}) { return await req('metaped.probe', { ped: await handleOf(this), item, ...opts }); }
      async wearLook(index = 0, donorModel) { return await req('looks.apply', { ped: await handleOf(this), index, ...(donorModel ? { donorModel } : {}) }); }
      async body() { return await req('body.read', { ped: await handleOf(this) }); }
      async setBody(controlOrMap, val) {
        const values = (typeof controlOrMap === 'string') ? { [controlOrMap]: val } : controlOrMap;
        const ped = await handleOf(this), r = await req('body.apply', { ped, values }), on = r.value?.applied || {};
        if (s.offline || !Object.keys(on).length) return r;
        // It is read back in the frame it was written in. Some controls the game sets itself in every frame of someone near
        // the player: those are 0 again a moment later, so it is what stands then that counts.
        await inOne([{ op: 'wait', frames: 3, ms: 120 }], 'body.apply');
        const now = (await req('body.read', { ped })).value?.values || {}, lost = Object.keys(on).filter(k => typeof now[k] === 'number' && Math.abs(now[k] - on[k]) > 0.02);
        if (!lost.length) return r;
        const applied = Object.fromEntries(Object.entries(on).filter(([k]) => !lost.includes(k))), left = Object.keys(applied).length;
        return { ...r, ok: left > 0, state: left ? 'partial' : 'failed', value: { ...r.value, applied, count: left, skipped: { ...r.value.skipped, ...Object.fromEntries(lost.map(k => [k, `the game put it back to ${Math.round(now[k] * 100) / 100} at once`])) } }, reason: `the game sets ${lost.join(', ')} itself: gone a moment after it was set` };
      }
      // Take the wheel (or the stick) of a vehicle and go somewhere, with the game's own drive tasks (see STYLES).
      // to: [x, y, z], a place name, or nothing to cruise around (cars).
      async drive(vehicle, { to, speedKmh, style = 'calm' } = {}) {
        if (!(vehicle instanceof Vehicle)) throw new GtaError('ped.drive(vehicle, { to, speedKmh, style }): the first argument is the Vehicle to drive.');
        const st = STYLES[lower(style)];
        if (!st) throw new GtaError(`Unknown driving style "${style}": calm, fast, aggressive or offroad.`);
        let modelKeyStr = s.models.get(vehicle.handle);
        const hasMaxP = s.maxPass.has(vehicle.handle);
        let driver = undefined; // undefined = unknown (delegate to vehicle.put)
        if (!modelKeyStr || !hasMaxP) {
          const probe = [];
          const modelIdx = modelKeyStr ? -1 : probe.push({ name: 'GET_ENTITY_MODEL', args: [vehicle] }) - 1;
          const maxIdx = hasMaxP ? -1 : probe.push({ name: 'GET_VEHICLE_MAX_NUMBER_OF_PASSENGERS', args: [vehicle] }) - 1;
          const drvIdx = probe.push({ name: 'GET_PED_IN_VEHICLE_SEAT', args: [vehicle, -1] }) - 1;
          const res = await calls(probe);
          if (modelIdx >= 0) {
            modelKeyStr = modelText(res[modelIdx]);
            if (modelKeyStr) s.models.set(vehicle.handle, modelKeyStr);
          }
          if (maxIdx >= 0 && typeof res[maxIdx] === 'number') s.maxPass.set(vehicle.handle, res[maxIdx]);
          driver = res[drvIdx] ? new Ped(res[drvIdx].handle) : null;
        }
        const recM = files.modelRecord(modelKeyStr);
        const mt = recM ? recM.type : '';
        const type = mt === 'heli' ? 'helicopter' : mt === 'plane' ? 'plane' : mt === 'boat' || mt === 'canoe' ? 'boat' : 'car';
        const mine = await handleOf(this);
        const seated = (driver === undefined || !driver || driver.handle !== mine) ? await vehicle.put(this, 'driver') : null;
        let dest = null, place = null;
        if (typeof to === 'string' || (to && typeof to === 'object' && !Array.isArray(to))) {
          const rec = await E.resolve('place', to, { strict: true, kinds: ['place', 'interior', 'area'] });
          dest = recPos(rec);
          place = rec.name;
        } else if (Array.isArray(to)) {
          dest = to.length === 2 ? [to[0], to[1], (await vehicle.pos())[2]] : vec(to);
        }
        if (!dest && type !== 'car') throw new GtaError(`A ${type} needs somewhere to go: ped.drive(vehicle, { to: [x, y, z] }) or a place name. Only cars can cruise around.`);
        const speed = (speedKmh || { car: 90, boat: 80, helicopter: 150, plane: 300 }[type]) / 3.6;
        const pre = [{ name: 'SET_DRIVER_ABILITY', args: [this, 1] }, { name: 'SET_DRIVER_AGGRESSIVENESS', args: [this, st.aggression] },
          { name: 'SET_BLOCKING_OF_NON_TEMPORARY_EVENTS', args: [this, true] }, { name: 'SET_PED_KEEP_TASK', args: [this, true] }];
        if (type !== 'car') pre.push({ name: 'SET_VEHICLE_ENGINE_ON', args: [vehicle, true, true, false] });
        // What the game's scripts pass for a boat that goes to a point (hightechfishing, treasurehuntercharter): with 0 it
        // sails off and never turns to it. A helicopter keeps clearance metres over the ground on the way, slows
        // down over the last 45 m and hovers there: more clearance than the point itself has makes it circle above it.
        const BOAT_FLAGS = 63;
        let clearance = 30;
        if (type === 'helicopter') {
          const under = await globals.world?.ground?.(dest).catch(() => null);
          if (Number.isFinite(under?.z)) clearance = Math.max(8, Math.min(30, Math.round(dest[2] - under.z - 5)));
        }
        let task;
        if (!dest) task = [{ name: 'TASK_VEHICLE_DRIVE_WANDER', args: [this, vehicle, speed, st.flags, false] }, { name: 'SET_DRIVE_TASK_CRUISE_SPEED', args: [this, speed] }];
        else if (type === 'boat') task = [{ name: 'TASK_BOAT_MISSION', args: [this, vehicle, 'none', 'none', dest, 4, speed, st.flags, 7, BOAT_FLAGS] }];
        else if (type === 'helicopter') task = [{ name: 'TASK_HELI_MISSION', args: [this, vehicle, 'none', 'none', dest, 4, speed, 5, -1, clearance, 45, 32768, [0, 0, 0], [0, 0, 0]] }];
        else if (type === 'plane') task = [{ name: 'TASK_PLANE_MISSION', args: [this, vehicle, 'none', 'none', [dest[0], dest[1], dest[2] + 150], 4, Math.max(speed, 250 / 3.6), 50, -1, 300, [0, 0, 0], [0, 0, 0]] }];
        else task = [{ name: 'TASK_VEHICLE_DRIVE_TO_COORD', args: [this, vehicle, dest, speed, 1, 0, st.flags, 7.5, -1] },
          { name: 'SET_DRIVE_TASK_DRIVING_STYLE', args: [this, st.flags] }, { name: 'SET_DRIVE_TASK_CRUISE_SPEED', args: [this, speed] }];
        // The game's pilot can hold a plane in the air but not take one off (it ran off the runway when tried), so
        // a plane on or near the ground is put 900 m up with flying speed first.
        let lifted = false;
        const liftSteps = [];
        if (type === 'plane') {
          const [hAbove, p] = await calls([
            { name: 'GET_ENTITY_HEIGHT_ABOVE_GROUND', args: [vehicle, false] },
            { name: 'GET_ENTITY_COORDS', args: [vehicle, false] },
          ]);
          if (hAbove < 150) {
            liftSteps.push(
              { name: 'SET_ENTITY_COORDS_NO_OFFSET', args: [vehicle, [p[0], p[1], p[2] + 900], false, false, false, -1] },
              { name: 'SET_VEHICLE_FORWARD_SPEED', args: [vehicle, Math.max(speed, 80), false] },
            );
            lifted = true; also('ped.fly', 'the plane was put 900 m up, where it can fly');
          }
        }
        // The outcome, not the dispatch: apply tasks and wait for motion in one batch request.
        const fasterCond = cond.faster(vehicle, 4);
        let moving = (await callsWithUntil([...liftSteps, ...pre, ...task], [fasterCond], { timeout: 6000 })).wait;
        let note, retried = false;
        if (moving.timed_out) {
          const [exists, drvNow, dead] = await calls([
            { name: 'DOES_ENTITY_EXIST', args: [vehicle] },
            { name: 'GET_PED_IN_VEHICLE_SEAT', args: [vehicle, -1] },
            { name: 'IS_ENTITY_DEAD', args: [vehicle] },
          ]);
          if (!exists) note = 'Vehicle disappeared. Choose a vehicle that still exists.';
          else if (drvNow?.handle !== mine) note = 'Driver lost the seat. Check vehicle.seats() before retrying.';
          else if (dead) note = 'Vehicle is wrecked. Choose another vehicle.';
          else if (type === 'car') {
            retried = true;
            moving = (await callsWithUntil([...pre, ...task], [fasterCond], { timeout: 6000 })).wait;
          }
        }
        return { driving: type, to: place || dest || 'cruising', speedKmh: round(speed * 3.6, 0), style: lower(style), moving: !moving.timed_out,
          retried, ...(moving.timed_out ? { note: note || 'No speed above 4 km/h observed. Check the route and retry from clear ground.' } : {}),
          ...(dest ? { arrive: 'await until.near(vehicle, destination, 40, { timeout: 600000 }) waits for the arrival inside the game' } : {}),
          ...(lifted ? { lifted: 'the plane was on the ground: put 900 m up with flying speed, then handed over' } : {}), ...(seated && seated.moved ? { moved: seated.moved } : {}) };
      }
      async stopDriving() { return await this.stop(); }
    }
    class Vehicle extends Entity {
      get kind() { return 'vehicle'; }
      // Seats -1 (driver) to passengers - 1, each with the ped in it. The count is the game's for this vehicle.
      async seats() {
        let passengers = s.maxPass.get(this.handle);
        if (passengers === undefined) {
          passengers = await call1('GET_VEHICLE_MAX_NUMBER_OF_PASSENGERS', this);
          s.maxPass.set(this.handle, passengers);
        }
        if (typeof passengers !== 'number' || passengers < 0) return [];  // a trailer: nobody sits in it
        const n = Math.min(passengers, 30);
        const list = [];
        for (let i = -1; i < n; i++) list.push({ name: 'GET_PED_IN_VEHICLE_SEAT', args: [this, i] }, { name: 'IS_VEHICLE_SEAT_FREE', args: [this, i] });
        const res = await calls(list);
        const out = [];
        for (let i = -1; i < n; i++) {
          const ped = res[(i + 1) * 2], free = res[(i + 1) * 2 + 1];
          out.push({ seat: i, role: i === -1 ? 'driver' : i === 0 ? 'front passenger' : 'passenger', ped: ped ? new Ped(ped.handle) : null, free: !!free });
        }
        return out;
      }
      async occupants() { return (await this.seats()).filter(x => x.ped); }
      // 'car' (anything on wheels), 'boat', 'helicopter' or 'plane', from the type the game's data gives the model.
      async type() {
        const rec = files.modelRecord(await this.model());
        const t = rec ? rec.type : '';
        return t === 'heli' ? 'helicopter' : t === 'plane' ? 'plane' : t === 'boat' || t === 'canoe' ? 'boat' : 'car';
      }
      async driver() { const p = await call1('GET_PED_IN_VEHICLE_SEAT', this, -1); return p ? new Ped(p.handle) : null; }
      // Seats a ped at once and waits (inside the game) until the seat holds them. Someone already in that seat is
      // moved, never left behind: they take the seat the ped came from (a swap), or else the first free seat.
      async put(ped, seat = 'driver') {
        const index = seatIndex(seat);
        const want = await handleOf(ped);
        const seats = await this.seats();
        const target = seats.find(x => x.seat === index);
        if (!target) throw new GtaError(`This vehicle has no seat ${index}: its seats are ${seats.map(x => x.seat).join(', ') || 'none'} (-1 is the driver).`);
        if (target.ped && target.ped.handle === want) return { seat: index, state: 'verified' };
        const from = seats.find(x => x.ped && x.ped.handle === want);
        // Who was spawned with hold is frozen where they stand: frozen in the seat, they would keep the whole vehicle where it is.
        const steps = want === (s.player || await me.ref()) ? [] : [{ name: 'FREEZE_ENTITY_POSITION', args: [ped, false] }];
        let moved = null;
        // A stranger does not share a car with the player: they get out, or the player does. As the player's ally they stay.
        const mine = s.player || await me.ref(), aboard = seats.filter(x => x.ped && x.ped.handle !== want && x.ped.handle !== target.ped?.handle).map(x => x.ped);
        const strangers = want === mine ? aboard : aboard.some(p => p.handle === mine) ? [ped] : [];
        for (const p of strangers) steps.push({ name: 'SET_PED_RELATIONSHIP_GROUP_HASH', args: [p, 'rel_player_ally'] });
        if (target.ped) {
          const spare = from || seats.find(x => !x.ped && x.free && x.seat !== index);
          steps.push({ name: 'CLEAR_PED_TASKS_IMMEDIATELY', args: [target.ped, true, true] });
          steps.push({ name: 'SET_PED_INTO_VEHICLE', args: [ped, this, index] });
          if (spare) { steps.push({ name: 'SET_PED_INTO_VEHICLE', args: [target.ped, this, spare.seat] }); moved = { ped: target.ped, toSeat: spare.seat }; }
          else moved = { ped: target.ped, toSeat: null };
        } else {
          steps.push({ name: 'SET_PED_INTO_VEHICLE', args: [ped, this, index] });
        }
        // Put in the seat, nobody turns the key: getting in as the player does starts the engine, so this does too.
        if (index === -1 && want === mine) steps.push({ name: 'SET_VEHICLE_ENGINE_ON', args: [this, true, true, false] });
        const { wait: took } = await callsWithUntil(
          steps, [condOf(['GET_PED_IN_VEHICLE_SEAT', this, index], '==', 1, { as: 'same', cells: cellsOf(want) })], { timeout: 1500 });
        if (took.timed_out) throw new GtaError(`Seat ${index} didn't take the ped: the game lists it but nobody can sit there (true of the cabin seats of some aircraft and extra slots of cars). Seats that work show free: true in vehicle.seats() while empty.`);
        if (moved) also('vehicle.put', `whoever sat in that seat (${moved.ped.handle}) was put ${moved.toSeat === null ? 'out of it: no other seat was free' : `in seat ${moved.toSeat}`}`);
        if (strangers.length) also('vehicle.put', `${strangers.length > 1 ? `${strangers.length} people` : 'somebody'} in the vehicle became an ally of the player, or they would get out`);
        return { seat: index, ...(moved ? { moved } : {}), ...(strangers.length ? { allied: strangers.length } : {}), state: 'verified' };
      }
      async topSpeed() { return round((await call1('GET_VEHICLE_ESTIMATED_MAX_SPEED', this)) * 3.6, 0); }
      async facts() { const K = await E.know(); if (!K) return null; const m = files.modelRecord(await this.model()); return m ? K.get('vehicle', m.model) : null; }
      // The fire goes out first: a car that still burns is broken again a moment later.
      async repair() {
        const look = [{ name: 'GET_VEHICLE_ENGINE_HEALTH', args: [this] }, { name: 'GET_VEHICLE_BODY_HEALTH', args: [this] }, { name: '_DOES_VEHICLE_HAVE_ANY_VISIBLE_DAMAGE', args: [this] }, { name: 'IS_ENTITY_ON_FIRE', args: [this] }];
        const [at] = await calls([{ name: 'GET_ENTITY_COORDS', args: [this, false] }]);
        await holds([{ name: 'STOP_FIRE_IN_RANGE', args: [at, 6] }, { name: 'STOP_ENTITY_FIRE', args: [this, false, true] }, { name: 'SET_VEHICLE_FIXED', args: [this] }],
          [condOf(['GET_VEHICLE_ENGINE_HEALTH', this], '>', 0.95), condOf(['GET_VEHICLE_BODY_HEALTH', this], '>', 0.95), condOf(['_DOES_VEHICLE_HAVE_ANY_VISIBLE_DAMAGE', this], '==', 0), condOf(['IS_ENTITY_ON_FIRE', this], '==', 0)], { timeout: 500 });
        const [engine, body, damage, burning] = await calls(look), whole = engine > 0.95 && body > 0.95 && !damage && !burning;
        return { engine: round(engine, 2), body: round(body, 2), visibleDamage: !!damage, onFire: !!burning, state: whole ? 'verified' : 'partial' };
      }
      async engine(on = true) {
        const running = onOff(on, 'vehicle.engine', GtaError), took = await tookHold(['SET_VEHICLE_ENGINE_ON', this, running, true, false], condOf(['GET_IS_VEHICLE_ENGINE_RUNNING', this], '==', running ? 1 : 0), 1500);
        return { running: took ? running : !running, state: took ? 'verified' : 'failed' };
      }
      async parts() { return await req('vehicle.parts', { vehicle: await handleOf(this) }); }
      async presets() { return await req('vehicle.presets', { vehicle: await handleOf(this) }); }
      async applyPreset(preset) { return await req('vehicle.applyPreset', { vehicle: await handleOf(this), preset }); }
      async fit(item) { return await req('vehicle.fit', { vehicle: await handleOf(this), item }); }
      async removePart(item) { return await req('vehicle.removePart', { vehicle: await handleOf(this), item }); }
      async paint(slot, paint) { return await req('vehicle.paint', { vehicle: await handleOf(this), slot, paint }); }
      async snapshot() { return await req('vehicle.snapshot', { vehicle: await handleOf(this) }); }
      async restore() { return await req('vehicle.restore', { vehicle: await handleOf(this) }); }
    }
    const seatIndex = seat => {
      if (typeof seat === 'number' && Number.isInteger(seat)) return seat;
      const i = SEATS[lower(seat)];
      if (i === undefined) throw new GtaError(`Unknown seat ${mistakes.shown(seat)}: use "driver", "passenger", or a seat index (-1 driver, 0 front passenger, 1.. rear).`, { fix: src => mistakes.swap(src, seat, 'passenger') });
      return i;
    };
    const vec = p => {
      if (Array.isArray(p) && p.some(n => typeof n === 'string') && p.every(n => String(n).trim() && Number.isFinite(Number(n)))) p = p.map(Number);
      if (Array.isArray(p) && p.length === 3 && p.every(n => typeof n === 'number' && Number.isFinite(n))) return p;
      if (Array.isArray(p) && p.length === 2 && p.every(n => typeof n === 'number' && Number.isFinite(n))) return [p[0], p[1], 0];
      if (p && typeof p === 'object' && typeof p.x === 'number') return [p.x, p.y, p.z ?? 0];
      if (p && typeof p === 'object' && Array.isArray(p.pos)) return vec(p.pos);
      throw new GtaError(`Expected a position [x, y, z], got ${mistakes.shown(p)}.${Array.isArray(p) && p.some(Number.isNaN) ? ' NaN comes of a value that was not there: log what it was made of.' : ''}`);
    };
    const recPos = rec => (Array.isArray(rec.pos) ? vec(rec.pos) : typeof rec.x === 'number' ? [rec.x, rec.y, rec.z ?? 0] : (() => { throw new GtaError(`"${rec.name}" has no coordinates on file: me.goto() it, or pass [x, y, z].`); })());
    // A position from [x, y, z], an entity, a record with pos, or a place name.
    const point = async p => {
      if (p instanceof Entity) return await p.pos();
      if (typeof p === 'string') return recPos(await E.resolve('place', p, { strict: true, kinds: ['place', 'interior', 'area'] }));
      return vec(p);
    };
    // Every call that acts on somebody comes through here. Nobody is refused: an operation that is sent without its
    // entity would take the player for some of them.
    const handleOf = async e => {
      if (typeof e === 'string' && e.trim()) return e;
      if (e === undefined || e === null || e.handle === undefined || e.handle === null || e.handle === '')
        throw new GtaError(`This call needs somebody or something of the game (a Ped, a Vehicle, an Entity, or me for the player), and it got ${e === undefined || e === null || typeof e !== 'object' ? String(e) : 'one without a handle'}.`);
      if (e.handle !== 'player') return e.handle;
      if (!s.playerFresh) await E.refreshPlayer(cur());
      return s.player || await me.ref();
    };
    const typed = async handle => {
      const e = new Entity(handle);
      const [exists, isPed, isVeh] = await calls([{ name: 'DOES_ENTITY_EXIST', args: [e] }, { name: 'IS_ENTITY_A_PED', args: [e] }, { name: 'IS_ENTITY_A_VEHICLE', args: [e] }]);
      if (!exists) throw new GtaError(`Entity ${handle} is not in the world (any more).`);
      return isVeh ? new Vehicle(handle) : isPed ? new Ped(handle) : e;
    };

    // ---- the player ----
    class Player extends Ped {
      constructor() { super('player'); }
      // "Forward" on the controls is where the camera looks, not where the player faces: turning the player turns both.
      async face(target, { camera = true, ...opts } = {}) {
        const r = await super.face(target, opts);
        if (!camera || s.offline) return r;
        await call1('_RESET_GAMEPLAY_CAM_HEADING_AND_PITCH').catch(e => { if (e instanceof GameLostError) throw e; });
        return r && typeof r === 'object' ? { ...r, camera: 'put behind the player' } : r;
      }
      async ref() {
        const value = await call1('PLAYER_PED_ID');
        const h = value && value.handle ? value.handle : value;
        if (h) s.player = E.playerHandle = h; s.playerFresh = true;
        return h;
      }
      // Where the player is, in the game's own names: areas smallest first, and the nearest named place.
      async where() {
        const pos = await this.pos();
        const K = await E.know();
        return { pos, ...(K ? { areas: K.whereIs(pos), nearest: K.nearestPlace(pos) } : {}) };
      }
      async teleport(p, { exact = false } = {}) {
        if (!Array.isArray(p) || p.length < 2 || p.some(n => typeof n !== 'number' || !Number.isFinite(n))) throw new GtaError('me.teleport([x, y]) or me.teleport([x, y, z]).');
        if (exact && p.length !== 3) throw new GtaError('me.teleport(..., { exact: true }) needs [x, y, z].');
        let unavailable = 'the addon that is running has no world.teleport operation';
        if ((s.h.protocol || 3) >= 4) {
          const r = await req('world.teleport', { pos: p, exact: !!exact }, { timeout: 25000 });
          if (r.ok && r.value && Array.isArray(r.value.pos)) {
            return { pos: r.value.pos, ...(r.value.groundZ !== undefined ? { groundZ: r.value.groundZ } : {}), ...(r.value.water ? { water: true } : {}), state: r.state };
          }
          if (r.state === 'failed' || r.state === 'timed_out') {
            throw new GtaError(`Teleport to [${p.map(n => round(n, 1)).join(', ')}] failed (${r.state}): ${r.reason || 'landing verification failed (rolled back)'}`);
          }
          unavailable = `world.teleport answered ${r.state || 'without a position'}${r.reason ? ': ' + r.reason : ''}`;
        }
        // Without the ground-aware operation only an exact position can be honoured.
        if (!exact) throw new GtaError(`me.teleport([x, y]) needs the engine's ground-aware teleport, and ${unavailable}. me.teleport([x, y, z], { exact: true }) puts you at an exact point.`);
        const v = await this.vehicle();
        const subject = v || this;
        await subject.setPos(p);
        await awaitConds([cond.near(subject, p, 4)], { timeout: 2000 });
        const pos = await this.pos();
        const off = Math.hypot(pos[0] - p[0], pos[1] - p[1]);
        if (off > 60) throw new GtaError(`The teleport to [${p.map(n => round(n, 1)).join(', ')}] left the player at [${pos.join(', ')}], ${Math.round(off)} m away: the game refused the spot (in a mission, a cutscene, or the world there did not load).`);
        return { pos };
      }
      // Go to a named place: a map location, an interior (put inside it, exactly), or an area (its centre, on the ground).
      async goto(place) {
        const rec = await E.resolve('place', place, { strict: true, kinds: ['place', 'interior', 'area'] });
        const directPos = recPos(rec);
        const r = rec.kind === 'interior' ? await this.teleport(directPos, { exact: true }) : await this.teleport(directPos.slice(0, 2));
        return { place: rec.name, kind: rec.kind, pos: r.pos.map(n => round(n, 1)), ...(rec.kind === 'interior' ? { note: 'put at the interior\'s own position; if the room is not drawn, walk a step or use its entrance' } : {}) };
      }
      async give(weapon, { equip = true, fillAmmo = true, count = 1, fit = 'auto' } = {}) {
        const rec = await E.resolve('weapon', weapon).catch(() => null);
        if (rec) picked('me.give', weapon, rec);
        const idStr = rec ? String(rec.hash || rec.id || '') : (typeof weapon === 'string' ? weapon.trim() : '');
        const id = /^0x[0-9a-f]{1,8}$/i.test(idStr)
          ? parseInt(idStr, 16)
          : (/0x([0-9A-Fa-f]{8})/.exec((rec && rec.desc) || '') ? parseInt(RegExp.$1, 16) : null);
        let why = 'the addon that is running has no ped.giveWeapon operation';
        if ((s.h.protocol || 3) >= 4 && (id !== null || typeof weapon === 'string')) {
          const r = await req('ped.giveWeapon', {
            ped: await handleOf(this),
            weapon: id !== null ? '0x' + (id >>> 0).toString(16).toUpperCase() : String(weapon),
            equip: !!equip, fillAmmo: !!fillAmmo, count, fit,
          }, { timeout: 20000 }).catch(e => { if (e instanceof GameLostError) throw e; return { state: 'unsupported', reason: e.message }; });
          if (r && r.state !== 'unsupported') {
            if (!r.ok) throw new GtaError(`me.give("${(rec && rec.name) || weapon}") failed: ${r.reason || r.state}`);
            return { weapon: (rec && rec.name) || String(weapon), carried: !!(r.value && (r.value.carried || r.value.has)), ...(r.value || {}), state: r.state };
          }
          if (r && r.reason) why = r.reason;
        }
        throw new GtaError(`me.give("${weapon}"): the weapon could not be given (${why}).`);
      }
      async weapons() {
        const list = files.weaponList();
        const have = [];
        for (let i = 0; i < list.length; i += 400) {
          const part = list.slice(i, i + 400);
          const got = await calls(part.map(w => ({ name: 'HAS_PED_GOT_WEAPON', args: [this, w.hash, 0, false] })));
          part.forEach((w, k) => { if (got[k]) have.push(w.name); });
        }
        return have;
      }
      async heal() {
        const r = await req('entity.heal', { entity: await handleOf(this) });
        return { ...(r.value || { health: await this.health(), appearancePreserved: true }), state: r.state };
      }
      // The real protagonist switch: control and camera move to the other story character's own ped.
      async switchTo(who, { keepPosition = true } = {}) {
        const want = /^\s*j/i.test(String(who)) ? 'Jason' : /^\s*l/i.test(String(who)) ? 'Lucia' : null;
        if (!want) throw new GtaError('me.switchTo("Jason") or me.switchTo("Lucia"): the two story characters. To look like anyone else use me.wearLook(index, donorModel).');
        const [wasEnt, at] = await calls([{ name: 'PLAYER_PED_ID', args: [] }, { name: 'GET_ENTITY_COORDS', args: ['$1', false] }]);
        const was = wasEnt && wasEnt.handle ? wasEnt.handle : wasEnt;
        if (was) s.player = E.playerHandle = was; s.playerFresh = true;
        const isWanted = name => new RegExp(want, 'i').test(String(name || ''));
        const nowPed = async () => { const h = await this.ref(); s.models.delete('player'); s.models.delete(was); return h; };
        const changed = async () => { for (let i = 0; i < 40; i++) { const h = await nowPed(); if (h && h !== was) return h; await sleep(150); } return null; };
        let method = 'protagonist.switch', extra = {};
        try {
          // protagonist.switch { to }: the addon brings the other lead in if the game has them parked, moves control,
          // waits until the game reports it and answers verified, refused (with the reason) or failed.
          const r = await engineOp('me.switchTo', ['protagonist.switch'], { to: want.toLowerCase() }, { timeout: 90000 });
          extra = settled('me.switchTo("' + want + '")', r) || {};
          if (r && r.evidence && r.evidence.method) method = r.evidence.method;
          const ped = await nowPed();
          if (extra.switched === false) return { ...extra, character: want, ped, switched: false, already: true, method, was, state: 'verified' };
          if (keepPosition && !extra.simulated) { const p = await this.pos(); if (Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) > 3) await this.setPos(at); }
          return { ...extra, character: want, ped, switched: true, method, was, state: 'verified' };
        } catch (e) {
          if (!(e instanceof GtaError) || !/is not in the addon build/.test(e.message)) throw e;
          // An addon without the operation: the game's own native, given the other protagonist's ped (the way the
          // game's scripts call it: _CHANGE_PLAYER_TO_PED(GET_PLAYER_INDEX(), ped, ...)).
          method = 'natives (_CHANGE_PLAYER_TO_PED)';
          if (isWanted(await this.name())) return { character: want, ped: was, switched: false, already: true, method, was };
          const find = async radius => (await scan({ radius, hops: 2, kinds: 'peds' })).peds.find(p => isWanted(p.label) && /player|protag|^jason$|^lucia$/i.test(String(p.label)));
          const other = await find(400);
          if (!other) throw new GtaError(`me.switchTo("${want}"): ${want}'s own ped is not in the world, and this addon build cannot bring a parked story character in (that is the protagonist.switch operation of the current addon: tools\\sync.ps1).`);
          const index = await call1('GET_PLAYER_INDEX');
          await call1('_CHANGE_PLAYER_TO_PED', index, other, false, false, false);
        }
        const ped = await changed();
        if (!ped) throw new GtaError(`me.switchTo("${want}"): the game still reports the same player ped after 6 s; control did not move (a mission, a cutscene or a fade can refuse a switch).`);
        if (keepPosition) { const p = await this.pos(); if (Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) > 3) await this.setPos(at); }
        return { ...extra, character: want, ped, switched: true, method, was };
      }
      async enter(vehicle, seat = 'driver') {
        if (!(vehicle && typeof vehicle.put === 'function')) vehicle = await typed(vehicle && vehicle.handle ? vehicle.handle : vehicle);
        return await vehicle.put(this, seat);
      }
      async leave() {
        if (s.h.multi && s.player) {
          const { stoppedNull, wait: out } = await callsWithUntil([
            { name: 'GET_VEHICLE_PED_IS_USING', args: [this, false] },
            { name: 'GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS', args: ['$1', [-3, 0, 0.5]] },
            { name: 'CLEAR_PED_TASKS_IMMEDIATELY', args: [this, true, true] },
            { name: 'SET_ENTITY_COORDS_NO_OFFSET', args: [this, '$2', false, false, false, -1] },
          ], [cond.inVehicle(this, false)], { timeout: 2000, stopIfNull: 0 });
          const onFoot = !!stoppedNull || !out.timed_out;
          return { onFoot, state: onFoot ? 'verified' : 'failed' };
        }
        const v = await this.vehicle();
        if (!v) return { onFoot: true, state: 'verified' };
        const { wait: out } = await callsWithUntil([
          { name: 'GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS', args: [v, [-3, 0, 0.5]] },
          { name: 'CLEAR_PED_TASKS_IMMEDIATELY', args: [this, true, true] },
          { name: 'SET_ENTITY_COORDS_NO_OFFSET', args: [this, '$1', false, false, false, -1] },
        ], [cond.inVehicle(this, false)], { timeout: 2000 });
        return { onFoot: !out.timed_out, state: out.timed_out ? 'failed' : 'verified' };
      }
    }
    const me = new Player(); E.here = () => me.pos();

    // ---- first-class Group & scene ----
    class Group {
      constructor(name, members) {
        this.name = name;
        this.members = members;
        this._lastReport = null;
      }
      get length() { return this.members.length; }
      [Symbol.iterator]() { return this.members[Symbol.iterator](); }  // const [a, b] = await spawn.peds(...)
      toJSON() { return { group: this.name, count: this.members.length, members: this.members.map(m => m.toJSON()) }; }
      async inspect() {
        const r = await req('group.inspect', { name: this.name });
        return (r.value && r.value.members) || [];
      }
      async layout(opts = {}) {
        const body = { name: this.name, ...opts };
        if (opts.at !== undefined) body.at = await point(opts.at);
        return (this._lastReport = await req('group.layout', body));
      }
      async hold(opts = {}) { for (const k of ['freeze', 'resistKnockdown']) if (opts[k] !== undefined) opts = { ...opts, [k]: onOff(opts[k], `group.hold: ${k}`, GtaError) }; return (this._lastReport = await req('group.apply', { name: this.name, action: 'hold', ...opts })); }
      async release() { return (this._lastReport = await req('group.apply', { name: this.name, action: 'release' })); }
      async face(targetOrDeg, opts = {}) {
        const body = { name: this.name, action: 'face', ...opts };
        if (typeof targetOrDeg === 'number' && !Number.isFinite(targetOrDeg)) throw new GtaError('group.face(degrees | entity | [x, y, z]): that is no number.');
        if (typeof targetOrDeg === 'number') body.heading = targetOrDeg;
        else if (targetOrDeg instanceof Entity) body.target = await handleOf(targetOrDeg);
        else body.target = await point(targetOrDeg);
        return (this._lastReport = await req('group.apply', body));
      }
      async scenario(nameOrHash, opts = {}) {
        const hash = await resolveScenarioHash(nameOrHash);
        const r = await req('group.apply', { name: this.name, action: 'scenario', scenario: hash, ...opts });
        this._lastReport = r;
        return { ...(r.value || {}), state: r.state, ok: r.ok };
      }
      async strip(opts = {}) {
        noLostOptions(opts, ['categories'], 'group.strip', GtaError); if (opts.stayUndressed !== undefined) opts = { ...opts, stayUndressed: onOff(opts.stayUndressed, 'group.strip: stayUndressed', GtaError) };
        const r = await req('group.apply', { name: this.name, action: 'strip', ...opts }, { timeout: 30000 });
        this._lastReport = r;
        return { ...(r.value || {}), state: r.state, ok: r.ok };
      }
      async freeze(on = true) { return (this._lastReport = await req('group.apply', { name: this.name, action: 'freeze', on: onOff(on, 'group.freeze', GtaError) })); }
      // A group that is gone already (scene.stop took it along) is what was asked for, not an error.
      async delete({ deleteEntities = true } = {}) {
        try { return await req('group.destroy', { name: this.name, deleteEntities }); }
        catch (e) { if (!/unknown group/.test(e.message)) throw e; return { ok: true, state: 'verified', value: { destroyed: true, deletedEntities: 0 }, note: 'it was gone already' }; }
      }
      report() { return { group: this.name, count: this.members.length, last: this._lastReport }; }
    }
    const group = async (entities, name) => {
      const list = [];
      for (const e of entities || []) list.push(e instanceof Entity ? await handleOf(e) : String(e));
      const r = await req('group.create', { ...(name ? { name } : {}), entities: list });
      const gName = (r.value && r.value.name) || name || 'group';
      const wrapped = (entities || []).map(e => (e instanceof Entity ? e : new Ped(String(e))));
      return new Group(gName, wrapped);
    };
    const scene = {
      start: async (nameOrOpts, opts = {}) => {
        const body = typeof nameOrOpts === 'object' && nameOrOpts ? { ...nameOrOpts } : { name: nameOrOpts, ...opts };
        if (Array.isArray(body.members)) {
          body.entities = await Promise.all(body.members.map(m => handleOf(m)));
          delete body.members;
        }
        return await req('scene.start', body);
      },
      status: async name => await req('scene.status', { name }),
      stop: async (name, { cleanup = true } = {}) => await req('scene.stop', { name, cleanup }),
    };

    // ---- spawn ----
    // An option a spawn call does not have is refused before anything is made. Ignoring it is worse than an error:
    // spawn.ped(model, { pos }) used to put the ped at the default spot, on top of the one made just before, and
    // the script went on as if both stood where it had said.
    const meant = { pos: 'at', position: 'at', coords: 'at', coord: 'at', location: 'at', where: 'at', xyz: 'at', rotation: 'heading', rot: 'heading', yaw: 'heading', h: 'heading', facing: 'heading',
      frozen: 'hold', freeze: 'hold', calm: 'hold', model: null, n: 'count', number: 'count', gap: 'spacing', distance: 'spacing' };
    const spawnOpts = (name, opts, known) => {
      if (opts == null) return {};
      if (Array.isArray(opts) && known.includes('at')) { s.note(`${name}: a place goes into the options, { at: [x, y, z] }; it was taken so.`); opts = { at: opts }; }
      opts = typeof opts === 'object' && !(opts instanceof Entity) ? mistakes.repairOptions(name, opts, known, text => s.note(text)) : opts;
      if (typeof opts !== 'object' || Array.isArray(opts) || opts instanceof Entity) throw new GtaError(`${name}: the options are an object ({ ${known.join(', ')} }); a place goes in as { at: [x, y, z] }. Nothing was spawned.`);
      const extra = Object.keys(opts).filter(k => !known.includes(k));
      if (!extra.length) return opts;
      const hints = extra.map(k => { const to = meant[k]; return to && known.includes(to) ? `"${k}" is ${to} here` : null; }).filter(Boolean);
      throw new GtaError(`${name}: no option ${extra.map(k => JSON.stringify(k)).join(', ')}${hints.length ? ' (' + hints.join('; ') + ')' : ''}. Its options are ${known.join(', ')}. Nothing was spawned.`, { fix: mistakes.howTo(name) });
    };
    const needModel = (name, what) => { if (what === undefined || what === null || what === '' || (typeof what === 'object' && !(what.model || what.id || what.hash || what.name))) throw new GtaError(`${name} needs to know what to make (a name, a model or a record from facts), and it got ${mistakes.shown(what)}.`, { fix: mistakes.howTo(name) }); };
    const spawn = {
      vehicle: async (what, vopts) => {
        needModel('spawn.vehicle', what);
        const { inside = true, keepPrevious, at, heading, ...way } = spawnOpts('spawn.vehicle', vopts, ['inside', 'keepPrevious', 'at', ...TURNS]), tilt = ctx.turning.read({ heading, ...way }, 'spawn.vehicle');
        const version = versionNamed(what);  // "police car", "taxi": an ordinary model with those parts on
        const rec = await E.resolve('vehicle', version ? version.model : what).catch(() => null);
        if (rec && !version) picked('spawn.vehicle', what, rec);
        const model = (rec && (rec.model || rec.id)) || (typeof what === 'string' ? what : what?.model || what?.id || rec?.name);
        const pos = at !== undefined ? await point(at) : undefined;
        const r = await req('spawn.create', {
          kind: 'vehicle', model, inside: !!inside,
          // Asked for nothing: only the last car the player was put in makes room, and only for the next one like it.
          keepPrevious: keepPrevious !== false, ...(keepPrevious === undefined && inside ? { replaceSeated: true } : {}),
          ...(pos ? { at: pos } : {}), ...((tilt?.heading ?? heading) !== undefined ? { heading: tilt?.heading ?? heading } : {}),
        }, { timeout: 30000 });
        if (!r.ok || !r.value || !r.value.handle) throw new GtaError(`spawn.vehicle("${(rec && rec.name) || model}") failed: ${r.reason || 'unknown error'}.${rec ? '' : await E.nearest('vehicle', model)}`);
        const v = new Vehicle(r.value.handle);
        v.label = (rec && rec.name) || String(model);
        // Made high up it hangs there asleep, whatever its velocity is set to: only a push along its nose wakes it (from
        // 28 m and more, seven ways tried). Over ground that is not loaded it stays: it would fall through.
        if (r.value.onGround === false && !(r.warnings || []).some(w => /not loaded, so it hangs/.test(w))) await call1('SET_VEHICLE_FORWARD_SPEED', v, 1, false).catch(() => {});
        // Where it ended up when that is not simply "ahead", and what is wrong with the spot: said, since the
        // script gets an entity back and would not see it otherwise.
        if (r.value.placed) { v.placed = r.value.placed; also('spawn.vehicle', r.value.placed); }
        if (r.value.replaced) also('spawn.vehicle', `the car made for the player before (${r.value.replaced}) was removed to make room; keepPrevious: true, or a name, keeps it`);
        if (Array.isArray(r.warnings) && r.warnings.length) { v.warnings = r.warnings; for (const w of r.warnings) log(`spawn.vehicle: ${w}.`); }
        if (r.value.model) s.models.set(r.value.handle, modelText(r.value.model));
        if (version) {
          const fitted = await v.applyPreset(version.presets[0]).catch(e => ({ state: 'failed', reason: e.message }));
          v.label = v.version = version.name;
          if (fitted.state !== 'verified') { v.warnings = [...(v.warnings || []), `the ${version.name} parts: ${fitted.state}${fitted.reason ? ', ' + fitted.reason : ''}`]; log(`spawn.vehicle: ${v.warnings.at(-1)}.`); }
        }
        if (tilt) await ctx.turning.made(v, tilt, 'spawn.vehicle', log);
        return v;
      },
      ped: async (what, popts) => {
        needModel('spawn.ped', what);
        const { at, heading, facing, keepPrevious = true, hold = false, tags, ...way } = spawnOpts('spawn.ped', popts, ['at', 'facing', 'tags', 'keepPrevious', ...TURNS]);
        // hold alone is what it always was here: put and calm.
        const lean = way.pitch !== undefined || way.roll !== undefined || way.rot !== undefined, tilt = lean ? ctx.turning.read({ heading, ...way, hold }, 'spawn.ped') : null;
        if (tilt) ctx.turning.possible(tilt, 'ped', 'spawn.ped');
        if (popts && typeof popts === 'object' && 'facing' in popts && (facing === undefined || facing === null)) throw new GtaError('spawn.ped({ facing }): it was given but empty. Leave it out, or give an entity or a place. Nothing was spawned.');
        const towards = facing === undefined ? null : typeof facing === 'number' ? facing : facing === 'me' ? me : facing;
        // A model's own name may be missing from the lists; words that describe somebody are no model's name.
        const rec = await E.resolve('ped', what).catch(e => { if (typeof what === 'string' && /\s/.test(what.trim())) throw e; return null; });
        if (rec) picked('spawn.ped', what, rec);
        const model = (rec && (rec.model || rec.id)) || (typeof what === 'string' ? what : what?.model || what?.id);
        const pos = at !== undefined ? await point(at) : undefined;
        const make = async () => await req('spawn.create', {
          kind: 'ped', model, keepPrevious: !!keepPrevious,
          ...(pos ? { at: pos } : {}), ...((tilt?.heading ?? heading) !== undefined ? { heading: tilt?.heading ?? heading } : {}), ...(tags ? { tags } : {}),
        }, { timeout: 30000 });
        let r = await make();
        // Just after a long teleport the game can turn down a model it takes a second later: a known one is asked again.
        if (!r.ok && rec && /refused to spawn/.test(r.reason || '')) { await sleep(1000); r = await make(); }
        if (!r.ok || !r.value || !r.value.handle) throw new GtaError(`spawn.ped(${JSON.stringify(what)}) failed: ${r.reason || 'unknown error'}.${rec ? '' : await E.nearest('ped', what)}`);
        const p = new Ped(r.value.handle);
        p.label = (rec && rec.name) || String(model);
        if (r.value.model) s.models.set(r.value.handle, modelText(r.value.model));
        if (r.value.placed) { p.placed = r.value.placed; also('spawn.ped', r.value.placed); }
        if (Array.isArray(r.warnings) && r.warnings.length) { p.warnings = r.warnings; for (const w of r.warnings) log(`spawn.ped: ${w}.`); }
        if (hold && r.value.aboveFloorM) log(`spawn.ped: held ${r.value.aboveFloorM} m above the floor, in the air. at is where the feet go (a height within reach of the floor stands them on it).`);
        if (towards !== null) await p.setHeading(typeof towards === 'number' ? towards : await p.headingTo(towards));
        if (hold) await p.hold();
        if (tilt) await ctx.turning.made(p, { ...tilt, ...(towards !== null ? { heading: undefined } : {}) }, 'spawn.ped', log);
        return p;
      },
      peds: async (whatOrList, countOrOpts = 1, maybeOpts = {}) => {
        let opts = typeof countOrOpts === 'object' && countOrOpts ? countOrOpts : { count: countOrOpts, ...maybeOpts };
        opts = spawnOpts('spawn.peds', opts, ['count', 'formation', 'spacing', 'cols', 'at', 'facing', 'name', 'tags', 'positions', ...TURNS]);
        const lean = opts.pitch !== undefined || opts.roll !== undefined || opts.rot !== undefined, tilt = lean ? ctx.turning.read({ ...opts, hold: !!opts.hold }, 'spawn.peds') : null;
        if (tilt) { ctx.turning.possible(tilt, 'ped', 'spawn.peds'); if (tilt.heading !== undefined) opts = { ...opts, heading: tilt.heading }; }
        const models = [];
        if (Array.isArray(whatOrList)) {
          for (const w of whatOrList) {
            const rec = await E.resolve('ped', w).catch(() => null);
            models.push((rec && (rec.model || rec.id)) || String(w));
          }
        } else {
          const rec = await E.resolve('ped', whatOrList).catch(() => null);
          const m = (rec && (rec.model || rec.id)) || String(whatOrList);
          const n = Math.trunc(Number(opts.count) || 1);
          if (!(n >= 1 && n <= 1024)) throw new GtaError(`spawn.peds(model, count): count is 1 to 1024, got ${JSON.stringify(opts.count)}.`);
          for (let i = 0; i < n; i++) models.push(m);
        }
        if (!models.length) throw new GtaError('spawn.peds(modelOrList, count, opts): give a model, or a list with one model per ped.');
        const body = {
          kind: 'ped',
          formation: opts.formation || 'line',
          ...(opts.spacing !== undefined ? { spacing: opts.spacing } : {}),
          ...(opts.cols !== undefined ? { cols: opts.cols } : {}),
          ...(opts.heading !== undefined ? { heading: opts.heading } : {}),
          ...(opts.hold !== undefined ? { hold: !!opts.hold } : {}),
          ...(opts.tags ? { tags: opts.tags } : {}),
          ...(opts.positions ? { positions: opts.positions } : {}),
        };
        if (opts.at !== undefined) body.at = await point(opts.at);
        if (opts.facing !== undefined) body.facing = opts.facing === me || opts.facing === 'me' ? 'me' : await point(opts.facing);
        // The engine creates at most 64 per request: a larger cast is made in batches, then laid out as one formation.
        const made = [], problems = [];
        for (let i = 0; i < models.length; i += 64) {
          const r = await req('spawn.many', { ...body, models: models.slice(i, i + 64) }, { timeout: 60000 });
          if (r && (r.ok === false || r.state === 'failed') && r.reason) problems.push(r.reason);
          for (const x of (r.value && r.value.entities) || []) {
            if (!x.exists || !x.handle) continue;
            const p = new Ped(x.handle);
            p.label = files.modelName(x.model) || x.id;
            if (x.model) s.models.set(x.handle, modelText(x.model));
            made.push(p);
          }
        }
        if (!made.length) throw new GtaError(`spawn.peds: nobody was made of ${[...new Set(models)].slice(0, 3).map(m => JSON.stringify(m)).join(', ')}: ${[...new Set(problems)].slice(0, 2).join('; ') || 'the game knows no such model'}.${await E.nearest('ped', models[0])}`);
        const g = await group(made, opts.name);
        g.requested = models.length;
        if (models.length > 64 && made.length) {
          const lay = { formation: body.formation, ...(opts.spacing !== undefined ? { spacing: opts.spacing } : {}), ...(opts.cols !== undefined ? { cols: opts.cols } : {}), ...(opts.heading !== undefined ? { heading: opts.heading } : {}) };
          if (body.at) lay.at = body.at;
          await g.layout(lay);
          if (opts.facing !== undefined) await g.face(opts.facing === 'me' ? me : opts.facing);
          if (opts.hold) await g.hold();
        }
        // Each about their own axes, the way they already face.
        if (tilt) await Promise.all(made.map(p => ctx.turning.made(p, { ...tilt, heading: undefined }, 'spawn.peds', log)));
        // Fewer than asked for is said, never left for the caller to find out.
        if (made.length < models.length) log(`spawn.peds: ${made.length} of ${models.length} exist${problems.length ? ' (' + [...new Set(problems)].slice(0, 2).join('; ') + ')' : ''}. Check group.length; a model that is not streamed in yet can be retried.`);
        return g;
      },
      bodyguard: async (bopts) => {
        const { type, weapons, toughness, model, at, heading, count } = spawnOpts('spawn.bodyguard', bopts, ['type', 'weapons', 'toughness', 'model', 'at', 'heading', 'count']);
        if (count !== undefined) {
          if (!(Number.isInteger(count) && count >= 1 && count <= 7)) throw new GtaError('spawn.bodyguard({ count }): 1 to 7, as many as one group of the game holds with the player.');
          // Side by side in a half circle behind the player, or round the place that was given.
          const mid = at !== undefined ? await point(at) : null, one = { type, weapons, toughness, model, heading }, team = [];
          for (let i = 0; i < count; i++) {
            const a = (count === 1 ? 0 : -60 + 120 * i / (count - 1)) / RAD, off = [2.4 * Math.sin(a), -2.4 * Math.cos(a), 0];
            const spot = mid ? [mid[0] + off[0], mid[1] + off[1], mid[2]] : await call1('GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS', me, off);
            team.push(await spawn.bodyguard(Object.fromEntries(Object.entries({ ...one, at: spot }).filter(([, v]) => v !== undefined))));
          }
          return team;
        }
        const none = !weapons || /^none$/i.test(String(weapons)), arms = none ? null : await E.resolve('weapon', weapons).catch(e => { if (/^0x/i.test(String(weapons))) return null; throw e; });
        {
          let guardModel = model;
          if (!guardModel && type) {
            const rec = await E.resolve('ped', type).catch(() => null);
            guardModel = rec ? (rec.model || rec.id) : type;
          }
          if (!guardModel) guardModel = 'cs_valentinabodyguard';
          const guard = await spawn.ped(guardModel, { at, heading, keepPrevious: true, tags: ['bodyguard'] });
          const wantInv = !!(toughness && /invincible|god/i.test(String(toughness)));
          if (wantInv) await call1('SET_ENTITY_INVINCIBLE', guard, true).catch(() => {});
          // The group the player's body is in. GET_PLAYER_GROUP answers 0 on this build, which is no group: nobody ever joined it.
          const group = await call1('GET_PED_GROUP_INDEX', me).catch(() => null);
          if (group) await call1('SET_PED_AS_GROUP_MEMBER', guard, group).catch(() => {});
          // Read back: a guard who is not in the player's group stands where they are. The game takes a moment to count them in.
          guard.inGroup = false;
          for (let i = 0; group && i < 10 && !guard.inGroup; i++) { if (i) await sleep(100); guard.inGroup = !!await call1('IS_PED_GROUP_MEMBER', guard, group, false).catch(() => false); }
          if (!guard.inGroup) log('The bodyguard was spawned and is not in the player\'s group: they do not come along by themselves. ped.follow(me) makes them walk behind, ped.getIn(car) sends them into a car.');
          if (!none) {
            const wRec = arms;
            const wId = wRec ? String(wRec.hash || wRec.id || weapons) : String(weapons);
            // The bodyguard exists either way; a weapon that did not arrive is said, never swallowed, and a game that
            // went away is not an unarmed bodyguard.
            const armed = await req('ped.giveWeapon', { ped: await handleOf(guard), weapon: wId, equip: true, fillAmmo: true }, { timeout: 15000 })
              .catch(e => { if (e instanceof GameLostError) throw e; return { ok: false, reason: e.message }; });
            if (!armed || armed.ok === false) log(`The bodyguard was spawned without the weapon "${weapons}": ${(armed && armed.reason) || 'the game did not add it'}.`);
            guard.armed = !!(armed && armed.ok !== false);
          }
          return guard;
        }
      },
      model: async (model, mopts) => {
        needModel('spawn.model', model);
        const { kind = 'object', at, heading: way = 0, facing, ...lean } = spawnOpts('spawn.model', mopts, ['kind', 'at', 'facing', ...TURNS]);
        const tilt = ctx.turning.read({ ...(mopts?.heading !== undefined ? { heading: way } : {}), ...lean }, 'spawn.model'), heading = tilt?.heading ?? way;
        if (!['object', 'vehicle', 'ped'].includes(kind)) throw new GtaError('spawn.model(name, { kind }): kind is "object", "vehicle" or "ped".');
        if (tilt) ctx.turning.possible(tilt, kind, 'spawn.model');
        // "traffic cone": the prop that word means.
        const meant = kind === 'object' && typeof model === 'string' ? thingNamed(model) : null;
        if (meant) { log(`spawn.model: "${model}" is ${meant}.`); model = meant; }
        const pos = at ? vec(at) : await call1('GET_OFFSET_FROM_ENTITY_IN_WORLD_COORDS', me, [0, 2.5, 0]);
        const key = /^0x[0-9a-f]{9,16}$/i.test(String(model)) ? model : hex(modelKey(model));
        const r = await req('spawn', { kind, model: key, pos, heading: Number(heading) / RAD }, { timeout: 30000 }).catch(async e => {
          if (/refused to create/.test(e.message)) e.message = `spawn.model(${JSON.stringify(model)}): ${e.message.replace(/\.$/, '')}.${await E.nearest(kind, model)}`;
          throw e;
        });
        const handle = r.cells.join(':');
        const x = kind === 'vehicle' ? new Vehicle(handle) : kind === 'ped' ? new Ped(handle) : new Entity(handle);
        x.label = String(model);
        // The front first: turning it to somebody would stand a loose thing upright again.
        if (facing !== undefined) { const turned = await x.face(facing); if (typeof turned?.front === 'string') s.note(`spawn.model(${JSON.stringify(String(model))}, { facing }): ${turned.front}`); }
        if (tilt) await ctx.turning.made(x, facing === undefined ? tilt : { ...tilt, heading: undefined }, 'spawn.model', log);
        return x;
      },
      list: async (opts = {}) => (await req('spawn.list', worded(opts, 'kind'))).value?.entities || [],
      recent: async ({ client } = {}) => {
        if (client != null && typeof client !== 'string') throw new GtaError('spawn.recent: client is the name a client gave the game (a string; "" for what no named client made)');
        const led = (await req('ledger.list', { owner: 'auteur', ...(client != null && { client }) })).entities || [];
        // An addon from before client names ignores the filter: say so rather than hand back everybody's work.
        if (client != null && E.bridge.hello?.client === undefined) throw new GtaError('spawn.recent: this addon does not record which client made an entity; update Auteur.asi');
        return led.reverse().map(e => {
          const x = e.kind === 'ped' ? new Ped(e.handle) : e.kind === 'vehicle' ? new Vehicle(e.handle) : new Entity(e.handle);
          x.label = files.modelName(e.model) || e.id;
          if (e.client) x.client = e.client;
          x.source = e.source;
          return x;
        });
      },
    };

    // ---- world: everything around, read in one frame ----
    const COMMON = [['GET_ENTITY_COORDS', '$e', false], ['GET_ENTITY_MODEL', '$e'], ['GET_ENTITY_SPEED', '$e'], ['GET_ENTITY_HEALTH', '$e'], ['GET_ENTITY_HEADING', '$e'], ['IS_ENTITY_DEAD', '$e']];
    const FOR_PEDS = [['GET_VEHICLE_PED_IS_USING', '$e', false], ['IS_PED_A_PLAYER', '$e']];
    const FOR_VEHICLES = [['GET_PED_IN_VEHICLE_SEAT', '$e', -1]];
    const tpl = list => buildTemplate(E.natives, list.map(c => ({ name: c[0], args: c.slice(1) })));
    // A text where a call takes options is the option a text would be.
    const worded = (opts, as) => (typeof opts === 'string' ? { [as]: opts } : opts ?? {});
    // Scenario points nearby. The game knows a kind of scenario by its hash only: words are looked up among the known ones.
    const scenarioPoints = async (op, given) => {
      const { query, ...opts } = worded(given, 'query');
      if (query === undefined) return await req(op, opts);
      const K = await needK(), kinds = new Map(K.search(String(query), { kinds: ['animation'], limit: 1024 }).filter(h => h.hash).map(h => [lower(h.hash), h.name]));
      if (!kinds.size) throw new GtaError(`No kind of scenario is known by the words ${JSON.stringify(String(query))}. That is what people can be told to do at a spot: try one word ("sit", "lean", "smoke", "dance"), or leave the words out for every point nearby. Clips are found with anim.clips(words).`);
      const r = await req(op, { ...opts, types: [...kinds.keys()] });
      if (!Array.isArray(r?.value?.points)) return r;
      const points = r.value.points.filter(p => kinds.has(lower(p.type))).map(p => ({ ...p, name: kinds.get(lower(p.type)) }));
      return { ...r, value: { ...r.value, points, count: points.length, kindsLookedFor: kinds.size } };
    };
    // The player, the vehicle they are in and every ped and vehicle discovered (ledger + nearby + seats).
    const scan = async ({ radius = 150, hops = 1, max = 256, kinds = 'all', extra, as } = {}) => {
      if ((s.h.protocol || 3) >= 4 && !extra) {
        const d = await req('world.discover', { radius, hops, max, kinds }, { timeout: 30000 });
        if (d && d.ok && d.value) {
          const K = await E.know();
          const wrapDisc = (Cls, list) => (list || []).map(it => {
            const label = files.modelName(it.model) || `model ${it.model}`;
            if (as === 'records') return { handle: it.handle, id: it.id, kind: it.kind, name: label, model: it.model, pos: it.pos, distanceM: it.distanceM, speedKmh: it.speedKmh, health: it.health, heading: it.headingDeg, dead: it.dead, owner: it.owner };
            const e = new Cls(it.handle);
            e.label = label;
            if (it.model) s.models.set(it.handle, modelText(it.model));
            e.seen = { pos: it.pos, distanceM: it.distanceM, speedKmh: it.speedKmh, health: it.health, heading: it.headingDeg, ...(it.dead ? { dead: true } : {}), ...(it.occupied !== undefined ? { occupied: it.occupied, ...(it.driver ? { driver: it.driver } : {}) } : {}), ...(it.vehicle ? { inVehicle: it.vehicle } : {}), ...(it.isPlayer ? { isPlayer: true } : {}) };
            return e;
          });
          const m = d.value.me || {};
          if (m.handle) s.player = E.playerHandle = m.handle; s.playerFresh = true;
          return {
            me: { ped: m.handle, pos: m.pos, heading: m.headingDeg, health: m.health, vehicle: m.vehicle ? new Vehicle(m.vehicle) : null, ...(K && m.pos ? { areas: K.whereIs(m.pos) } : {}) },
            vehicles: wrapDisc(Vehicle, d.value.vehicles),
            peds: wrapDisc(Ped, d.value.peds),
            objects: wrapDisc(Entity, d.value.objects),
            coverage: d.value.coverage,
          };
        }
      }
      const common = tpl([...COMMON, ...(extra || [])]), peds = tpl(FOR_PEDS), vehicles = tpl(FOR_VEHICLES);
      const head = buildCalls(E.natives, [{ name: 'PLAYER_PED_ID', args: [] }, { name: 'GET_ENTITY_COORDS', args: ['$1', false] }, { name: 'GET_VEHICLE_PED_IS_USING', args: ['$1', false] }, { name: 'GET_ENTITY_HEADING', args: ['$1'] }, { name: 'GET_ENTITY_HEALTH', args: ['$1'] }]);
      const b = await req('batch', { steps: [...head.steps, { op: 'each', nearby: { kind: kinds, hops, max }, calls: common.steps, ped_calls: peds.steps, vehicle_calls: vehicles.steps }] }, { timeout: 30000 });
      const [ped, here, mine, heading, health] = readCalls(head.plan, b.results).map(r => r.result);
      const found = b.results[head.steps.length];
      if (!found || !found.ok) throw new GtaError((found && found.error) || 'the game did not answer the scan');
      if (found.result.list_read === false) throw new GtaError('The game\'s nearby lists could not be read right now (the world may still be loading): try again in a moment.');
      const nExtra = (extra || []).length;
      const make = (Cls, items, ownPlan) => {
        const out = [];
        for (const it of items || []) {
          const handle = it.e.join(':');
          if (handle === ped || handle === mine) continue;
          const vals = readTemplate([...common.plan, ...ownPlan.plan], it.r);
          const [pos, model, speed, hp, hd, dead] = vals;
          if (!pos) continue;
          const distanceM = round(Math.hypot(pos[0] - here[0], pos[1] - here[1], pos[2] - here[2]), 1);
          if (distanceM > radius) continue;
          const e = new Cls(handle);
          e.label = files.modelName(modelText(model)) || `model ${modelText(model)}`;
          e.seen = { pos, distanceM, speedKmh: round((speed || 0) * 3.6, 1), health: hp, heading: deg(hd || 0), ...(dead ? { dead: true } : {}) };
          if (nExtra) e.seen.extra = vals.slice(COMMON.length, COMMON.length + nExtra);
          const own = vals.slice(COMMON.length + nExtra);
          if (Cls === Ped) { if (own[0]) e.seen.inVehicle = own[0]; if (own[1]) e.seen.isPlayer = true; }
          else { e.seen.occupied = !!own[0]; if (own[0]) e.seen.driver = own[0]; }
          out.push(e);
        }
        return out.sort((a, b2) => a.seen.distanceM - b2.seen.distanceM);
      };
      const K = await E.know();
      return {
        me: { ped, pos: here, heading: deg(heading), health, vehicle: mine ? new Vehicle(mine) : null, ...(K ? { areas: K.whereIs(here) } : {}) },
        vehicles: kinds === 'peds' ? [] : make(Vehicle, found.result.vehicles, vehicles),
        peds: kinds === 'vehicles' ? [] : make(Ped, found.result.peds, peds),
      };
    };
    const world = {
      scan,
      vehicles: async (radius = 100, o = {}) => (await scan({ radius, kinds: 'vehicles', ...o })).vehicles,
      // { female: true } / { male: true } / { human: true | false }: read each ped's sex, and whether it is a
      // person or an animal, in the same frame as the scan (one request, not one per ped) and keep those; seen.male
      // and seen.human say it for every ped returned.
      peds: async (radius = 60, o = {}) => {
        const { female, male, human, ...rest } = o;
        if (female === undefined && male === undefined && human === undefined) return (await scan({ radius, kinds: 'peds', ...rest })).peds;
        const own = [];
        if (female !== undefined || male !== undefined) own.push(['male', 'IS_PED_MALE']);
        if (human !== undefined) own.push(['human', 'IS_PED_HUMAN']);
        const base = rest.extra || [];
        const extra = [...base, ...own.map(([, native]) => [native, '$e'])];
        const list = (await scan({ radius, kinds: 'peds', ...rest, extra })).peds;
        // A value that could not be read is null: it is kept out of both sides of its filter.
        const flag = x => (x === true || x === 1 || x === '1') ? true : (x === false || x === 0 || x === '0') ? false : null;
        for (const p of list) {
          own.forEach(([key], k) => { p.seen[key] = flag(p.seen.extra && p.seen.extra[base.length + k]); });
          if (!rest.extra) delete p.seen.extra;
        }
        const wantMale = male !== undefined ? !!male : female !== undefined ? !female : undefined;
        return list.filter(p => (wantMale === undefined || p.seen.male === wantMale) && (human === undefined || p.seen.human === !!human));
      },
      ground: async pos => await req('world.ground', { pos: await point(pos) }),
      scenarios: async (opts = {}) => await scenarioPoints('world.scenarios', opts),
      // Everything the engine holds, from its own pools; what a scan reaches where this addon build has no pool walker.
      pools: async (opts = {}) => {
        opts = worded(opts, 'kinds');
        const r = await req('world.pools', opts).catch(e => ({ state: 'unsupported', reason: e.message }));
        const v = (r && r.value) || {};
        const wrapAll = (Cls, list) => (Array.isArray(list) ? list : []).map(it => {
          const e = new Cls(typeof it === 'string' ? it : it.handle);
          if (it && typeof it === 'object') { e.label = files.modelName(it.model) || (it.model ? `model ${it.model}` : undefined); e.seen = { ...(it.pos ? { pos: it.pos } : {}), ...(it.distanceM !== undefined ? { distanceM: it.distanceM } : {}), ...(it.health !== undefined ? { health: it.health } : {}), ...(it.dead ? { dead: true } : {}) }; }
          return e;
        }).filter(e => e.handle);
        if (r && r.state !== 'unsupported' && r.ok !== false && [v.peds, v.vehicles, v.objects].some(Array.isArray)) {
          const out = { supported: true, source: 'engine pools', peds: wrapAll(Ped, v.peds), vehicles: wrapAll(Vehicle, v.vehicles), objects: wrapAll(Entity, v.objects) };
          return {
            ...out,
            counts: v.counts || { peds: out.peds.length, vehicles: out.vehicles.length, objects: out.objects.length },
            ...(v.stats ? { stats: v.stats } : {}),
            ...(v.rawCounts ? { rawCounts: v.rawCounts } : {}),
          };
        }
        const w = await scan({ radius: opts.radius ?? 500, hops: 2, max: 512, kinds: opts.kinds && opts.kinds !== 'all' ? opts.kinds : 'all' });
        return { supported: false, source: 'world.scan', reason: (r && r.reason) || 'this addon build has no entity pool walker', peds: w.peds, vehicles: w.vehicles, objects: w.objects || [],
          counts: { peds: w.peds.length, vehicles: w.vehicles.length, objects: (w.objects || []).length }, ...(w.coverage ? { coverage: w.coverage } : {}) };
      },
      blips: {
        add: async opts => {
          const body = { ...opts };
          if (opts.entity instanceof Entity) body.entity = await handleOf(opts.entity);
          else if (opts.pos !== undefined) body.pos = await point(opts.pos);
          return await req('blip.add', body);
        },
        update: async (blipId, opts = {}) => await req('blip.update', { blipId, ...opts }),
        remove: async blipId => await req('blip.remove', { blipId }),
      },
      suspicion: async ped => await req('ped.suspicion', ped ? { ped: await handleOf(ped) } : {}),
      setStealth: async level => await req('stealth.set', { level: Number(level) || 0 }),
      // The game gives no handle for an explosion and nothing to read it back by: the answer says where it was asked
      // for and that it was only sent.
      explode: async (at, { type, size = 1, audible = true } = {}) => { const pos = await point(at), whole = type === undefined && at instanceof Entity && at.kind === 'vehicle'; type ??= 2; if (![type, size].every(Number.isFinite)) throw new GtaError('world.explode: type and size are numbers.');
        // A blast beside or under a car often leaves it whole: a vehicle is blown up itself, the way the game's scripts do it.
        if (whole) {
          const dead = await tookHold(['EXPLODE_VEHICLE', at, !!audible, false, null], condOf(['IS_ENTITY_DEAD', at], '==', 1), 1500);
          return { at: pos.map(n => round(n, 1)), destroyed: dead, state: dead ? 'verified' : 'dispatched' };
        }
        // The explosion lives for some frames, in which the game says that one of this type is at the place.
        const seen = await tookHold(['ADD_EXPLOSION', pos, type, size, !!audible, false, 1], condOf(['IS_EXPLOSION_IN_SPHERE', type, pos, 3], '==', 1));
        return { at: pos.map(n => round(n, 1)), state: seen ? 'verified' : 'dispatched' }; },
    };

    // ---- metaped, cam, anim, scripts, trace ----
    const metaped = {
      // By handle: whom they act on is always said (me for the player), never guessed.
      inspect: async ped => await req('metaped.inspect', { ped: await handleOf(ped) }),
      components: async ped => await req('metaped.components', { ped: await handleOf(ped) }),
      probe: async (ped, item, opts = {}) => await req('metaped.probe', { ped: await handleOf(ped), item, ...opts }),
      // The first call only asks for a piece that is not in memory: it is asked again until the person holds it.
      equip: async (ped, item, { waitMs = 6000, ...opts } = {}) => {
        const handle = await handleOf(ped), end = Date.now() + waitMs;
        await E.unheard(log, 'metaped.equip', item, ['clothing']);
        // pack: the way to wear it (tucked in, open). A piece that is on keeps the way it has, so it comes off first.
        if (opts.pack) await metaped.remove(handle, item);
        for (;;) {
          const r = await req('metaped.equip', { ped: handle, item, ...opts });
          if (r.ok === false || r.value?.equipped || Date.now() >= end) return r.ok === false || r.value?.equipped ? r : { ...r, state: 'partial', reason: r.reason || `not on after ${waitMs / 1000} s: its files did not load, or something else covers its place` };
          await sleep(100);
        }
      },
      remove: async (ped, item) => {
        // Taking off what was never on would read back as "gone": what they wear is looked at first.
        const worn = await req('metaped.components', { ped: await handleOf(ped) }).catch(() => null), list = worn?.value?.components;
        const hash = typeof item === 'number' ? item >>> 0 : /^0x[0-9a-f]+$/i.test(String(item)) ? Number(item) >>> 0 : joaatExact(String(item).toLowerCase()) >>> 0;
        if (Array.isArray(list) && list.length && !list.some(c => Number(c.item) >>> 0 === hash)) return { ok: false, state: 'failed', value: { item, removed: false }, reason: 'they do not wear that piece; metaped.components(ped) lists what they do' };
        const handle = await handleOf(ped), r = await req('metaped.remove', { ped: handle, item });
        // The game takes it off a frame or more later. Answered before that, an equip that followed found the old piece
        // still there, said "verified", and the piece then went (3 of 12 people).
        for (const end = Date.now() + 1500; r.state === 'partial' && Date.now() < end; await sleep(50)) {
          const now = (await req('metaped.components', { ped: handle })).value?.components;
          if (Array.isArray(now) && !now.some(c => Number(c.item) >>> 0 === hash)) return { ...r, ok: true, state: 'verified', value: { ...r.value, removed: true } };
        }
        return r;
      },
      strip: async (pedOrList, opts = {}) => {
        noLostOptions(opts, ['categories'], 'metaped.strip', GtaError); if (opts.stayUndressed !== undefined) opts = { ...opts, stayUndressed: onOff(opts.stayUndressed, 'metaped.strip: stayUndressed', GtaError) };
        if (pedOrList instanceof Group) return await pedOrList.strip(opts);
        if (Array.isArray(pedOrList)) {
          const entities = [];
          for (const p of pedOrList) entities.push(p instanceof Entity ? await handleOf(p) : String(p));
          return await req('metaped.strip', { entities, ...opts }, { timeout: 30000 });
        }
        return await req('metaped.strip', { ped: await handleOf(pedOrList), ...opts }, { timeout: 30000 });
      },
      // Some pieces, once off, do not go back on one by one (the shoes of some looks). The whole outfit, as the game kept
      // it before the clothes came off, brings those back as well.
      restore: async ped => {
        const handle = await handleOf(ped), r = await req('metaped.restore', { ped: handle });
        if (r.state === 'verified' || !r.value?.outfit) return r;
        const put = await req('outfit', { do: 'apply', entity: handle, outfit: r.value.outfit }, { timeout: 16000 }).catch(e => ({ ok: false, reason: e.message }));
        const { missing, outfit, ...value } = r.value, low = s => String(s).toLowerCase();
        let left = missing;
        for (let i = 0; i < 10 && left.length; i++) { if (i) await sleep(200); const on = (await req('metaped.components', { ped: handle })).value?.components?.map(c => low(c.item)) || []; left = missing.filter(m => !on.includes(low(m))); }
        if (left.length) return { ...r, value: { ...value, missing: left }, reason: `${left.length} piece(s) did not go back on${put.ok === false && put.reason ? ': ' + put.reason : ''}` };
        // Asked once more, the addon sees that all of it is on. Without that it went on taking them for undressed, and the next restore
        // brought back what had been taken off by hand since (the hat of 5 of 12 people).
        await req('metaped.restore', { ped: handle }).catch(() => null);
        const { reason, ...rest } = r;
        return { ...rest, ok: true, state: 'verified', value: { ...value, restoredItems: value.snapshotItems, how: 'the whole outfit' } };
      },
      // Three locks (hair, cosmetics, body) were taken, kept and answered with "verified", and nothing ever read them.
      policy: async (ped, opts) => { const idle = Object.keys(opts || {}).filter(k => /^lock(Hair|Cosmetics|Body)$/.test(k)); if (idle.length) throw new GtaError(`metaped.policy: ${idle.join(', ')} never did anything in the game. stayUndressed is the only policy.`); if (opts?.stayUndressed !== undefined) opts = { ...opts, stayUndressed: onOff(opts.stayUndressed, 'metaped.policy: stayUndressed', GtaError) }; return opts ? await req('policy.set', { ped: await handleOf(ped), ...opts }) : await req('policy.get', { ped: await handleOf(ped) }); },
    };

    const cam = {
      acquire: async (opts = {}) => await req('camera.acquire', opts),
      lookAt: async (target, opts = {}) => {
        const t = target instanceof Entity ? await handleOf(target) : await point(target);
        return await req('camera.lookAt', { target: t, ...opts });
      },
      // The face: where the head bone is, so tall, small, sitting and four-legged ones are all in the middle.
      closeup: async (ped, part = 'face', opts = {}) => {
        const entity = await handleOf(ped);
        if (part !== 'face') return await req('camera.lookAt', { target: entity, distance: 2.6, height: 0.1, lookZOffset: 0.1, fov: 42, ...opts });
        onlyNumbers(opts, ['distance', 'height', 'angleDeg', 'fov', 'roll', 'lookZOffset'], 'cam.closeup', GtaError);
        const at = { distance: 0.75, height: 0.03, fov: 35, ...opts }, head = { entity, bone: 'head', offset: [0, 0, 0.08] };
        return await req('camera.lookAt', { target: head, ...at }).catch(async e => { if (!/could not be resolved/.test(e.message)) throw e; return await req('camera.lookAt', { target: entity, lookZOffset: 0.6, ...at }); });
      },
      status: async () => await req('camera.status', {}),
      release: async () => await req('camera.release', {}),
    };

    const resolveScenarioHash = async nameOrHash => {
      if (typeof nameOrHash === 'number' || /^0x[0-9a-f]+$/i.test(String(nameOrHash))) return nameOrHash;
      const K = await E.know();
      if (K) {
        const hits = K.search(String(nameOrHash), { kinds: ['animation'], limit: 5 });
        const hit = hits.find(h => h.hash || (h.summary && /0x[0-9a-f]{8}/i.test(h.summary)));
        if (hit) {
          if (hit.hash) return hit.hash;
          const m = /0x[0-9a-f]{8}/i.exec(hit.summary);
          if (m) return m[0];
        }
      }
      return String(nameOrHash);
    };

    const managedStage = async (stage, scene, actors) => {
      const result = await req('animscene.' + stage, { scene, actors });
      if (result.state !== 'unsupported') return result;
      return { ...result, alternatives: [
        'Use anim.sequence({ actors, cues, duration, timeline }) to direct an original scene with automatic cleanup.',
        'Use anim.scene.state(ped) to inspect existing playback and game.routes("CREATE_ANIM_SCENE") to find script examples.',
      ] };
    };
    const anim = {
      resolve: async (query, opts = {}) => {
        const K = await E.know();
        const hits = K ? K.search(String(query), { kinds: ['animation'], limit: 12 }) : [];
        const sc = await req('animscene.describe', { scene: String(query) }).catch(() => null);
        // A scenario is a record with a hash a ped can be given. A dictionary name is an asset: it holds clips, and
        // nothing plays "a dictionary".
        const isDict = x => x.mechanism === 'dictionary' || (!x.hash && /@/.test(String(x.name)));
        const clips = await anim.clips(String(query), { limit: 4, clipsPerDict: 6 }).catch(() => null);
        return {
          query,
          candidates: [
            ...hits.filter(x => !isDict(x)).map(x => ({ mechanism: 'scenario', playable: true, available: true, name: x.name, hash: x.hash || (/0x[0-9a-f]{8}/i.exec(x.summary || '') || [])[0], summary: x.summary, use: 'await ped.scenario(hash, { atPosition: true })' })),
            ...hits.filter(isDict).slice(0, 4).map(x => ({ mechanism: 'dictionary', playable: false, available: false, name: x.name, summary: 'a clip dictionary (an asset): anim.clips(name) lists its clips; not something a ped is told to "play" by name' })),
          ],
          ...(clips && clips.available ? { dictionaries: clips.dicts, use: 'anim.perform(ped, query) or anim.play(ped, dict, clip) for an exact pair' } : {}),
          animscene: sc && sc.value ? { mechanism: 'animscene', ...sc.value, available: false, alternative: 'anim.sequence({ actors, cues, duration }) directs an original scene' } : null,
          actor: opts.actor ? await handleOf(opts.actor) : undefined,
        };
      },
      scenario: async (ped, nameOrHash, opts = {}) => {
        const hash = await resolveScenarioHash(nameOrHash);
        return await req('ped.scenario', { ped: await handleOf(ped), scenario: hash, ...opts });
      },
      // The game's clip dictionaries and the clips inside them, from the catalogue read out of its files (no game
      // call): a dictionary by its exact name, else a search by words (knowledge/clips_index.mjs).
      clips: async (queryOrDict, opts) => {
        const C = await clipsIndex();
        return C ? C.askClips(queryOrDict, opts) : { available: false, dicts: [], reason: 'mcp/knowledge/clips_index.mjs is missing' };
      },
      dictionary: async (dict, action = 'status') => await req('anim.dictionary', { dict, action }),
      // Clip playback and authored sequences are installed by modules/animation.mjs.
      state: async ped => await req('anim.state', { ped: await handleOf(ped) }),
      scenarios: async (opts = {}) => await scenarioPoints('scenario.find', opts),
      // A spot with its place goes the way of ped.usePoint: by its handle alone people hardly ever arrive.
      usePoint: async (ped, pt, opts = {}) => Array.isArray(pt?.pos) && ped?.usePoint ? await ped.usePoint(pt, opts) : await req('scenario.use', { ped: await handleOf(ped), point: pt?.point ?? pt, ...opts }),
      sceneState: async (ped = me, sceneId = 0) => await req('animscene.state', { ped: await handleOf(ped), ...(sceneId ? { sceneId } : {}) }),
      scene: {
        describe: async name => await req('animscene.describe', { scene: name }),
        create: async name => await req('animscene.create', { scene: name }),
        bind: async (name, actors) => await managedStage('bind', name, actors),
        start: async name => await managedStage('start', name),
        state: async (ped = me, sceneId = 0) => await req('animscene.state', { ped: await handleOf(ped), ...(sceneId ? { sceneId } : {}) }),
        stop: async name => await managedStage('stop', name),
      },
    };

    const scripts = {
      threads: async () => await req('script.threads', {}),
      describe: async script => await req('script.describe', { script: aName(script, 'scripts.describe', 'the name or hash of a script', GtaError, { number: true }) }),
      start: async script => await req('script.start', { script: aName(script, 'scripts.start', 'the name or hash of a script', GtaError, { number: true }) }),
      status: async threadId => await req('script.status', { threadId }),
      stop: async (threadId, { force = false } = {}) => await req('script.stop', { threadId, force }),
      types: async (limit = 64) => await req('script.types', { limit }),
      // The types are those of the script the game happens to run in that frame: another one may have it, so ask again.
      type: async hash => { let r; for (let i = 0; i < 8; i++) { r = await req('script.type', { hash }); if (r.ok !== false || !/current script program/.test(r.reason || '')) break; } return r; },
      // The game's own scripts, decompiled (knowledge/scripts_index.mjs): no game call.
      index: async () => { const S = await scriptsIndex(); return S ? S.scriptsStatus() : { indexed: false, reason: 'mcp/knowledge/scripts_index.mjs is missing' }; },
      search: async (query, opts = {}) => { aName(query, 'scripts.search', 'the words to look for', GtaError); const S = await scriptsIndex(); return S ? await S.searchScripts(query, opts) : { indexed: false, reason: 'mcp/knowledge/scripts_index.mjs is missing', results: [] }; },
      source: async (nameOrHash, opts = {}) => { aName(nameOrHash, 'scripts.source', 'the name or hash of a script', GtaError, { number: true }); const S = await scriptsIndex(); return S ? await S.getScriptSource(nameOrHash, opts) : { indexed: false, found: false, reason: 'mcp/knowledge/scripts_index.mjs is missing', text: '' }; },
      // Which scripts call a native. The native's id goes along, so one the decompiler shows by hash is found by name.
      callers: async (nativeName, opts = {}) => {
        aName(nativeName, 'scripts.callers', 'the name of a native', GtaError);
        const S = await scriptsIndex();
        if (!S) return { indexed: false, reason: 'mcp/knowledge/scripts_index.mjs is missing', callers: [] };
        const n = E.natives.list.length || E.natives.load() ? E.natives.find(String(nativeName)) : null;
        return await S.findNativeCallers(nativeName, { ...opts, ...(n && opts.id === undefined ? { id: n.id } : {}) });
      },
    };

    // ---- hooks: what the game itself calls, recorded by the addon's in-process hook engine ----
    const NO_HOOKS = 'trace.start({ include: ["TASK", "ANIMSCENE"] }) is the older recorder (capped per native, no arguments of blocked calls), and scripts.callers(native) shows the game\'s own calls in its source.';
    const expandHookTargets = (targets, strict = false) => {
      if (!E.natives.list.length) E.natives.load();
      const out = [];
      const seen = new Set();
      for (const t of targets) {
        const n = E.natives.find(t);
        if (n) {
          if (!seen.has(n.id)) { seen.add(n.id); out.push({ name: n.name, id: n.id }); }
          continue;
        }
        if (/^0x[0-9a-f]+$/i.test(t)) {
          out.push({ id: t });
          continue;
        }
        const ns = t.toUpperCase();
        const inNs = E.natives.list.filter(x => x.ns === ns);
        if (inNs.length) {
          for (const x of inNs) {
            if (!seen.has(x.id)) { seen.add(x.id); out.push({ name: x.name, id: x.id }); }
          }
        } else {
          // A watch of nothing would run and catch nothing. (Without the list of natives the addon has the word.)
          if (strict && E.natives.list.length) throw new GtaError(`hooks.watch: there is no native named "${t}", and no namespace either.${nearestOf(t, [...new Set(E.natives.list.flatMap(n => [n.name, n.ns ?? n.namespace]))])}`);
          out.push({ namespace: ns });
        }
      }
      return out;
    };
    const RING_CAP = 8192;
    const HOOK_READ = ['hook.events', 'hook.read', 'hooks.read'];
    const nameEvents = list => {
      if (!E.natives.list.length) E.natives.load();
      for (const c of list) {
        const nid = c && (c.nativeId || c.id);
        if (c && !c.native && nid) { const n = E.natives.byId(nid); if (n) c.native = n.name; }
      }
      return list;
    };
    // What a word names when no watch has it as its name: a native, a namespace, or nothing.
    const hookNatives = word => { const l = expandHookTargets([String(word)]); return l.some(x => x.id) ? l : null; };
    // Read the hook ring from since (default its oldest event) in pages of up to 1000 (the addon's cap per read)
    // until it is drained (nextSeq reaches the head seen at the first read) or max events are in hand. dropped
    // counts events the ring overwrote before they were read: behind a given since, or overtaken while paging.
    // With no since the read starts at the ring's oldest event (fromSeq) and older history is not counted.
    const pageRing = async (body, { since, max = RING_CAP } = {}) => {
      const explicit = since !== undefined && since !== null;
      let at = Number(since) || 0;
      const events = [];
      let dropped = 0, headSeq, fromSeq, pages = 0, last = null;
      while (events.length < max && pages < 64) {
        const v = settled('hooks.read', await engineOp('hooks.read', HOOK_READ, { ...body, since: at, limit: Math.max(1, Math.min(1000, max - events.length)) }, undefined, NO_HOOKS));
        pages++;
        last = v;
        const list = v && (Array.isArray(v.events) ? v.events : Array.isArray(v.calls) ? v.calls : null);
        if (!list) break;
        if (headSeq === undefined && Number.isFinite(Number(v.headSeq))) headSeq = Number(v.headSeq);
        const oldest = Number(v.droppedBefore) || 0;
        if (oldest > at && (explicit || pages > 1)) dropped += oldest - at;
        if (fromSeq === undefined) fromSeq = Math.max(at, oldest);
        events.push(...list);
        const next = Number(v.nextSeq);
        if (!Number.isFinite(next) || next <= at) break;
        at = next;
        if (headSeq !== undefined && at >= headSeq) break;
      }
      return { events, dropped, nextSeq: at, headSeq, fromSeq, pages, last };
    };
    const hooks = {
      status: async () => settled('hooks.status', await engineOp('hooks.status', ['hook.status', 'hooks.status'], {}, undefined, NO_HOOKS)),
      watch: async (what, { for: forMs, inspectObjects = false, all = false, name } = {}) => {
        const targets = what === '*' || all ? [] : (Array.isArray(what) ? what : [what]).filter(x => x !== undefined && x !== null && x !== '').map(x => String(aName(x, 'hooks.watch', 'a native or a namespace', GtaError)));
        if (!all && what !== '*' && !targets.length) throw new GtaError('hooks.watch(what): a native name ("CREATE_ANIM_SCENE"), a namespace ("ANIMSCENE"), "*", or a list of them.');
        const natives = expandHookTargets(targets, true);
        // Everything: the game makes tens of thousands of native calls a second and the ring holds 8192, so a
        // watch of all of them is full in well under a second. Keep it short unless asked, and say so.
        const everything = all || what === '*';
        if (forMs === undefined || forMs === null) forMs = everything ? 600 : 15000;
        const note = everything ? { note: 'a watch of every native fills the 8192-event ring in a fraction of a second (the game makes ~47,000 native calls/s): hooks.top() counts what it caught by native and script; watch a native or a namespace ("ANIMSCENE") to follow one thing for longer' } : {};
        return { ...note, ...settled('hooks.watch', await engineOp('hooks.watch', ['hook.watch', 'hooks.watch'], {
          natives,
          all: all || what === '*',
          inspectObjects: !!inspectObjects,
          for_ms: Math.max(100, Math.min(600000, Number(forMs) || 15000)),
          ...(name ? { name: String(name) } : {}),
        }, undefined, NO_HOOKS)) };
      },
      // What a watch caught, counted: the natives called most, and by which scripts. The addon returns at most 1000
      // events a read, oldest first, so this pages (since = nextSeq) until the ring is drained or 8192 are read.
      top: async (nameOrOpts, { limit = 40 } = {}) => {
        nameOrOptions(nameOrOpts, 'hooks.top', 'the name of a watch or a native', ['name', 'native', 'scriptHash', 'since', 'max', 'limit'], GtaError);
        const o = nameOrOpts && typeof nameOrOpts === 'object' ? nameOrOpts : {};
        let note;
        if (typeof nameOrOpts === 'string' && nameOrOpts) {
          if (!E.natives.list.length) E.natives.load();
          const n = E.natives.find(nameOrOpts);
          if (n) o.native = n.id; else o.name = nameOrOpts;
        }
        const body = { ...(o.name ? { name: String(o.name) } : {}), ...(o.native ? { native: (E.natives.find(String(o.native))?.id ?? o.native) } : {}), ...(o.scriptHash ? { scriptHash: o.scriptHash } : {}) };
        const pg = await pageRing(body, { since: o.since, max: o.max ?? RING_CAP });
        const calls = pg.events;
        nameEvents(calls);
        const byNative = new Map();
        for (const c of calls) {
          const k = c.native || c.nativeId || c.id || '?';
          const row = byNative.get(k) || { native: k, count: 0, scripts: new Map() };
          row.count++;
          const sc = c.script || c.scriptHash || c.thread;
          if (sc !== undefined) row.scripts.set(sc, (row.scripts.get(sc) || 0) + 1);
          byNative.set(k, row);
        }
        const rows = [...byNative.values()].sort((a, b) => b.count - a.count).slice(0, limit)
          .map(r => ({ native: r.native, count: r.count, scripts: [...r.scripts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([script, n]) => ({ script, n })) }));
        const left = Number.isFinite(pg.headSeq) && pg.nextSeq < pg.headSeq ? pg.headSeq - pg.nextSeq : 0;
        if (left) note = (note ? note + '; ' : '') + `stopped after ${calls.length} events with ${left} more in the ring (max: ${o.max ?? RING_CAP})`;
        if (pg.dropped) note = (note ? note + '; ' : '') + `${pg.dropped} events were overwritten before they could be read (the ring holds ${RING_CAP})`;
        if (pg.fromSeq > 0) note = (note ? note + '; ' : '') + `the ring starts at seq ${pg.fromSeq}: the ${pg.fromSeq} events before it (this watch's or older ones) were overwritten and are not counted`;
        return { ...(note ? { note } : {}), events: calls.length, distinct: byNative.size, ...(pg.dropped ? { dropped: pg.dropped } : {}), ...(pg.fromSeq ? { fromSeq: pg.fromSeq } : {}), ...(left ? { partial: true, unread: left } : {}), pages: pg.pages, top: rows };
      },
      read: async (nameOrOpts, opts = {}) => {
        nameOrOptions(nameOrOpts, 'hooks.read', 'the name of a watch', ['name', 'native', 'scriptHash', 'since', 'limit'], GtaError);
        const o = (nameOrOpts && typeof nameOrOpts === 'object') ? nameOrOpts : { ...opts, ...(nameOrOpts ? { name: String(nameOrOpts) } : {}) };
        if (o.native && !E.natives.list.length) E.natives.load();
        if (o.native && E.natives.list.length && !/^0x/i.test(String(o.native)) && !E.natives.find(String(o.native))) throw new GtaError(`hooks.read: no native named "${o.native}".${nearestOf(o.native, E.natives.list.map(n => n.name))}`);
        if (o.scriptHash !== undefined && !/^(?:0x[0-9a-f]{1,8}|\d+)$/i.test(String(o.scriptHash))) throw new GtaError(`hooks.read: scriptHash is the number of a script, "0x...". Got ${JSON.stringify(o.scriptHash)}.`);
        const body = { ...(o.name ? { name: String(o.name) } : {}), ...(o.since !== undefined ? { since: o.since } : {}), ...(o.native ? { native: (E.natives.find(String(o.native))?.id ?? o.native) } : {}), ...(o.scriptHash ? { scriptHash: o.scriptHash } : {}), limit: o.limit ?? 200 };
        const v = settled('hooks.read', await engineOp('hooks.read', ['hook.events', 'hook.read', 'hooks.read'], body, undefined, NO_HOOKS));
        const list = (v && (Array.isArray(v.events) ? v.events : Array.isArray(v.calls) ? v.calls : null));
        if (list) {
          nameEvents(list);
          if (!v.calls) v.calls = v.events;
        }
        return v;
      },
      events: async (opts = {}) => await hooks.read(opts),
      override: async (nativeNameOrId, { mode = 'return', value = 0, valueType = 'int' } = {}) => {
        if (!E.natives.list.length) E.natives.load();
        const n = E.natives.find(String(nativeNameOrId));
        return settled('hooks.override', await engineOp('hooks.override', ['hook.override'], {
          native: n ? n.id : nativeNameOrId, mode, value, valueType,
        }, undefined, NO_HOOKS));
      },
      list: async () => settled('hooks.list', await engineOp('hooks.list', ['hook.list', 'hooks.list'], {}, undefined, NO_HOOKS)),
      // Both act on what this client began; force: true reaches another client's too. Without a name: every one of its own.
      clear: async (...args) => { const [name, force] = whose(args, 'hooks.clear', 'the name of a watch (hooks.list() has them)', GtaError); return settled('hooks.clear', await engineOp('hooks.clear', ['hook.clear'], { ...(name === undefined ? {} : { name: String(name) }), ...force }, undefined, NO_HOOKS)); },
      stop: async (...args) => { const [name, force] = whose(args, 'hooks.stop', 'the name of a watch (hooks.list() has them)', GtaError); return settled('hooks.stop', await engineOp('hooks.stop', ['hook.unwatch', 'hook.stop', 'hooks.stop'], { ...(name === undefined ? { all: true } : { name: String(name), ...(hookNatives(name) ? { natives: hookNatives(name) } : {}) }), ...force }, undefined, NO_HOOKS)); },
      // The game's own engine type method calls (AnimScene.SetEntity and the like). For ms the addon's detour on the
      // method invoker counts every call by (calling script, method) in a census, which never drops, and keeps the
      // last calls with their arguments in a ring, which can lap. Afterwards the detour is taken out and the invoker's
      // first bytes are read back. Given an object (an AnimScene, "scene:3", { address }), only that type's methods
      // are kept. script / method narrow what the ring keeps, so a rare call's arguments survive a busy window.
      methods: async (typeOrObj, { ms = 1000, limit = 40, script, method, source = false } = {}) => {
        let typeInfo = null;
        if (typeOrObj !== undefined && typeOrObj !== null) {
          const o = typeOrObj;
          const body = typeof o === 'string' ? (/^0x[0-9a-f]+$/i.test(o) ? { address: o } : { objectId: o })
            : o.address ? { address: String(o.address) } : o.id ? { objectId: String(o.id) } : o.objectId ? { objectId: String(o.objectId) } : null;
          if (!body) throw new GtaError('hooks.methods(obj): an AnimScene, an objectId ("scene:3"), "0x..." or { address: "0x..." }');
          typeInfo = settled('object.methods', await engineOp('object.methods', ['object.methods'], body, undefined, NO_HOOKS));
        }
        const num = x => {
          if (x === undefined || x === null || x === '') return null;
          const n = typeof x === 'number' ? x : parseInt(String(x), String(x).startsWith('0x') || String(x).startsWith('0X') ? 16 : 10);
          return Number.isFinite(n) ? n >>> 0 : null;
        };
        const hx = n => '0x' + (n >>> 0).toString(16).toUpperCase().padStart(8, '0');
        const S = await scriptsIndex();
        // A script by name (hashed as the game does, or found in the decompiled files) or by hash.
        const scriptHash = x => {
          if (x === undefined || x === null) return 0;
          if (typeof x === 'number' || /^0x[0-9a-f]{1,8}$/i.test(String(x))) return num(x) || 0;
          const known = S && S.scriptOfHash && S.scriptOfHash(hx(joaatExact(String(x).toLowerCase())));
          if (!known) throw new GtaError(`hooks.methods: no script named "${x}" among the decompiled scripts (scripts.search finds names; a hash "0x..." always works)`);
          return num(known.hash);
        };
        const wantScript = scriptHash(script);
        const wantName = method === undefined || method === null ? 0 : (/^0x[0-9a-f]{1,8}$/i.test(String(method)) ? num(method) : joaatExact(String(method)) >>> 0);
        const byRva = new Map(), byHash = new Map(), byToken = new Map();
        if (typeInfo && Array.isArray(typeInfo.methods)) for (const m of typeInfo.methods) {
          const rva = num(m.handlerRva), h = num(m.hash), t = num(m.token);
          if (rva !== null) byRva.set(rva, m);
          if (h !== null) byHash.set(h, m);
          if (t !== null) byToken.set(t, m);
        }
        const typeToken = typeInfo ? num(typeInfo.typeToken) : null;
        const windowMs = Math.max(50, Math.min(10000, Number(ms) || 1000));
        // The invoker's first bytes, read from the game: its own prologue, or the detour's jump (FF 25).
        const ORIGINAL = '4156565755534883EC408BAC2490000000';
        const invoker = async () => {
          try {
            const r = await engineOp('mem.read', ['mem.read', 'memory.read'], { address: 'base+0x3DE2250', size: 17 }, undefined, NO_HOOKS);
            const bytes = String((r.value || r).data || (r.value || r).hex || '').toUpperCase();
            return !bytes ? null : bytes === ORIGINAL ? 'original' : bytes.startsWith('FF25') ? 'detour' : 'other';
          } catch { return null; }
        };
        const before = await invoker();
        let head0;
        try {
          head0 = settled('hooks.watch', await engineOp('hooks.watch', ['hook.watch', 'hooks.watch'], { methods: true, for_ms: windowMs + 5000,
            ...(wantScript ? { ringScript: hx(wantScript) } : {}), ...(wantName ? { ringName: hx(wantName) } : {}) }, undefined, NO_HOOKS));
        } catch (e) {
          // An addon without a method watch refuses it: nothing can be recorded, and the result says why.
          return { note: `this addon cannot watch engine method calls (${e && e.message || e}): nothing was recorded`, ms: 0, calls: 0, events: 0, distinct: 0, ...(typeInfo ? { typeToken: typeInfo.typeToken, typeMethods: typeInfo.count } : {}), types: [], scripts: [], methods: [] };
        }
        // A separate method ring has its own sequence; fall back to the shared ring's.
        const seq0 = head0 && [head0.methodSeq, head0.methodRingSeq, head0.methodsSeq, head0.ringSeq].map(Number).find(Number.isFinite);
        let during = null, stopped = null, stopWhy = null;
        const t0 = Date.now();
        try {
          during = await invoker();
          await sleep(Math.max(0, windowMs - (Date.now() - t0)));
        } finally {
          // Always disarm: a cancelled script must not leave every VM method call logging into the ring.
          try {
            const r = await engineOp('hooks.stop', ['hook.unwatch', 'hook.stop', 'hooks.stop'], { methods: true }, undefined, NO_HOOKS);
            stopped = true;
            const w = (r && r.warnings) || [];
            if (w.length) stopWhy = w.join('; ');
          } catch (e) { stopped = false; stopWhy = e && e.message || String(e); }
        }
        const elapsed = Date.now() - t0;
        const after = await invoker();
        // Nothing is counted once the watch is off: the call total must not move between two reads.
        const census = async () => {
          try { return settled('hooks.read', await engineOp('hooks.read', HOOK_READ, { methods: true, census: true }, undefined, NO_HOOKS)); } catch { return null; }
        };
        const c1 = await census();
        let pg = await pageRing({ methods: true }, { since: seq0 ?? 0, max: RING_CAP });
        // A ring whose head is behind the sequence the watch reported is a different ring: read it from its start.
        if (!pg.events.length && Number.isFinite(pg.headSeq) && seq0 && pg.headSeq < seq0) pg = await pageRing({ methods: true }, { max: RING_CAP });
        const c2 = await census();
        const exact = !!(c1 && Array.isArray(c1.rows));
        const quiet = exact && c2 ? Number(c2.calls) === Number(c1.calls) : null;
        const events = pg.events;
        const scriptLabel = new Map();
        const labelOf = h => {
          if (h === null) return '?';
          if (!scriptLabel.has(h)) { const k = S && S.scriptOfHash && S.scriptOfHash(hx(h)); scriptLabel.set(h, k && k.named ? k.script : hx(h)); }
          return scriptLabel.get(h);
        };
        const rows = new Map();
        let skipped = 0, total = 0;
        const rowFor = (e, count) => {
          const args = Array.isArray(e.args) ? e.args : [];
          const sh = num(e.scriptHash);
          const nameHash = num(e.nameHash ?? e.methodHash), token = num(e.token);
          let key, row;
          if (nameHash !== null || token !== null) {
            const m = (token !== null && byToken.get(token)) || (nameHash !== null && byHash.get(nameHash)) || null;
            const evType = num(e.ownerType ?? e.typeToken ?? e.type);
            if (typeInfo && !m && !(evType !== null && evType === typeToken)) { skipped += count; return null; }
            const hash = nameHash ?? (m ? num(m.hash) : null);
            const type = m ? (typeInfo.typeToken ?? m.owner) : (evType !== null ? hx(evType) : undefined);
            key = `${hash ?? ''}|${token ?? ''}`;
            row = rows.get(key) || {
              ...(type !== undefined ? { type } : {}),
              method: (hash !== null && methodName(hash)) || (hash !== null ? hx(hash) : (token !== null ? hx(token) : '?')),
              named: !!(hash !== null && methodName(hash)),
              ...(hash !== null ? { hash: hx(hash) } : {}),
              ...(token !== null ? { token: hx(token) } : {}),
              ...(e.tokenForm !== undefined ? { tokenForm: e.tokenForm } : {}),
              ...(m ? { slot: m.slot } : {}),
              argc: e.argc, retc: e.retc, count: 0, scripts: new Map(),
            };
          } else {
            // The VM call window's events: the handler's RVA, named only through an object's method table.
            const rva = num(e.rva);
            const m = rva !== null ? byRva.get(rva) : null;
            if (typeInfo && !m) { skipped += count; return null; }
            key = `rva|${rva}`;
            const h = m ? num(m.hash) : null;
            row = rows.get(key) || {
              ...(m ? { type: typeInfo.typeToken } : {}),
              rva: e.rva,
              ...(m ? { method: (h !== null && methodName(h)) || m.hash, named: !!(h !== null && methodName(h)), hash: m.hash, slot: m.slot } : {}),
              argc: e.argc, retc: e.retc, count: 0, scripts: new Map(),
            };
          }
          if (count) { row.count += count; row.scripts.set(sh, (row.scripts.get(sh) || 0) + count); total += count; }
          else if (!row.sample && args.length) row.sample = args.slice(0, 4);
          rows.set(key, row);
          return row;
        };
        // Counts come from the census when the addon has one (exact), else from the ring (what it still held).
        if (exact) for (const r of c1.rows) rowFor(r, Number(r.count) || 0);
        for (const e of events) if (e && typeof e === 'object') { const row = rowFor(e, exact ? 0 : 1); if (row && !row.sample && Array.isArray(e.args)) row.sample = e.args.slice(0, 4); }
        const all = [...rows.values()].filter(r => r.count > 0);
        const perScript = new Map();
        for (const r of all) for (const [sh, n] of r.scripts) {
          const x = perScript.get(sh) || { script: labelOf(sh), ...(sh !== null ? { hash: hx(sh) } : {}), count: 0, methods: 0, names: [] };
          x.count += n; x.methods++;
          if (r.named) x.names.push(r.method);
          perScript.set(sh, x);
        }
        const scripts = [...perScript.values()].sort((a, b) => b.count - a.count);
        // source: true compares what each script was seen calling with what its decompiled text calls.
        if (source && S && S.scriptMethodCalls) for (const sc of scripts.slice(0, 6)) {
          const r = await S.scriptMethodCalls(sc.hash || sc.script, sc.names);
          if (!r.found) { sc.source = { decompiled: false, reason: r.reason }; continue; }
          const found = sc.names.filter(n => r.methods[n]);
          sc.source = { decompiled: true, file: r.file, namedMethodsSeen: sc.names.length, inSource: found.length,
            notInSource: sc.names.filter(n => !r.methods[n]), where: Object.fromEntries(found.slice(0, 12).map(n => [n, `${r.methods[n].in}:${r.methods[n].line}`])) };
        }
        for (const sc of scripts) delete sc.names;
        const top = all.sort((a, b) => b.count - a.count).slice(0, limit)
          .map(r => { const { named, ...rest } = r; return { ...rest, scripts: [...r.scripts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([sh, n]) => ({ script: labelOf(sh), n })) }; });
        const byType = new Map();
        for (const r of all) {
          const t = r.type ?? '?';
          const x = byType.get(t) || { type: t, count: 0, methods: 0 };
          x.count += r.count; x.methods++;
          byType.set(t, x);
        }
        const types = [...byType.values()].sort((a, b) => b.count - a.count);
        const notes = [];
        const calls = exact ? Number(c1.calls) || 0 : events.length;
        if (!calls) notes.push('no engine method call was recorded in this window: either no script called an engine method, or this addon build does not log them (on build 1794606036 the game calls engine methods through its method invoker, 0x03DE2250, which only an addon with the method-invoker hook records)');
        else if (!all.length && typeInfo) notes.push(`${calls} method calls were recorded, none of this type's (${typeInfo.typeToken})`);
        if (exact && Number(c1.uncounted)) notes.push(`${c1.uncounted} calls found no free row in the census (more than its 4096 script and method pairs): totals are short by that many`);
        if (!exact && pg.dropped) notes.push(`${pg.dropped} method calls were overwritten in the ring before they could be read, and this addon has no census: counts are of what the ring still held`);
        if (exact && pg.dropped) notes.push(`counts are exact (census); the ring kept the arguments of the last ${events.length} calls only${wantScript || wantName ? '' : ': pass script or method to keep one caller\'s or one method\'s calls'}`);
        const removed = after === null ? null : after === 'original';
        if (stopped === false || removed === false) notes.push(`the detour is still in place${stopWhy ? ` (${stopWhy})` : ''}: it passes calls straight through, and the next watch re-attaches to it`);
        return {
          ...(notes.length ? { note: notes.join('; ') } : {}), ms: elapsed, calls, counts: exact ? 'census' : 'ring', events: events.length, distinct: all.length,
          ...(pg.dropped ? { dropped: pg.dropped } : {}), ...(skipped ? { otherTypes: skipped } : {}),
          ...(typeInfo ? { typeToken: typeInfo.typeToken, typeMethods: typeInfo.count } : {}),
          watch: { before, during, after, removed, ...(quiet !== null ? { quietAfterStop: quiet } : {}), ...(stopWhy ? { reason: stopWhy } : {}) },
          types, scripts, methods: top,
        };
      },
    };

    // ---- mem: the game's memory, through the addon's guarded reader ----
    const NO_MEM = 'natives (native.*) and entity.inspect() cover what the engine exposes without raw memory.';
    const address = a => {
      if (typeof a === 'bigint') return hex(a);
      if (typeof a === 'number' && Number.isInteger(a) && a >= 0) return hex(a);
      if (typeof a === 'string' && /^(0x[0-9a-f]+|(?:base|image)\s*\+\s*0x[0-9a-f]+)$/i.test(a.trim())) return a.trim().replace(/\s+/g, '').replace(/^image/i, 'base');
      throw new GtaError(`An address is a number, "0x..." or "base+0x..." (an offset in the game's image), got ${JSON.stringify(ser(a))}.`);
    };
    const MEM_TYPES = ['u8', 'i8', 'u16', 'i16', 'u32', 'i32', 'u64', 'i64', 'f32', 'f64', 'vec3', 'bytes', 'ptr', 'cstr'];
    const mem = {
      base: async () => settled('mem.base', await engineOp('mem.base', ['mem.base', 'mem.module'], {}, undefined, NO_MEM)),
      module: async name => {
        const { gameBase, imageSize, ...v } = settled('mem.module', await engineOp('mem.module', ['mem.module', 'mem.base', 'memory.module'], name ? { name: String(name) } : {}, undefined, NO_MEM));
        return { base: gameBase, size: Number(imageSize), ...v };
      },
      read: async (addr, typeOrBytes = 16, { count = 1 } = {}) => {
        const typedRead = typeof typeOrBytes === 'string';
        if (typedRead && !MEM_TYPES.includes(typeOrBytes)) throw new GtaError(`mem.read(address, type): type is one of ${MEM_TYPES.join(', ')}, or a number of bytes.`);
        if (!typedRead && !(Number.isInteger(typeOrBytes) && typeOrBytes > 0 && typeOrBytes <= 65536)) throw new GtaError('mem.read(address, bytes): 1 to 65536 bytes.');
        const n = Math.max(1, Math.min(4096, Math.trunc(count) || 1));
        const got = settled('mem.read', await engineOp('mem.read', ['mem.read', 'memory.read'], { address: address(addr), ...(typedRead ? { type: typeOrBytes, ...(n > 1 ? { count: n } : {}) } : { size: typeOrBytes }) }, undefined, NO_MEM));
        // A 32-bit number comes as { dec, hex }: the number is what a script calculates with. A 64-bit one stays text.
        const plain = v => v?.dec ?? v;
        return { state: got.state, address: got.addr, ...(typedRead ? { type: typeOrBytes, ...(n > 1 ? { values: got.data.map(plain) } : { value: plain(got.data), ...(got.data?.hex ? { hex: got.data.hex } : {}) }) } : { hex: got.data }) };
      },
      deref: async (addr, offsets = [], { finalType = 'u64', size = 32 } = {}) => {
        return settled('mem.deref', await engineOp('mem.deref', ['mem.deref'], { address: address(addr), offsets, finalType, size }, undefined, NO_MEM));
      },
      scan: async (pattern, { limit = 8, from, size } = {}) => {
        if (typeof pattern !== 'string' || !/^\s*(?:[0-9a-f]{2}|\?{1,2})(?:\s+(?:[0-9a-f]{2}|\?{1,2}))*\s*$/i.test(pattern)) throw new GtaError('mem.scan(pattern): bytes in hex separated by spaces, ?? for any byte, e.g. "48 8B ?? 05".');
        return settled('mem.scan', await engineOp('mem.scan', ['mem.scan', 'memory.scan'], { pattern: pattern.trim().replace(/\s+/g, ' ').replace(/\?+/g, '??'), limit, ...(from !== undefined ? { from: address(from) } : {}), ...(size !== undefined ? { size } : {}) }, { timeout: 60000 }, NO_MEM));
      },
      // Writing the game's memory can crash it or spoil a save: only with { confirm: true }.
      write: async (addr, value, { type, confirm = false, allowCode = false } = {}) => {
        if (confirm !== true) throw new GtaError('mem.write changes the game\'s memory and can crash it or corrupt a save: it runs only with { confirm: true }, after the user has been told what will be written and where.');
        const bytes = typeof value === 'string' && /^(?:[0-9a-f]{2}\s*)+$/i.test(value) && !type;
        if (!bytes && !MEM_TYPES.includes(type) ) throw new GtaError(`mem.write(address, value, { type, confirm: true }): type is one of ${MEM_TYPES.filter(t => t !== 'cstr').join(', ')}; or pass the bytes as a hex string with no type.`);
        return settled('mem.write', await engineOp('mem.write', ['mem.write', 'memory.write'], { address: address(addr), confirm: true, ...(allowCode ? { allowCode: true } : {}), ...(bytes ? { hex: value.replace(/\s+/g, '') } : { type, value: typeof value === 'bigint' ? hex(value) : value }) }, undefined, NO_MEM));
      },
    };

    // ---- looks: the authored variants of a ped model, worn by handle (list, query and find are in modules/look_parts.mjs) ----
    const looks = {
      wear: async (ped, index = 0, donorModel) => await req('looks.apply', { ped: await handleOf(ped), index, ...(donorModel ? { donorModel } : {}) }),
      copy: async (from, to, index = 0) => await req('looks.copy', { from: await handleOf(from), to: await handleOf(to), index }),
    };

    const trace = {
      start: async (opts = {}) => {
          const groups = [...new Set(E.natives.list.map(n => n.ns))].filter(Boolean), strange = [].concat(opts.include ?? []).find(w => groups.length && !E.natives.list.some(n => n.ns === String(w).toUpperCase() || n.name.includes(String(w).toUpperCase())));
          if (strange !== undefined) throw new GtaError(`trace.start: no native and no group of them has "${strange}" in its name.${nearestOf(strange, groups)} Groups: ${groups.join(', ')}.`);
          return await req('trace.start', opts);
        },
      status: async () => await req('trace.status', {}),
      // Another client's trace is refused, with whose it is.
      stop: async ({ force = false } = {}) => { const r = await req('trace.stop', onOff(force, 'trace.stop: force', GtaError) ? { force: true } : {}); if (r.state === 'refused') throw new GtaError(`trace.stop: ${r.reason}`); return r; },
    };

    // ---- wardrobe: the engine's clothing and body operations for a ped (default: the player), by piece ----
    const wardrobe = {
      wearing: async (ped = me) => {
        const r = await metaped.inspect(ped);
        const items = (r && r.value && (r.value.items || r.value.components)) || [];
        return items.map(x => ({ name: x.name || x.id || String(x.hash ?? x), slot: x.slot || x.category || '' }));
      },
      // Put pieces on, in order; each is reported as on, or with the reason it was not.
      wear: async (...items) => {
        const recs = [];
        for (const it of items.flat()) recs.push(await E.resolveClothing(it));
        const on = [], notListed = [];
        for (const rec of recs) {
          const itemHash = rec.id || rec.hash;
          if (!itemHash) { notListed.push({ name: rec.name, why: 'no item id on its record' }); continue; }
          const r = await metaped.equip(me, itemHash).catch(e => ({ ok: false, reason: e.message }));
          if (r && r.ok !== false && r.state !== 'failed') on.push(rec.name);
          else notListed.push({ name: rec.name, why: (r && r.reason) || 'metaped.equip did not apply' });
        }
        return { on, notListed };
      },
      takeOff: async (...items) => {
        const flat = items.flat();
        const ids = await Promise.all(flat.map(async it => {
          const rec = await E.resolveClothing(it).catch(() => null);
          return (rec && (rec.id || rec.hash)) || (typeof it === 'string' ? it : it.id || it.name);
        }));
        await Promise.all(ids.map(id => metaped.remove(me, id)));
        return await wardrobe.wearing();
      },
      undress: async (ped = me) => await metaped.strip(ped),
      for: ped => { if (ped === undefined || ped === null) throw nobody('wardrobe.for', 'ped', ped); return {
        inspect: () => metaped.inspect(ped),
        probe: (item, opts) => metaped.probe(ped, item, opts),
        equip: (item, opts) => metaped.equip(ped, item, opts),
        remove: item => metaped.remove(ped, item),
        strip: opts => metaped.strip(ped, opts),
        undress: opts => metaped.strip(ped, opts),
        restore: () => metaped.restore(ped),
        policy: opts => metaped.policy(ped, opts),
      }; },
      dress: async (ped = me) => await metaped.restore(ped),
      restore: async () => await metaped.restore(me),
      body: async (values, ped = me) => await ped.setBody(values),
    };

    // ---- game ----
    // A job's steps from a list of native calls ([NAME, ...args]) and things to draw ({ text } / { rect }).
    // The conditions a job's calls wait for in every frame: all of them have to hold.
    const allHold = (only, what) => {
      if (only === undefined || only === null) return {};
      const list = isCond(only) ? [only] : Object.values(only);
      if (!list.length || list.length > 8 || !list.every(isCond)) throw new GtaError(`${what}(..., { while }): a condition from cond.*, or up to 8 of them that must all hold.`);
      return { while: list };
    };
    const jobSteps = list => {
      const natives = [], order = [];
      if (list != null && !Array.isArray(list)) throw new GtaError(`The game runs a list of steps by itself, each a native call [NAME, ...args], { text }, { rect } or { notify }, and it got ${mistakes.shown(list)}. JavaScript stays in the script: for (let i = 0; i < 5; i++) { ...; await sleep(1000); }`);
      for (const item of list || []) {
        if (Array.isArray(item)) { refuse(item[0], false); order.push({ native: natives.length }); natives.push({ name: item[0], args: item.slice(1) }); }
        else if (item && typeof item.text === 'string') order.push({ draw: { op: 'text', x: 0.5, y: 0.06, size: 0.02, ...item, ...(item.vals ? { vals: item.vals } : {}) } });
        else if (item && item.rect) order.push({ draw: { op: 'rect', ...item.rect } });
        else if (item && typeof item.notify === 'string') order.push({ draw: { op: 'notify', text: item.notify } });
        else throw new GtaError(`A job step is a native call [NAME, ...args], { text: "...", x, y, size }, { rect: { x, y, w, h, rgba } } or { notify: "..." }${typeof item === 'function' ? ', not a function: the game runs the steps by itself, also when this script has ended. For JavaScript, wait in the script: if (await until(condition, { timeout, soft: true })) { ... }' : ''}.`);
      }
      const built = buildCalls(E.natives, natives);
      // The prelude (the lookups "player" / "vehicle" / "here" need) comes first; draws go after the calls.
      const steps = [...built.steps, ...order.filter(o => o.draw).map(o => o.draw)];
      return { steps, plan: built.plan };
    };
    // A job in the game: for so long (the addon holds two hours at most, and the answer says what it holds), or, with stay, by the
    // program that lives as long as the game (mcp/resident/).
    const startJob = async (call, spec, { stay, named, replace }) => {
      if (stay === undefined || stay === false) {
        if (replace !== undefined) throw new GtaError(`${call}: replace goes with stay: true. Without it a job of the same name is replaced.`);
        const r = await req('job.start', { ...spec, for_ms: spec.for_ms ?? 60000 }), asked = spec.for_ms ?? 60000, cut = r.left_ms !== undefined && r.left_ms < asked - 1000;
        return { ...r, forMs: cut ? Math.round(r.left_ms / 1000) * 1000 : asked, ...(cut ? { limited: `asked for ${asked} ms, and the game holds a job for two hours at most. stay: true holds it as long as the game runs.` } : {}) };
      }
      if (stay !== true) throw new GtaError(`${call}: stay is true or false.`);
      if (!named) throw new GtaError(`${call}(..., { stay: true }) needs a name: routines.list() shows it by that, and routines.stop(name) ends it.`);
      // The player is another ped in the next game: their two cells are found again there. Anything else by handle ends with this game.
      const text = JSON.stringify(spec), mine = cellsOf(s.player ?? ''), others = [...text.matchAll(/"(0x[0-9a-f]+)","(0x[0-9a-f]+)"/gi)].some(m => m[1].length > 10 && !(mine && lower(m[1]) === lower(mine[0]) && lower(m[2]) === lower(mine[1])));
      const { for_ms, ...rest } = spec;
      const r = await E.stays.keep({ kind: 'rule', name: spec.name, spec: rest, player: mine, forMs: for_ms ?? null, replace, ...(others ? { again: false, why: 'it names a car, person or thing of this game, so it cannot begin again in the next' } : {}) });
      return { ...r, forMs: for_ms ?? 'as long as this game runs' };
    };
    // How often a rule fired, by which of its conditions, and how long ago.
    const firing = (j, known) => ({ fires: j.fires, ...(j.fires ? { by: known?.when?.[j.when_fired] ?? j.when_fired, was: round(j.when_value, 3), firedAgoMs: j.fired_ago_ms } : {}) });
    const rule = (j, known) => ({ name: j.name, state: j.state, times: j.times || 'every time', ...firing(j, known), ...(j.left_ms !== undefined ? { leftMs: j.left_ms } : {}), ...(j.error ? { error: j.error } : {}) });
    const game = {
      status: async () => {
        if (s.offline) await req('hello');
        const built = buildCalls(E.natives, [{ name: 'GET_CLOCK_HOURS', args: [] }, { name: 'GET_CLOCK_MINUTES', args: [] }]);
        s.nativeCalls += 2;
        const b = await req('batch', { steps: [{ op: 'hello' }, ...built.steps] });
        const h = b.results[0]?.result || {};
        if (h.player) s.player = E.playerHandle = h.player; s.playerFresh = true;
        const [hours, minutes] = decodeBatch([{ name: 'GET_CLOCK_HOURS' }, { name: 'GET_CLOCK_MINUTES' }], built.plan, b.results.slice(1));
        return { build: h.game_build, protocol: h.protocol || 3, instance: h.instance, simulator: !!h.simulator, ...(h.client !== undefined && { client: h.client }),
          ...(typeof h.built === 'string' && { addonBuilt: h.built }),
          clock: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`,
          fps: h.frame_ms ? Math.round(1000 / h.frame_ms) : undefined, gameSideJobs: h.jobs, waitingRequests: h.waiting };
      },
      clock: async (...set) => { if (set.length) { const [h, m = 0] = typeof set[0] === 'string' ? set[0].split(':').map(Number) : set; if (!(h >= 0 && h < 24 && m >= 0 && m < 60)) throw new GtaError('game.clock(hours, minutes): 0-23 and 0-59, or "13:30"; game.clock() reads the time.'); await globals.game.setClock(h, m); } const [hours, minutes] = await calls([{ name: 'GET_CLOCK_HOURS', args: [] }, { name: 'GET_CLOCK_MINUTES', args: [] }]); return { hours, minutes }; },
      setClock: async (hours, minutes = 0) => {
        if (!(hours >= 0 && hours < 24 && minutes >= 0 && minutes < 60)) throw new GtaError('game.setClock(hours, minutes): 0-23 and 0-59.');
        const h = Math.trunc(hours), m = Math.trunc(minutes), took = await tookHold(['SET_CLOCK_TIME', h, m, 0, false], condOf(['GET_CLOCK_HOURS'], '==', h));
        return { hours: h, minutes: m, state: took ? 'verified' : 'failed' };
      },
      notify: async text => { await req('notify', { text: String(text) }); return { shown: String(text), state: 'dispatched' }; },
      log: async ({ lines = 30, filter } = {}) => files.logTail(s.h, { lines, filter }).lines,
      // A small program that runs inside the game, every frame (0) or every N ms, with no round trip: calls is a list
      // of native calls and things to draw. It ends after `for` ms, when a condition of `until` holds, or when
      // stopped; onStop runs once then. Results of its last run (and the last `keep` runs) are read with game.job().
      // while: a condition, or several that must all hold, for the calls to run at all.
      every: async (ms, list, { for: forMs, until: stopWhen, while: onlyWhile, name, onStop, keep = 0, stay, replace } = {}) => {
        const { steps, plan } = jobSteps(list);
        const conds = stopWhen ? (isCond(stopWhen) ? { it: stopWhen } : stopWhen) : null;
        if (conds && !Object.values(conds).every(isCond)) throw new GtaError('game.every(..., { until }): a condition from cond.*, or { name: condition, ... }.');
        const jobName = String(name || `job${++E.jobSeq || (E.jobSeq = 1)}`);
        const stop = onStop ? jobSteps(onStop).steps : undefined;
        const r = await startJob('game.every', { name: jobName, steps, every: Math.max(0, Number(ms) || 0), for_ms: forMs, ...(conds ? { conds: Object.values(conds) } : {}), ...allHold(onlyWhile, 'game.every'), ...(stop ? { on_stop: stop } : {}), keep }, { stay, named: name, replace });
        E.jobPlans.set(jobName, { plan, conds: conds ? Object.keys(conds) : null });
        return { name: r.name, state: r.state, everyMs: Math.max(0, Number(ms) || 0), forMs: r.forMs, ...(r.limited ? { limited: r.limited } : {}) };
      },
      // Lines of text on the game's screen for a while (drawn inside the game each frame). {0}, {1}.. in a line stand
      // for live numbers: values: [[NAME, ...args, { mul, dp }]...] are natives read each frame.
      hud: async (lines, { for: forMs = 15000, x = 0.5, y = 0.07, size = 0.022, name = 'hud', values = [] } = {}) => {
        const text = [].concat(lines).map(String);
        const natives = values.map(v => v.filter(a => !(a && typeof a === 'object' && !Array.isArray(a) && ('mul' in a || 'dp' in a))));
        const how = values.map(v => v.find(a => a && typeof a === 'object' && !Array.isArray(a) && ('mul' in a || 'dp' in a)) || {});
        const built = buildCalls(E.natives, natives.map(c => ({ name: c[0], args: c.slice(1) })));
        const offset = built.steps.length - natives.length;  // lookups put in front
        const vals = built.plan.map((p, i) => ({ step: p.step, as: p.ret === 'float' ? 'float' : p.ret === 'bool' ? 'bool' : 'int', mul: how[i].mul ?? 1, dp: how[i].dp ?? 0 }));
        void offset;
        const steps = [...built.steps, { op: 'rect', x: x - 0.17, y: y - 0.008, w: 0.34, h: size * 1.45 * text.length + 0.012, rgba: 0x000000A8 },
          ...text.map((t, i) => ({ op: 'text', text: t, x, y: y + i * size * 1.45, size, align: 1, ...(vals.length ? { vals } : {}) }))];
        const r = await startJob('game.hud', { name, steps, every: 0, for_ms: forMs }, {});
        return { name: r.name, forMs: r.forMs, ...(r.limited ? { limited: r.limited } : {}) };
      },
      jobs: async () => (await req('job.list', {})).jobs,
      // The entities a named client's requests addressed by handle (what it acted on, its own and other people's).
      addressed: async client => {
        if (typeof client !== 'string' || !client) throw new GtaError('game.addressed(client): client is the name a client gave the game (game.status().client is this connection\'s).');
        const r = await req('client.addressed', { client });
        // What addressed each one: a native by name, or an operation. Asking about a thing (a native named GET_...,
        // IS_..., an operation that inspects, lists or waits) is not directing it; a native of another name, or an operation
        // that moves, plays, holds or changes, is.
        const by = {}, directed = [];
        for (const h of r.handles || []) {
          by[h] = ((r.by || {})[h] || []).map(l => {
            if (/^0x/i.test(l)) { const n = E.natives.byId(l); return n ? { what: n.name, reads: ADDRESS_READS.test(n.name) } : { what: l, reads: null }; }
            return { what: l, reads: !ADDRESS_ACT_OPS.test(l) };
          });
          if (by[h].some(k => k.reads === false)) directed.push(h);
        }
        return { client, handles: r.handles || [], directed, by, dropped: r.dropped || 0 };
      },
      job: async name => {
        const j = (await req('job.list', { name: String(name) })).jobs[0];
        if (!j) throw new GtaError(`No job named "${name}". game.jobs() lists them.`);
        const known = E.jobPlans.get(String(name));
        const read = results => (known && Array.isArray(results) ? readCalls(known.plan, results.map(r => ({ ok: true, result: r }))).map(r => r.result) : results);
        const ranOut = j.state === 'done' && known && known.conds;
        return { name: j.name, state: ranOut ? 'timed_out' : j.state, ticks: j.ticks, ageMs: j.age_ms, ...(j.left_ms !== undefined ? { leftMs: j.left_ms } : {}), ...(j.fired !== undefined ? { fired: known && known.conds ? known.conds[j.fired] : j.fired, value: round(j.value, 3) } : {}),
          ...(j.fires !== undefined ? firing(j, known) : {}), ...(j.error ? { error: j.error } : {}), last: read(j.last), ...(j.history ? { history: j.history.map(read) } : {}) };
      },
      stopJob: async (...args) => { const name = oneOrAll(args, 'game.stopJob', 'the name of a job', GtaError); return (await req('job.stop', name === undefined ? { all: true } : { name: String(name) })).stopped; },
      capabilities: async () => await req('capabilities', {}),
      stats: async () => await req('runtime.stats', {}),
      evidence: async () => await req('evidence.list', {}),
      operations: async () => await req('operation.list', {}),
      // A rule: the calls run in the game itself, in the frame the condition starts to hold.
      when: async (trigger, { then, once = true, times = once ? 1 : 0, heldMs = 0, debounceMs = heldMs, cooldownMs = 0, forMs, for: lasts = forMs, stay, replace, until: stopWhen, while: onlyWhile, onStop, keep = 0, name } = {}) => {
        // The older form, { trigger: "near", subject, pos, radius }.
        const t = trigger && typeof trigger === 'object' && typeof trigger.trigger === 'string' ? trigger : null, who = t && ('subject' in t ? t.subject : me);
        if (t && (who === undefined || who === null)) throw nobody('game.when', 'subject', who);
        if (t) trigger = t.trigger === 'dead' ? cond.dead(who) : t.trigger === 'near' || t.trigger === 'far' ? cond[t.trigger](who, t.pos, t.radius ?? 10) : null;
        const named = isCond(trigger) ? { it: trigger } : trigger;
        if (!named || typeof named !== 'object' || !Object.keys(named).length || !Object.values(named).every(isCond))
          throw new GtaError('game.when(condition, { then: [...] }): the condition comes from cond.* (cond.near(me, car, 5), cond.wanted(1), cond.key("K"), cond.native([NAME, ...args], ">", 0)), or { name: condition, ... } for any of several.');
        if (!Array.isArray(then) || !then.length) jobSteps([then]);
        const { steps, plan } = jobSteps(then), conds = stopWhen ? (isCond(stopWhen) ? { it: stopWhen } : stopWhen) : null;
        const jobName = String(name || `rule${++E.jobSeq || (E.jobSeq = 1)}`);
        const r = await startJob('game.when', { name: jobName, steps, every: 0, for_ms: lasts, when: { conds: Object.values(named), times, held_ms: debounceMs, cooldown_ms: cooldownMs },
          ...(conds ? { conds: Object.values(conds) } : {}), ...allHold(onlyWhile, 'game.when'), ...(onStop ? { on_stop: jobSteps(onStop).steps } : {}), keep }, { stay, named: name, replace });
        E.jobPlans.set(jobName, { plan, conds: conds ? Object.keys(conds) : null, when: Object.keys(named) });
        return { name: r.name, state: r.state, fires: r.fires ?? 0, times: times || 'every time', forMs: r.forMs, ...(r.limited ? { limited: r.limited } : {}) };
      },
      rules: async name => (await req('job.list', name ? { name: String(name) } : {})).jobs.filter(j => j.fires !== undefined).map(j => rule(j, E.jobPlans.get(j.name))),
      stopRule: async (...args) => {
        const name = oneOrAll(args, 'game.stopRule', 'the name of a rule (game.rules() has them)', GtaError);
        const names = name === undefined ? (await globals.game.rules()).filter(j => j.state === 'running').map(j => j.name) : [String(name)];
        let stopped = 0;
        for (const n of names) stopped += (await req('job.stop', { name: n })).stopped;
        return { stopped, state: 'verified' };
      },
    };

    // ---- natives ----
    const nativeRefusals = async ({ add = [], remove = [] } = {}) => {
      const ids = names => names.map(name => {
        const id = E.natives.find(name)?.id || (/^0x[0-9a-f]{1,16}$/i.test(String(name).trim()) ? String(name).trim() : null);
        if (!id) throw new GtaError('Unknown native ' + name);
        return id;
      });
      const r = await req('native.refusals', { add: ids(add), remove: ids(remove) });
      return { ...r, natives: r.ids.map(id => E.natives.byId(id)?.name || id) };
    };
    const syncRefusals = async () => {
      if (!(s.h?.capability_rev >= 5)) return;
      const stopped = Object.keys(E.learned.data.stopped).filter(name => E.natives.find(name)).sort();
      const stamp = `${s.h.instance || ''}:${stopped.join(',')}`;
      if (E._refusalsSynced === stamp) return;
      const cleared = E.learned.cleared.filter(name => E.natives.find(name) && !stopped.includes(name));
      if (stopped.length || cleared.length) {
        const r = await nativeRefusals({ add: stopped, remove: cleared });
        if (!r.persisted) log('Native refusals are active in memory only. Check write access beside Auteur.journal.');
      }
      E._refusalsSynced = stamp;
    };
    const nativeBatch = async (list, { unsafe = false, read } = {}) => {
      await syncRefusals();
      const requests = list.map(c => {
        const call = Array.isArray(c) ? { name: c[0], args: c.slice(1) } : c;
        const override = unsafe === true || call.unsafe === true;
        if (call.name) refuse(call.name, override);
        return { ...call, unsafe: override };
      });
      const { steps, plan, sizes } = buildCalls(E.natives, requests);
      if (read) E.natives.checkLayout(read, sizes);
      s.nativeCalls += list.length;
      const b = await req('batch', { steps, ...(read ? { read } : {}) });
      const results = readCalls(plan, b.results).map((r, i) => {
        if (r.waited) return r;
        const n = plan[i].native;
        const key = E.natives.find(n.name)?.name || n.name;
        if (r.error) {
          if (/faulted/.test(r.error)) E.learned.faulted(key, r.error);
          throw new GtaError(`${key}: ${r.error}. ${E.natives.signature(n)}`);
        }
        if (r.skipped) throw new GtaError(key + ' skipped after an earlier failure');
        // The first time a script's own native call runs on this game build is worth knowing: nothing but its
        // signature vouched for it. (The language's own calls are not reported: they are its business.)
        if (!E.learned.runs(key)) (cur().firstRuns ??= new Set()).add(key);
        E.learned.ran(key);
        if (r.warnings?.length) for (const w of r.warnings) log('WARNING: ' + w);
        const value = plan[i].ret === 'entity' && r.result ? new Entity(r.result) : r.result;
        if (!r.bufs && !r.buffers && !r.warnings?.length) return value;
        return { value, ...(r.bufs ? { bufs: r.bufs.map(hex => ({ ...readBuf(hex), hex })) } : {}),
          ...(r.buffers ? { buffers: r.buffers } : {}), ...(r.warnings?.length ? { warnings: r.warnings } : {}) };
      });
      return read ? { results, buffers: b.buffers } : results;
    };
    // native.call(NAME, [a, b], opts), native.call(NAME, { named }, opts), and the arguments one after the other as in
    // native.NAME(a, b): an entity or a plain value there is an argument, not the list of them. So is a place, [x, y, z],
    // when more than options follows it, or when a place is all the native takes.
    const NATIVE_OPTS = ['ret', 'unsafe', 'read'];
    const isNativeOpts = v => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Entity) && Object.keys(v).every(k => NATIVE_OPTS.includes(k));
    const nativeCall = async (name, ...given) => {
      let [args = [], opts = {}] = given;
      if (given.length && (args === null || typeof args !== 'object' || args instanceof Entity || given.length > 2 || (given[1] !== undefined && !isNativeOpts(given[1])))) {
        const last = given.at(-1);
        opts = given.length > 1 && isNativeOpts(last) && Object.keys(last).length ? given.pop() : {};
        args = given;
      } else if (Array.isArray(args) && args.length === 3 && args.every(v => typeof v === 'number')) {
        const params = E.natives.find(name)?.params;
        if (params?.length === 1 && params[0] === 'vector3') args = [args];
      }
      const { ret, unsafe = false, read } = opts;
      return (await nativeBatch([{ name, args, ret, read }], { unsafe }))[0];
    };
    const nativeInfo = n => ({ name: n.name, id: n.id, signature: E.natives.signature(n), ...E.natives.details(n),
      trust: E.trust(n.name), evidence: E.learned?.evidenceOf(n.name) || null,
      ...(n.desc ? { about: n.desc } : {}), ...(n.note ? { evidenceNote: n.note } : {}) });
    const native = new Proxy({}, {
      get: (_, prop) => {
        if (prop === 'call') return nativeCall;
        if (prop === 'batch') return nativeBatch;
        if (prop === 'refusals') return async opts => { await syncRefusals(); return nativeRefusals(opts); };
        if (prop === 'find') return (query, limit = 15) => {
          if (limit && typeof limit === 'object') limit = limit.limit ?? 15;  // every other find takes { limit }
          const hits = E.natives.look(query, { limit }), unknown = E.natives.index().unknown(query);
          if (unknown.length) log(`NOTE: no native has ${unknown.map(w => `"${w}"`).join(', ')} in its name, its category or what is said of it.${hits.length ? ' These fit the other words.' : ' Try the thing itself in another word, or help("the goal").'}`);
          return hits.map(h => ({ ...nativeInfo(h.item), ...(h.missing.length ? { missing: h.missing } : {}) }));
        };
        if (prop === 'probe') return async (name, opts = {}) => await req('probe.run', { name, ...opts });
        if (prop === 'probes') return async name => await req('probe.plan', name ? { name } : {});
        if (prop === 'info') return name => {
          const n = E.natives.find(name);
          if (!n) throw new GtaError(`No native named "${name}".${nearestOf(name, E.natives.list.map(n => n.name))} native.find("words") searches.`);
          return nativeInfo(n);
        };
        // A native that hands back one of the game's own lists (a pointer in a buffer): its elements.
        if (prop === 'list') return async (name, args, { of = 'entity' } = {}) => {
          await syncRefusals();
          refuse(name, false);
          const { steps } = buildCalls(E.natives, [{ name, args }]);
          steps[steps.length - 1].managed = true;
          steps[steps.length - 1].stride = of === 'entity' ? 16 : of === 'u64' ? 8 : 4;
          const b = await req('batch', { steps });
          const r = b.results[b.results.length - 1];
          if (!r.ok) throw new GtaError(`${name}: ${r.error}`);
          const arr = (r.result.arrays || []).find(Boolean);
          if (!arr) return [];
          const buf = Buffer.from(arr.hex, 'hex');
          const out = [];
          for (let i = 0; i < arr.count; i++) {
            if (of === 'entity') { const a = buf.readBigUInt64LE(i * 16), b2 = buf.readBigUInt64LE(i * 16 + 8); if (a || b2) out.push(new Entity(`${hex(a)}:${hex(b2)}`)); }
            else if (of === 'u64') out.push(hex(buf.readBigUInt64LE(i * 8)));
            else out.push('0x' + buf.readUInt32LE(i * 4).toString(16).toUpperCase().padStart(8, '0'));
          }
          return out;
        };
        if (typeof prop !== 'string' || prop === 'then') return undefined;
        return (...args) => nativeCall(prop, args);
      },
    });

    // ---- knowledge ----
    const needK = async () => { const K = await E.know(); if (!K) throw new GtaError('The knowledge base is not built yet (node mcp/knowledge/build.mjs --all). native.find() still works.'); return K; };
    // A catalog query must never stream an entire fleet. Several variants may
    // share one key, so acquire and release the model just once. Only read
    // dimensions and seats after the game confirms the model is resident.
    const measure = async (kind, recs, fields) => {
      const O = E.observed;
      // A model's key is on its record, or follows from its name.
      const keyOf = r => r.key || (r.model ? hex(modelKey(r.model)) : null);
      const todo = recs.filter(r => keyOf(r) && fields.some(f => !O.has(kind, r.id, f)));
      if (!todo.length) return 0;
      const keys = new Set(todo.map(keyOf));
      if (keys.size > 1) throw new GtaError('Measure one model at a time. Use where: { id: record.id } or omit measure for cached results.');
      const key = keyOf(todo[0]);
      try {
        const { wait: ready } = await callsWithUntil(
          [{ name: 'REQUEST_MODEL', args: [key, false] }],
          [cond.native(['HAS_MODEL_LOADED', key], '==', true)],
          { timeout: 6000 },
        );
        if (ready.timed_out) return 1;
        const [dim, seats] = await calls([{ name: 'GET_MODEL_DIMENSIONS', args: [key, { buf: 32 }, { buf: 32 }] },
          { name: 'GET_VEHICLE_MODEL_NUMBER_OF_SEATS', args: [key] }]);
        for (const r of todo) {
          if (dim?.bufs) ['widthM','lengthM','heightM'].forEach((field, a) => {
            const size = round(dim.bufs[1].floats[a] - dim.bufs[0].floats[a], 2);
            if (size > 0) O.set(kind, r.id, field, size, 'model dimensions, loaded');
          });
          if (typeof seats === 'number' && seats > 0) O.set(kind, r.id, 'seatSlots', seats, 'seat count, loaded');
        }
        O.save();
      } finally {
        // Cleanup is independent of the cancelled wait. Do not reconnect to a new process.
        if (E.bridge.hello === s.h) {
          const { steps } = buildCalls(E.natives, [{name:'SET_MODEL_AS_NO_LONGER_NEEDED',args:[key]}]);
          s.calls++;
          await E.bridge.request('batch',{steps},{noConnect:true});
        }
      }
      return 1;
    };
    // One query over anything known: filter, order, pick fields, count, in one call.
    const query = async (kind, opts = {}) => {
      const K = await needK();
      const { where, sort, select, limit, group, explain, measure: measureModel = false, look, ...filter } = opts;
      const k = String(kind) === 'clothes' ? 'clothing' : K.kindNames().includes(String(kind)) ? String(kind) : String(kind).replace(/s$/, '');
      if (!K.kindNames().includes(k)) throw new GtaError(`Unknown kind "${kind}". Kinds: ${K.kindNames().join(', ')}. facts.schema() shows the fields of each.`);
      if (filter.near !== undefined) filter.near = (await point(filter.near)).slice(0, 2);
      const F = K.FIELDS[k] || {};
      const holds = K.holds;  // the same evaluator help uses for the answers it shows
      let rows = K.all(k, filter);
      if (rows[0]?.nearest) log(`NOTE: ${rows[0].nearest} The people given wear the nearest, and each says in "missing" what it is not.`);
      if (look !== undefined) { if (k !== 'ped') throw new GtaError(`look: { has, lacks } narrows characters, not ${k} records.`); try { rows = withLook(rows, look, log); } catch (e) { throw new GtaError(e.message); } }
      if (typeof where === 'function') rows = rows.filter(where);
      else if (where && typeof where === 'object') {
        const unknown = Object.keys(where).filter(f => f !== 'tag' && rows.length && !rows.some(r => f in r) && !F[f]);
        if (unknown.length) throw new GtaError(`${k} records have no field ${unknown.map(f => `"${f}"`).join(', ')}. Fields: ${Object.keys(K.schema(k).fields).join(', ')}.`);
        rows = rows.filter(r => holds(r, Object.fromEntries(Object.entries(where).filter(([f]) => !(F[f] && F[f].live)))));
      }
      const sortKey = typeof sort === 'string' ? sort.replace(/^-/, '') : null;
      const liveWanted = [...new Set([sortKey, ...(select || []), ...Object.keys(where && typeof where === 'object' ? where : {})].filter(f => f && F[f] && F[f].live))];
      let asked = 0;
      const warnings = E.evidence().warnings;
      if (liveWanted.length && E.observed) {
        if (measureModel) asked = await measure(k, rows, liveWanted);
        for (const r of rows) Object.assign(r, E.observed.fields(k, r.id) || {});
        const missing = rows.filter(r=>liveWanted.some(f=>r[f]==null)).length;
        if (missing) {
          const message = liveWanted.join(', ') + ': incomplete for ' + missing + ' of ' + rows.length + ' records. Unknown values cannot establish a match or rank. Use measure: true with a single model ID to request it.';
          log(message);
          warnings.push(message);
        }
      }
      if (where && typeof where === 'object' && liveWanted.length) rows = rows.filter(r => holds(r, where));
      if (sortKey && rows.length && !rows.some(r => sortKey in r) && !F[sortKey]) throw new GtaError(k + ' has no field ' + sortKey + '.' + nearestOf(sortKey, Object.keys(F)) + ' Check facts.schema("' + k + '").');
      const result = K.select(k, { source: rows, sort, group, limit });
      const { matched, ranked } = result;
      if (ranked < matched) log(sortKey + ': known for ' + ranked + ' of ' + matched + ' ' + k + 's; only those are ranked.');
      if (group) return explain ? { groups: result.groups, matched, ranked, askedTheGame: asked, warnings } : result.groups;
      rows = result.rows;
      const picked2 = Array.isArray(select) ? rows.map(r => Object.fromEntries(['id', 'name', ...select, ...(r.distanceM !== undefined ? ['distanceM'] : []), 'pos'].filter((f, i, a) => a.indexOf(f) === i && r[f] !== undefined).map(f => [f, r[f]]))) : rows;
      if (!explain) return picked2;
      const fieldsUsed = [...new Set([sortKey, ...(select || []), ...Object.keys(where && typeof where === 'object' ? where : {})].filter(Boolean))];
      return { warnings, rows: picked2, matched, ranked, askedTheGame: asked,
        fields: Object.fromEntries(fieldsUsed.map(f => [f, { ...(F[f] && F[f].unit ? { unit: F[f].unit } : {}), from: F[f] ? F[f].from : 'the record', known: K.schema(k).fields[f] ? K.schema(k).fields[f].known : undefined, of: K.schema(k).records }])),
        gameData: K.status().gameData ? K.status().gameData.build : undefined };
    };
    // facts.places("airport") is facts.places({ query: "airport" }).
    const asked = (f, o) => (typeof f === 'string' ? { ...o, query: f } : f);
    const facts = {
      // kind is what the find tool calls it, kinds what a list is called: both are taken.
      find: async (q, { kinds, kind, limit = 10, game: which = 'VI', relax = true } = {}) => {
        const K = await needK(), known = [...K.kindNames(), 'wiki'];
        const only = [kinds, kind].flat().filter(k => k != null && k !== 'all').map(k => [String(k), String(k) === 'clothes' ? 'clothing' : String(k).replace(/s$/, '')].find(x => known.includes(x)) ?? String(k));
        const strange = only.filter(k => !known.includes(k));
        if (strange.length) throw new GtaError(`facts.find: no kind ${strange.map(k => `"${k}"`).join(', ')}. Kinds: ${known.join(', ')}.${strange.includes('script') ? ' scripts.search(words) searches the scripts.' : ''}${strange.includes('clip') ? ' anim.clips(words) searches the clips.' : ''}`);
        const hits = K.search(q, { kinds: only.length ? only : undefined, limit, game: which, relax });
        // Nothing of that kind: where the words do fit is the answer to "but there are some".
        if (only.length && !hits.length) {
          const others = K.search(q, { limit: 40, game: which }).filter(h => h.kind !== 'wiki' && h.kind !== 'api' && !only.includes(h.kind)).slice(0, 4), placed = K.placedNamed(q, 4);
          log(`NOTE: facts.find: no ${only.join(' or ')} fits ${JSON.stringify(q)}.${others.length ? ` Of another kind: ${others.map(h => `${h.kind} ${h.name}`).join(', ')}.` : ''}${placed.length ? ` Pieces of the map that have it in their name: ${placed.join(', ')}. facts.query("placement", { query: ${JSON.stringify(q)} }) says where they stand.` : ''}`);
        }
        return hits;
      },
      get: async (kind, id) => { const K = await needK(); const r = K.get(kind, id); if (r && E.observed) { const f = E.observed.fields(r.kind, r.id); if (f) Object.assign(r, f); } return r; },
      query,
      count: async (kind, { by, ...rest } = {}) => (by ? await query(kind, { ...rest, group: by }) : (await query(kind, rest)).length),
      schema: async kind => { const K = await needK(); if (kind !== undefined && !K.isKind(kind)) throw new GtaError(`facts.schema: there is no kind "${kind}".${nearestOf(kind, K.kindNames())} Kinds: ${K.kindNames().join(', ')}.`); return K.schema(kind); },
      where: async (pos = me) => { const K = await needK(); const p = await point(pos); return { pos: p, areas: K.whereIs(p), nearest: K.nearestPlace(p) }; },
      vehicles: (f, o) => query('vehicle', asked(f, o)),
      weapons: (f, o) => query('weapon', asked(f, o)),
      places: (f, o) => query('place', asked(f, o)),
      peds: (f, o) => query('ped', asked(f, o)),
    };
    const wiki = {
      search: async (q, o) => (await needK()).wikiSearch(q, o),
      page: async (t, o) => (await needK()).wikiPage(t, o),
    };

    // entity(handle): immediately usable Entity reference AND still supports `await entity(handle)` for typed resolution!
    const entity = handle => {
      const h = typeof handle === 'object' && handle ? handle.handle || handle.vehicle || handle.ped || handle.entity : handle;
      return awaitable(new Entity(h), () => typed(h));
    };
    // Wrap calls, never property reads. Keep synchronous methods synchronous.
    const unused = (sess, call, name, rest) => {
      const said = sess.unusedSaid ??= new Set();
      if (said.has(call + ' ' + name)) return;
      said.add(call + ' ' + name);
      sess.logs.push(`NOTE: ${call} has no option "${name}" and did not use it: ${rest}.`);
    };
    const nobody = (key, name, got) => new GtaError(`${key}: ${name} was given and is ${got}, which is nobody. Left out it is the player; to mean the player, leave it out or say me.`);
    E.live = new Map();  // every call a script can make, by its name: tools/check/check-options.mjs goes through them
    let renamedAt = null;  // where the script made a call that goes by another name here: read by the call it becomes, at once
    const behind = new WeakMap();  // a wrapped call -> the function itself, whose text says what it hands out
    const wrap = (fn, key, fallback) => {
      const entry = operations.get(key) || operations.get(fallback);
      if (!entry || typeof fn !== 'function') return fn;
      E.live.set(key, fn);
      const get = (target, k) => {
        if (k !== Symbol.toPrimitive && k !== Symbol.iterator && !(typeof k === 'string' && /^\d+$/.test(k))) return Reflect.get(target, k);
        throw new GtaError(`${key} is a call, and it was read without calling it.`, { fix: src => mistakes.calling(src, key), line: mistakes.scriptLine(get)?.line });
      };
      const invoke = (target, self, args, sess, named) => {
        const finish = value => {
          E.gave?.(key, value);  // a check that compares what calls hand out with what help knows (tools/check/verify.mjs)
          if (key === entry.name) for (const field of entry.contract.verify.required) {
            if (value?.[field] === undefined) throw new GtaError(key + ' returned no ' + field + '. Check help for its result and status for build compatibility.');
          }
          if (key === 'shot' && value?.attached !== false && !sess.images.at(-1)?.data) throw new GtaError('No image returned. Check the game window.');
          if (self === me) sess.invoked.add('me');
          const verified = !entry.contract.verify.truthy || value?.[entry.contract.verify.truthy];
          sess.methods.add(key);
          // The reference groups related methods. Reading a list of slots,
          // for example, cannot verify the operation that writes a slot.
          const primary = key === entry.name || !entry.name.includes('.');
          if (primary && verified && !(key === 'check' && !value)) sess.invoked.add(entry.name);
          return value;
        };
        // world.peds({ radius: 30 }) is world.peds(30): a call that starts with a number finds it among the options too.
        let wrong = null;
        args = numberFirst(target, args, (name, got) => { wrong ??= new GtaError(`${key}: ${name} is a number, and it got ${got}. help("${key}") shows how it is called.`); });
        args = textForOptions(target, args, (i, got, takes) => { wrong ??= new GtaError(`${key}: argument ${i + 1} is options, { ${takes.join(', ')} }, and it got the text ${JSON.stringify(got)}. help("${key}") shows how it is called.`); });
        const lost = lostPerson(target, args);
        if (lost) wrong ??= nobody(key, lost, args.some(a => a === null || a?.[lost] === null) ? 'null' : 'undefined');
        if (wrong) return Promise.reject(wrong);  // these calls are all async: a .catch() on one gets this like any other error
        // What the reference says a call takes is held against what the script gives (accepts.mjs): a wrong value or an option
        // nobody reads is refused before anything is done. Modules calling each other are only told of an option not used.
        if (named) {
          try { args = accept(target, named, args, { note: text => sess.note(text), shown: mistakes.shown, Err: GtaError }); }
          catch (e) { if (target instanceof AsyncFunction) return Promise.reject(e); throw e; }
        }
        else for (const o of strangers(target, args)) unused(sess, key, o.name, `${o.meant ? `here it is "${o.meant}"; it` : 'it'} takes ${o.takes.join(', ') || 'no options'}`);
        const value = named ? judged(target, named, args, a => Reflect.apply(target, self, a), { note: text => sess.note(text), shown: mistakes.shown, Err: GtaError }) : Reflect.apply(target, self, args);
        return value instanceof Promise ? value.then(finish) : finish(value);
      };
      // A call that stands in the script itself: what is wrong with it is put right where that is plain, what it gives is
      // followed until somebody waited for it, and its error knows which call it was. Modules calling each other pay nothing.
      const apply = (target, self, args) => {
        const sess = cur(), at = mistakes.scriptLine(apply) ?? renamedAt;
        renamedAt = null;
        if (!at) return invoke(target, self, args, sess);
        const named = self === me && !key.startsWith('me.') ? key.replace(/^\w+/, 'me') : key;
        const mark = e => { if (e && typeof e === 'object' && !e.key) try { e.key = named; e.at = at; e.given = args; } catch { /* a frozen error stays as it is */ } return e; };
        const go = given => invoke(target, self, mistakes.repairArgs(target, named, given, text => sess.note(text), GtaError), sess, named);
        const done = meter(sess, named), acts = !reads(key), besides = sess.besides, sent = sess.calls;
        if (acts) besides.begin();
        const told = v => { if (acts && sess.calls > sent) besides.after(named, args, self === me || args.includes(me), self); return v; };
        try {
          const value = mistakes.needsWaiting(key, args) ? mistakes.waitedFor(args).then(given => { sess.note(`${named} was given something that was not awaited yet, and waited for it.`); return go(given); }) : go(args);
          if (value instanceof Promise) return mistakes.follow(value.then(v => { done?.(); told(v); mistakes.didNot(sess, named, at, v); return mistakes.withXyz(v); }, e => { done?.(); throw mark(e); }), { key: named, at, sess, GtaError });
          if (value && typeof value.then === 'function' && !(value instanceof Entity)) return mistakes.follow(value, { key: named, at, sess, GtaError, natively: false });
          return value;
        } catch (e) { throw mark(e); }
      };
      const call = new Proxy(fn, { apply, get });
      behind.set(call, fn);
      return call;
    };
    const globals = { sleep, until, cond, log, shot, check, expect, game, me, entity, Group, group, scene, spawn, world, looks, metaped, cam, anim, scripts, hooks, trace, mem, native, facts, wiki, wardrobe };
    // Language modules (mcp/lang/modules/*.mjs, see modules.mjs): new globals, and members added to or replacing
    // those of the namespaces and entity classes above. Installed before the wrapping below, so their calls count
    // as evidence like any other.
    const classes = { Entity, Ped, Vehicle, Player, Group };
    const ctx = { E, s, req, also, op: async (name, params, opts) => settled(name, await req(name, params, opts)), settled, engineOp, calls, call1, cond, until, awaitConds, holds, inOne, condOf, sleep, log, check, expect,
      Entity, Ped, Vehicle, Player, Group, me, entity, typed, handleOf, point, vec, GtaError, GameError, round, deg, files, know: () => E.know(), globals };
    const own = {};  // classes of the modules' own things (Door): their calls count and are checked like an entity's
    for (const m of MODULES) {
      if (!m.install) continue;
      const out = m.install(ctx) || {};
      Object.assign(own, out.classes);
      for (const [name, value] of Object.entries(out.globals || {})) globals[name] = value;
      for (const [name, members] of Object.entries(out.into || {})) {
        const target = classes[name] ? classes[name].prototype : globals[name];
        if (!target || name === 'native') throw new GtaError(`Language module "${m.name}" adds to "${name}", which is not a namespace or an entity class.`);
        for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(members))) Object.defineProperty(target, k, { ...d, enumerable: !classes[name] });
      }
    }
    for (const cls of [Entity, Ped, Vehicle, Player, Group, ...Object.values(own)]) {
      for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(cls.prototype))) {
        if (k === 'constructor' || k === 'toJSON' || typeof d.value !== 'function') continue;
        cls.prototype[k] = wrap(d.value, cls === Player ? 'me.' + k : cls.name + '.' + k, cls.name);
      }
    }
    const nativeWrapped = new Map();
    for (const [name, obj] of Object.entries(globals)) {
      if (obj === me || name === 'Group') continue;
      if (typeof obj === 'function') globals[name] = wrap(obj, name);
      if (name === 'native') globals.native = new Proxy(obj, {
        get: (o, k) => {
          if (typeof k !== 'string' || k === 'then') return undefined;
          let fn = nativeWrapped.get(k);
          if (!fn) { fn = wrap(o[k], 'native.' + k, 'native'); nativeWrapped.set(k, fn); }
          return fn;
        },
      });
      else for (const k of Object.keys(obj)) {
        const v = obj[k];
        // A namespace inside a namespace (anim.scene): its calls count under their full names (anim.scene.play).
        // The nested object is copied (descriptors kept), not changed in place, so an object shared between globals
        // or contexts is never wrapped twice; a frozen namespace is left as it is.
        if (Object.isFrozen(obj)) continue;
        if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
          const copy = Object.create(Object.prototype, Object.getOwnPropertyDescriptors(v));
          for (const j of Object.keys(copy)) {
            const d = Object.getOwnPropertyDescriptor(copy, j);
            if (d && 'value' in d && typeof d.value === 'function') Object.defineProperty(copy, j, { ...d, value: wrap(d.value, name + '.' + k + '.' + j, name) });
          }
          obj[k] = copy;
        } else obj[k] = wrap(v, name + '.' + k, name);
      }
    }
    // A name that is not there, asked for by the script: another word for one that is gives that one, and the rest is
    // remembered for the error that follows. The prototype of a class or namespace is asked only when nothing else has it.
    const byPath = path => path.split('.').reduce((o, k) => o?.[k], globals);
    const elsewhere = (nameOf, owners, names) => {
      const get = (_, k, receiver) => {
        if (typeof k !== 'string' || k === 'then' || k === 'toJSON' || k in Object.prototype || !mistakes.scriptLine(get)) return Reflect.get(Object.prototype, k, receiver);
        const sess = cur(), of = nameOf(receiver), list = names(receiver), to = mistakes.hereCalled(owners(receiver), k, list), self = receiver === me ? 'me' : of;
        if (to) { const fn = to.includes('.') || ((of === 'cam' || of === 'capture') && to === 'shot') ? byPath(to) : receiver[to]; if (typeof fn === 'function') return function renamed(...args) { const at = mistakes.scriptLine(renamed); sess.note(`${self}.${k} is ${to.includes('.') ? to : `${self}.${to}`} here.`); renamedAt = at; try { return Reflect.apply(fn, receiver, args); } finally { renamedAt = null; } }; }
        // entity("0x..:0x..") is there at once, and only awaited is it a vehicle or a person.
        if (receiver instanceof Entity && typeof receiver.then === 'function' && [Ped, Vehicle].some(c => k in c.prototype)) return async (...args) => { const real = await typed(receiver.handle); if (typeof real[k] !== 'function') throw new GtaError(`This is a ${real.kind}, which has no ${k}().`); return await real[k](...args); };
        sess.missed = { name: k, of: self, owner: self, names: list };
        return undefined;
      };
      return new Proxy(Object.create(Object.prototype), { get });
    };
    const callsIn = proto => { const out = new Set(); for (let p = proto; p && p !== Object.prototype && out.size < 400; p = Object.getPrototypeOf(p)) for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(p))) if (typeof d.value === 'function' && k !== 'constructor') out.add(k); return [...out]; };
    const ownersOf = x => (x === me ? ['Player', 'Ped', 'Entity'] : x instanceof Vehicle ? ['Vehicle', 'Entity'] : x instanceof Ped ? ['Ped', 'Entity'] : ['Entity']);
    const listed = new Map([[Player, callsIn(Player.prototype)], [Ped, callsIn(Ped.prototype)], [Vehicle, callsIn(Vehicle.prototype)], [Entity, callsIn(Entity.prototype)], [Group, callsIn(Group.prototype)]]);
    const kindOf = x => [Player, Vehicle, Ped, Entity].find(c => x instanceof c) ?? Entity;
    Object.setPrototypeOf(Entity.prototype, elsewhere(x => kindOf(x).name, ownersOf, x => listed.get(kindOf(x))));
    Object.setPrototypeOf(Group.prototype, elsewhere(() => 'Group', () => ['Group'], () => listed.get(Group)));
    for (const [name, obj] of Object.entries(globals)) {
      if (!obj || typeof obj !== 'object' || name === 'native' || obj === me || Object.isFrozen(obj) || Object.getPrototypeOf(obj) !== Object.prototype) continue;
      const names = Object.keys(obj);
      Object.setPrototypeOf(obj, elsewhere(() => name, () => [name], () => names));
    }
    // Every script runs in this one context. Its globals are fixed: a script that assigns to one by accident
    // (`scene = await scene.start(...)` without const) must not change the language for every script after it.
    const base = {}, names = Object.keys(globals);
    for (const [k, v] of Object.entries({ ...globals, console: { log: globals.log, info: globals.log, warn: globals.log, error: globals.log } }))
      Object.defineProperty(base, k, { value: v, writable: false, configurable: false, enumerable: true });
    // Names of other places that mean one thing here. A script that has its own (without const) gets its own.
    const stand = (k, value, text) => { if (!(k in base)) Object.defineProperty(base, k, { configurable: false, enumerable: false, get() { const st = cur(); if (st.own?.has(k)) return st.own.get(k); if (text) st.note(text); return value; }, set(v) { (cur().own ??= new Map()).set(k, v); } }); };
    for (const [k, to] of Object.entries(mistakes.GLOBALS)) stand(k, globals[to], `${k} is ${to} here.`);
    stand('setTimeout', (fn, ms = 0, ...args) => { const st = cur(); void sleep(ms).then(() => fn(...args)).catch(e => { if (!st.stopped) E.lateFailure(e); }); return 0; });
    for (const cls of ['Entity', 'Ped', 'Vehicle']) stand(cls, function (x) { return globals.entity(x); }, `${cls}(handle) is entity(handle) here.`);
    const context = vm.createContext(base, { name: 'gta' });
    this._shared = { context, names, baseKeys: new Set(Object.getOwnPropertyNames(context)), globals, classes: { ...classes, ...own }, behind };
    return this._shared;
  }
}

// A buffer a native wrote into, as its floats and its 64-bit cells (which of the two it holds depends on the native).
function readBuf(hexText) {
  const b = Buffer.from(hexText, 'hex');
  const floats = [], cells = [];
  for (let i = 0; i + 4 <= b.length && i < 64; i += 4) floats.push(round(b.readFloatLE(i), 4));
  for (let i = 0; i + 8 <= b.length && i < 64; i += 8) cells.push('0x' + b.readBigUInt64LE(i).toString(16).toUpperCase());
  return { floats, cells };
}

class Session {
  invoked = new Set();
  methods = new Set();
  controller = new AbortController();
  stop(reason) {
    this.stopped = reason;
    this.controller.abort(new GtaError('Script stopped: ' + reason));
  }
  constructor(engine, file = null, folder = file && path.dirname(file)) {
    this.engine = engine;
    this.file = file;       // where the script came from, when it was a file
    this.folder = folder;   // what the names of its data files count from
    this.logs = [];
    this.besides = new Besides(engine, this, NAMES);
    this.images = [];
    this.checks = [];
    this.calls = 0;         // requests to the game (each is served within a frame, or parked until its wait is over)
    this.nativeCalls = 0;   // natives those requests carried
    this.flying = 0;        // game calls sent and not answered yet
    this.player = null;     // the player ped's handle when the script started
    this.playerFresh = false;  // it was read from the game during this script (not remembered from an earlier one)
    this.trail = [];        // every request of this script and how it ended: answered, refused, or unknown (the game went away)
    this.lost = null;       // why this script can ask the game nothing more
    this.stopped = null;
    this.h = null;
    this.logFrom = 0;
    this.deadline = 0;
    this.models = new Map();
    this.maxPass = new Map();
    this.open = new Set();  // calls of the script that have not ended, or that nobody waited for (mistakes.mjs)
    this.nothing = null;    // the last call that found nothing
    this.failed = [];       // answers that say it did not happen: { key, line, state, reason }
    this.missed = null;     // the last name that was not there
  }
  note(text) { const said = this.unusedSaid ??= new Set(); if (!said.has(text)) { said.add(text); this.logs.push(`NOTE: ${text}`); } }
}

// What a script returns, as plain data of a sensible size (whole: of any size, for a caller that writes it to a file).
export function ser(v, depth = 0, whole = false) {
  if (v === undefined || v === null) return v ?? null;
  if (typeof v === 'number') return Number.isInteger(v) ? v : round(v, 3);
  if (typeof v === 'bigint') return '0x' + v.toString(16).toUpperCase();
  if (typeof v === 'string') return v.length > 6000 && !whole ? `${v.slice(0, 6000)}... (cut: 6000 of ${v.length} characters; text.slice(6000) is the rest)` : v;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'function') return '[function]';
  if (typeof v.then === 'function') return '[a Promise: this call needs await]';
  if (typeof v.toJSON === 'function') return ser(v.toJSON(), depth + 1, whole);
  if (depth > 7) return '[nested too deep]';
  if (Array.isArray(v)) {
    const most = whole ? v.length : 300, out = v.slice(0, most).map(x => ser(x, depth + 1, whole));
    if (v.length > most) out.push(`... ${v.length - 300} more`);
    return out;
  }
  if (v instanceof Error || (typeof v.message === 'string' && typeof v.stack === 'string')) return { error: v.message };
  const out = {};
  for (const [k, x] of Object.entries(v)) out[k] = ser(x, depth + 1, whole);
  return out;
}

// One request as a few words, for the account of a script that failed part-way.
function trailWhat(op, params, nativeName = () => null) {
  if (!params || typeof params !== 'object') return '';
  if (op === 'batch' && Array.isArray(params.steps)) {
    const names = params.steps.filter(st => st && st.op === 'call').map(st => nativeName(st.id) || st.id).filter(Boolean);
    return names.length ? `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}` : `${params.steps.length} step(s)`;
  }
  const brief = {};
  for (const k of ['weapon', 'model', 'what', 'name', 'entity', 'ped', 'vehicle', 'to', 'pos', 'place', 'kind', 'count']) if (params[k] !== undefined) brief[k] = params[k];
  const text = JSON.stringify(brief);
  return text === '{}' ? '' : text.length > 110 ? text.slice(0, 110) + '...' : text;
}
// Operations the addon sent without reading their effect back ("dispatched"), or confirmed only in part
// ("partial"): a script that returns without an error has still not been told these happened.
function unconfirmedOf(trail) {
  const by = new Map();
  for (const t of trail) if (t.state === 'dispatched' || t.state === 'partial') {
    const why = String(t.why || '').replace(/\s+/g, ' ').slice(0, 160);
    const key = `${t.op} (${t.state}${why ? ': ' + why : ''})`;
    by.set(key, (by.get(key) || 0) + 1);
  }
  return [...by].slice(0, 8).map(([k, n]) => (n > 1 ? `${k} x${n}` : k));
}

// What the game was asked before a script failed, oldest first: what was answered stands, what was on its way when
// the game went away is unknown, and nothing after that was sent.
function trailText(trail) {
  if (!trail || !trail.length) return [];
  const tail = trail.slice(-12);
  const lines = tail.map(t => `${t.state === 'unknown' ? 'UNKNOWN (the game went away before answering)' : t.state === 'refused' ? 'refused' : t.state === 'sent' ? 'no answer yet' : t.state}: ${t.op}${t.what ? ' ' + t.what : ''}`);
  if (trail.length > tail.length) lines.unshift(`(${trail.length - tail.length} earlier request(s) not shown)`);
  return lines;
}

export { API, byName };
