// Build-scoped evidence store (mcp/data/learned-<build>.json).
// Tracks graduated evidence levels instead of binary trust:
//   declared | signature-consistent | used-by-upstream | observed-in-game-script |
//   returned | effect-verified | faulted | interrupted | quarantined
// Also preserves compatibility with ran / faulted / stopped maps.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = process.env.AUTEUR_DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');

export const EVIDENCE_LEVELS = [
  'declared', 'signature-consistent', 'used-by-upstream', 'observed-in-game-script',
  'returned', 'effect-verified', 'faulted', 'interrupted', 'quarantined',
];

// A game that is closed from outside stops inside whatever runs just then, most likely the native that is called most. One that
// came back this often before is not what stopped it (the addon goes by the same number within one process).
export const PROVEN = 50;

export class Learned {
  constructor(build) {
    this.build = String(build);
    this.file = path.join(DIR, `learned-${this.build}.json`);
    this.data = { game_build: this.build, ran: {}, faulted: {}, stopped: {}, evidence: {}, journalSeen: '', endingsRule: 2 };
    this.dirty = false;
    this.cleared = [];
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (saved.game_build == null) {
        const legacy = this.file + '.unversioned';
        if (!fs.existsSync(legacy)) fs.copyFileSync(this.file, legacy, fs.constants.COPYFILE_EXCL);
        this.legacy = 'Unversioned learning ignored. Original preserved at ' + legacy;
      } else if (String(saved.game_build) !== this.build) {
        this.warning = 'learned build ' + (saved.game_build ?? 'unknown') + ' ignored for build ' + this.build;
      } else {
        Object.assign(this.data, saved);
        this.data.evidence ||= {};
        // Before rule 2 a second game running from the same folder was counted as ended, again and again. The false
        // counts can't be told from the real ones, so only what the launcher's crash log confirms is kept.
        if (saved.endingsRule !== 2) {
          for (const [op, e] of Object.entries(this.data.endings || {})) { if (e.crashed) e.ended = e.crashed; else delete this.data.endings[op]; }
          this.data.endingsRule = 2;
          this.dirty = true;
        }
        // Refused under the older rule, by one such ending: allowed again, here and in the addon's own list (syncRefusals).
        this.data.stopped ||= {};
        for (const name of Object.keys(this.data.stopped)) if (this.innocent(name)) { delete this.data.stopped[name]; this.cleared.push(name); this.dirty = true; }
      }
    } catch (e) { if (e.code !== 'ENOENT') this.warning = 'Unreadable learned file: ' + e.message; }
  }

  record(name, level, detail = {}) {
    if (!EVIDENCE_LEVELS.includes(level)) return;
    this.data.evidence ??= {};
    const rec = (this.data.evidence[name] ??= { levels: [], count: 0 });
    if (!rec.levels.includes(level)) rec.levels.push(level);
    rec.lastLevel = level;
    rec.count = (rec.count || 0) + 1;
    rec.at = new Date().toISOString().slice(0, 10);
    if (detail && Object.keys(detail).length) rec.detail = detail;
    this.dirty = true;
  }

  evidenceOf(name) { return this.data.evidence?.[name] || null; }

  ran(name) {
    this.data.ran[name] = (this.data.ran[name] || 0) + 1;
    this.record(name, 'returned');
    this.dirty = true;
  }
  runs(name) { return this.data.ran?.[name] || 0; }
  verified(name, detail) { this.record(name, 'effect-verified', detail); }

  faulted(name, error) {
    const f = (this.data.faulted[name] ??= { count: 0 });
    f.count++;
    f.last = String(error).slice(0, 200);
    f.at = new Date().toISOString().slice(0, 10);
    this.record(name, 'faulted', { last: f.last });
    this.dirty = true;
  }
  faults(name) { return this.data.faulted?.[name] || null; }
  innocent(name) { return this.runs(name) >= PROVEN && !this.faults(name); }

  stopped(name, why) {
    if (this.data.stopped[name]) return false;
    this.data.stopped[name] = { why, at: new Date().toISOString().slice(0, 10) };
    this.record(name, 'quarantined', { why });
    this.dirty = true;
    this.save();
    return true;
  }
  isStopped(name) { return this.data.stopped[name] || null; }

  takeJournal(notes, nameOf) {
    notes = notes.filter(n => String(n.build) === this.build);
    const fresh = [];
    for (const n of notes) {
      if (n.at <= this.data.journalSeen) continue;
      const name = nameOf(n.native);
      if (name && this.innocent(name)) { this.record(name, 'interrupted'); this.cleared.push(name); }
      else if (name && this.stopped(name, `the game stopped inside it (${n.at})`)) fresh.push(name);
    }
    if (notes.length && notes[notes.length - 1].at > this.data.journalSeen) {
      this.data.journalSeen = notes[notes.length - 1].at;
      this.dirty = true;
    }
    this.save();
    return fresh;
  }

  // Game processes that ended with work under way (files.deadProcesses): which operations were in flight, how often,
  // and how often the launcher's crash log confirms a crash. Evidence, not proof: an operation that was merely
  // waiting when the player quit is counted as "ended", and only a crash entry makes it "crashed".
  takeEndings(dead) {
    this.data.endings ??= {};
    this.data.endingsSeen ??= [];
    const fresh = [];
    for (const d of dead) {
      const key = `${d.pid} ${d.lastAt}`;
      if (this.data.endingsSeen.includes(key)) continue;
      this.data.endingsSeen.push(key);
      const ops = new Map();
      for (const u of d.unfinished) { const r = u.op; if (r && !/^(until|wait|batch|call|each|job\.|hook\.|trace\.)/.test(r.op)) ops.set(r.op, r.brief); }
      for (const f of d.inFlight) ops.set(f.split(' ')[0], f.split(' ').slice(1).join(' '));
      for (const [op, detail] of ops) {
        const e = (this.data.endings[op] ??= { ended: 0, crashed: 0 });
        e.ended++;
        if (d.crash) { e.crashed++; e.crash = d.crash.what; e.built = d.built || null; }
        e.last = d.lastAt;
        if (detail) e.detail = detail;
        fresh.push({ op, crashed: !!d.crash, at: d.lastAt, what: d.crash ? d.crash.what : null, built: d.built || null });
      }
      this.dirty = true;
    }
    if (this.data.endingsSeen.length > 60) this.data.endingsSeen.splice(0, this.data.endingsSeen.length - 60);
    this.save();
    return fresh;
  }
  endings(op) { return this.data.endings?.[op] || null; }

  save() {
    if (!this.dirty || this.warning) return;
    try {
      fs.mkdirSync(DIR, { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data));
      this.dirty = false;
    } catch { /* kept in memory */ }
  }
}
