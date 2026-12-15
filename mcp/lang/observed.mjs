// What the running game has said about its own things, remembered per game build.
//
// Some facts only the game knows (a vehicle's size, its seat slots). The language asks the game for
// them when a query needs them (engine.mjs: measure) and keeps each answer here with how and when it was obtained,
// in mcp/data/observed-<game build>.json. A new game build starts an empty file, so nothing stale carries over and
// nothing has to be re-measured by hand: the first query that needs a figure asks the game again.
import fs from 'node:fs';
import { FIELDS } from '../knowledge/fields.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = process.env.AUTEUR_DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');

export class Observed {
  constructor(build) {
    this.build = String(build);
    this.file = path.join(DIR, `observed-${this.build}.json`);
    this.data = {};
    this.dirty = false;
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (String(saved.game_build) !== this.build) this.warning = 'observed build ' + (saved.game_build ?? 'unknown') + ' ignored for build ' + this.build;
      else this.data = saved.things || {};
    } catch (e) { if (e.code !== 'ENOENT') this.warning = 'Unreadable observed file: ' + e.message; }
  }
  get(kind, id) { return this.data[`${kind}:${id}`] || null; }
  value(kind, id, field) { const t = this.get(kind, id); return t && t[field] ? t[field].v : undefined; }
  has(kind, id, field) { const t = this.get(kind, id); return !!(t && field in t); }
  // v: the value, or null when the game was asked and had no answer (so it isn't asked again every time).
  set(kind, id, field, v, how) {
    const key = `${kind}:${id}`;
    (this.data[key] ??= {})[field] = { v, how, at: new Date().toISOString().slice(0, 10) };
    this.dirty = true;
  }
  save() {
    if (!this.dirty || this.warning) return;
    try {
      fs.mkdirSync(DIR, { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify({ game_build: this.build, things: this.data }));
      this.dirty = false;
    } catch { /* still in memory for this session */ }
  }
  // The plain values of one thing, for laying over its record.
  fields(kind, id) {
    const t = this.get(kind, id);
    if (!t) return null;
    // Only the fields the schema says the running game is the source of: a figure the game's files hold (a top
    // speed) is never replaced by an earlier measurement of it.
    const out = {};
    for (const [f, o] of Object.entries(t)) if (o.v !== null && o.v !== undefined && FIELDS[kind] && FIELDS[kind][f] && FIELDS[kind][f].live) out[f] = o.v;
    return out;
  }
  // Lay everything observed over the knowledge base's records (its search summaries and rankings then use it).
  applyTo(K) {
    if (!K || typeof K.get !== 'function') return 0;
    let n = 0;
    for (const key of Object.keys(this.data)) {
      const i = key.indexOf(':');
      const rec = K.get(key.slice(0, i), key.slice(i + 1));
      const f = this.fields(key.slice(0, i), key.slice(i + 1));
      if (rec && f) { Object.assign(rec, f, { observedInBuild: this.build }); n++; }
    }
    return n;
  }
}

