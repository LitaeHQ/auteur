// What a call hands out can have methods of its own: a timeline's pause(), a rope's cut(). They exist only once the call was
// made, in the game, so they cannot be looked up like a namespace. The program says them all the same: this reads, from the
// text of each call that is really there, what it returns, and names the methods of that. Nothing is run and nothing is kept
// by hand: a new call that hands out something with methods is known by being written.
//
//   handedOut(calls, files, classes)   calls: Map(name -> function), files: [paths], classes: names whose methods are listed already
//     -> [{ kind, methods: [{ name, sig }], from: [call names, the nearest first] }]
//
// It is a reader for this program's own style and no compiler: a value that travels through a parameter, a variable, a helper
// of the same or an imported file, or another call of the language is followed; one that is put together under computed names is not.
import fs from 'node:fs';
import path from 'node:path';

const WORD = /[A-Za-z_$#][\w$]*/y, NUMBER = /\d[\w.]*/y, SPACE = /\s+/y;
const BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'await', 'yield']);
const CLOSES = Object.assign(Object.create(null), { '(': ')', '[': ']', '{': '}' });
const NOT_A_METHOD = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'await', 'super', 'constructor']);

// The words and signs of a program: where each starts and ends, and which bracket closes which.
function tokens(text) {
  const kind = [], from = [], to = [], pair = [], open = [];
  const put = (k, a, b) => { kind.push(k); from.push(a); to.push(b); pair.push(-1); };
  const quoted = (i, q) => { for (i++; i < text.length && text[i] !== q; i++) if (text[i] === '\\') i++; return i + 1; };
  // A template is one word here, whatever stands in its ${}.
  const template = i => { for (i++; i < text.length && text[i] !== '`'; i++) { if (text[i] === '\\') i++; else if (text[i] === '$' && text[i + 1] === '{') { let deep = 1; for (i += 2; i < text.length && deep; i++) { const c = text[i]; if (c === '{') deep++; else if (c === '}') deep--; else if (c === '`') i = template(i) - 1; else if (c === '"' || c === "'") i = quoted(i, c) - 1; } i--; } } return i + 1; };
  for (let i = 0; i < text.length;) {
    const c = text[i];
    SPACE.lastIndex = i; if (SPACE.test(text)) { i = SPACE.lastIndex; continue; }
    if (c === '/' && text[i + 1] === '/') { i = text.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '/' && text[i + 1] === '*') { i = text.indexOf('*/', i + 2) + 2; if (i < 2) break; continue; }
    WORD.lastIndex = i; if (WORD.test(text)) { put('w', i, WORD.lastIndex); i = WORD.lastIndex; continue; }
    NUMBER.lastIndex = i; if (NUMBER.test(text)) { put('n', i, NUMBER.lastIndex); i = NUMBER.lastIndex; continue; }
    if (c === '"' || c === "'") { const e = quoted(i, c); put('s', i, e); i = e; continue; }
    if (c === '`') { const e = template(i); put('s', i, e); i = e; continue; }
    if (c === '/') {
      const n = kind.length - 1, last = n < 0 ? '' : text.slice(from[n], to[n]);
      if (n < 0 || (kind[n] === 'w' ? BEFORE_REGEX.has(last) : kind[n] === 'p' && !/[)\]}]$/.test(last))) {
        let e = i + 1;
        for (let set = false; e < text.length && (set || text[e] !== '/'); e++) { if (text[e] === '\\') e++; else if (text[e] === '[') set = true; else if (text[e] === ']') set = false; }
        for (e++; /[a-z]/.test(text[e] ?? ''); e++);
        put('s', i, e); i = e; continue;
      }
    }
    const sign = text.startsWith('...', i) ? '...' : text.startsWith('=>', i) ? '=>' : text.startsWith('?.', i) && !/\d/.test(text[i + 2]) ? '?.' : /^(?:[=!]==?|&&=?|\|\|=?|\?\?=?|[-+*/%<>]=|\+\+|--)/.exec(text.slice(i, i + 3))?.[0] ?? c;
    put('p', i, i + sign.length);
    const n = kind.length - 1;
    if (CLOSES[sign]) open.push(n); else if (sign === ')' || sign === ']' || sign === '}') { const o = open.pop(); if (o !== undefined) { pair[o] = n; pair[n] = o; } }
    i += sign.length;
  }
  return { kind, from, to, pair };
}

class Program {
  constructor(file, text) {
    this.file = file; this.text = text;
    Object.assign(this, tokens(text));
    this.functions = []; this.startsAt = new Map(); this.names = new Map(); this.imports = new Map(); this.puts = new Map();
    this.#functions(); this.#names();
  }
  at(i) { return i < 0 || i >= this.kind.length ? '' : this.text.slice(this.from[i], this.to[i]); }
  // Where the expression that starts at i ends: at a comma, a semicolon or the bracket around it.
  end(i) {
    for (; i < this.kind.length; i++) { if (this.kind[i] !== 'p') { if (this.kind[i] === 'w' && i && this.kind[i - 1] !== 'p' && /^(?:const|let|return|if|for|throw)$/.test(this.at(i)) && !BEFORE_REGEX.has(this.at(i - 1))) return i; continue; } const c = this.at(i); if (CLOSES[c]) { i = this.pair[i]; if (i < 0) return this.kind.length; } else if (/^[,;)\]}]$/.test(c)) return i; }
    return i;
  }
  #functions() {
    const add = (start, params, body, name) => {
      const block = this.at(body) === '{', last = block ? this.pair[body] : this.end(body) - 1;
      if (last < body) return;
      const f = { p: this, start, last, params, body, block, name };
      this.functions.push(f); if (!this.startsAt.has(start)) this.startsAt.set(start, f);
    };
    for (let i = 0; i < this.kind.length; i++) {
      const c = this.at(i);
      if (c === '=>') {
        const alone = this.kind[i - 1] === 'w', first = alone ? i - 1 : this.pair[i - 1];
        add(this.at(first - 1) === 'async' ? first - 1 : first, alone ? [i - 1, i] : [first + 1, i - 1], i + 1);
      } else if (c === 'function' && this.at(i - 1) !== '.') {
        let j = i + 1; if (this.at(j) === '*') j++;
        const name = this.kind[j] === 'w' ? this.at(j++) : undefined;
        if (this.at(j) === '(') add(this.at(i - 1) === 'async' ? i - 1 : i, [j + 1, this.pair[j]], this.pair[j] + 1, name);
      } else if (c === '(' && this.kind[i - 1] === 'w' && this.at(this.pair[i] + 1) === '{' && !NOT_A_METHOD.has(this.at(i - 1))) {
        // name(...) { ... } is a method when it stands where a member starts.
        let j = i - 1; while (/^(?:async|get|set|static|\*)$/.test(this.at(j - 1))) j--;
        if (/^[{},;]$/.test(this.at(j - 1))) add(this.at(j) === 'static' ? j + 1 : j, [i + 1, this.pair[i]], this.pair[i] + 1, this.at(i - 1));
      }
    }
  }
  // Every name that is given a value, with the block it holds in; and what is put on a thing later: h.stop = ..., Object.assign(h, ...).
  #names() {
    const blocks = [];
    const add = (name, what) => { if (!this.names.has(name)) this.names.set(name, []); this.names.get(name).push({ block: blocks.at(-1) ?? -1, ...what }); };
    const later = (name, what) => { if (!this.puts.has(name)) this.puts.set(name, []); this.puts.get(name).push(what); };
    for (let i = 0; i < this.kind.length; i++) {
      const c = this.at(i);
      if (this.kind[i] === 'p') { if (c === '{') blocks.push(i); else if (c === '}') blocks.pop(); continue; }
      if (this.kind[i] !== 'w') continue;
      const before = this.at(i - 1);
      if (before === '.' || before === '?.') continue;
      if (c === 'function' && this.kind[i + 1] === 'w') add(this.at(i + 1), { fn: this.startsAt.get(this.at(i - 1) === 'async' ? i - 1 : i) });
      else if (c === 'class' && this.kind[i + 1] === 'w') { let j = i + 2; while (j < this.kind.length && this.at(j) !== '{') j++; add(this.at(i + 1), { cls: { p: this, name: this.at(i + 1), body: j, base: this.at(i + 2) === 'extends' ? this.at(i + 3) : null } }); }
      else if (c === 'const' || c === 'let' || c === 'var') {
        for (let j = i + 1; ;) {
          const name = this.at(j), taken = CLOSES[name] ? this.pair[j] + 1 : j + 1;
          if (this.at(taken) !== '=') { for (const n of this.kind[j] === 'w' ? [name] : this.taken(j, taken)) add(n, {}); break; }
          const e = this.end(taken + 1);
          if (this.kind[j] === 'w') add(name, { from: taken + 1, to: e }); else for (const n of this.taken(j, taken)) add(n, {});
          if (this.at(e) !== ',') break;
          j = e + 1;
        }
      } else if (c === 'import' && this.at(i + 1) === '{') {
        const e = this.pair[i + 1], file = this.text.slice(this.from[e + 2] + 1, this.to[e + 2] - 1);
        if (file.startsWith('.')) for (let j = i + 2; j < e; j++) if (this.kind[j] === 'w' && this.at(j) !== 'as' && this.at(j + 1) !== 'as') this.imports.set(this.at(j), { file: path.resolve(path.dirname(this.file), file), name: this.at(j - 1) === 'as' ? this.at(j - 2) : this.at(j) });
      } else if (this.at(i + 1) === '.' && this.kind[i + 2] === 'w' && this.at(i + 3) === '=') later(c, { at: i, key: this.at(i + 2), from: i + 4, to: this.end(i + 4) });
      else if (c === 'Object' && this.at(i + 2) === 'assign' && this.kind[i + 4] === 'w' && this.at(i + 5) === ',') later(this.at(i + 4), { at: i, from: i + 6, to: this.pair[i + 3] });
      // for (const [k, f] of Object.entries(more)) Object.defineProperty(h, k, ...): all of more is put on h.
      else if (c === 'for' && this.at(i + 3) === '[') {
        const e = this.pair[i + 1], o = this.pair[i + 3] + 1, b = e + (this.at(e + 1) === '{' ? 2 : 1);
        if (this.at(o) === 'of' && this.at(o + 3) === 'entries' && this.at(b) === 'Object' && this.at(b + 2) === 'defineProperty' && this.at(b + 6) === this.at(i + 4)) later(this.at(b + 4), { at: i, from: o + 5, to: this.pair[o + 4] });
      }
    }
  }
  // The names that a pattern ({ a, b: c = 1 }, [x, y]) gives a value to: they hide others of that name, and what they are is not followed.
  taken(from, to) {
    const out = [];
    for (let i = from; i < to; i++) if (this.kind[i] === 'w' && /^(?:[{[,:]|\.\.\.)$/.test(this.at(i - 1)) && /^[,}\]=]$/.test(this.at(i + 1))) { out.push(this.at(i)); if (this.at(i + 1) === '=') i = this.end(i + 2) - 1; }
    return out;
  }
  // What a name means where it is used: the value given to it in the nearest block around, or a parameter.
  meaning(name, at) {
    const inside = b => b < 0 || (b < at && this.pair[b] > at);
    let best = null;
    for (const d of this.names.get(name) || []) if (inside(d.block) && (!best || d.block > best.block)) best = d;
    for (const f of this.functions) if (f.start <= at && f.last >= at && f.start > (best?.block ?? -1)) {
      const i = this.parameters(f).indexOf(name);
      if (i >= 0) best = { block: f.start, param: i, of: f };
      else if (this.apart(f).has(name)) best = { block: f.start };
    }
    return best;
  }
  // The names of a function's parameters; one that takes options apart has none.
  parameters(f) {
    if (f.names) return f.names;
    const out = [];
    for (let i = f.params[0]; i < f.params[1]; i++) { if (this.at(i) === '...') i++; out.push(this.kind[i] === 'w' ? this.at(i) : ''); i = this.end(i); }
    return f.names = out;
  }
  apart(f) { return f.hidden ??= new Set(this.taken(...f.params)); }
  // The expressions a function gives back.
  returns(f) {
    if (!f.block) return [[f.body, f.last + 1]];
    const out = [];
    for (let i = f.body + 1; i < f.last; i++) {
      const inner = this.startsAt.get(i);
      if (inner && inner !== f) { i = inner.last; continue; }
      if (this.kind[i] === 'w' && this.at(i) === 'return' && this.at(i - 1) !== '.') { const e = this.end(i + 1); if (e > i + 1) out.push([i + 1, e]); }
    }
    return out;
  }
  // The arguments of a call whose bracket opens at i, each as [from, to].
  args(i) { const out = []; for (let j = i + 1; j < this.pair[i]; j++) { const e = this.end(j); out.push([j, e]); j = e; } return out; }
}

// Calls that give back what they are given.
const PASSES = /^(?:Object\.(?:assign|freeze|defineProperties|defineProperty|seal)|Promise\.(?:all|resolve)|awaitable)$/, EACH = new Set(['map', 'flatMap', 'then', 'finally', 'filter']);

export function handedOut(calls, files, classes = []) {
  const programs = new Map(), byText = new Map(), listed = new Set(classes);
  for (const file of files) { const p = new Program(file, fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')); programs.set(path.resolve(file), p); for (const f of p.functions) { const t = p.text.slice(p.from[f.start], p.to[f.last]); if (!byText.has(t)) byText.set(t, f); } }
  const source = fn => byText.get(Function.prototype.toString.call(fn).replace(/\r\n/g, '\n'));
  const things = new Map(), given = new Map();  // a thing by where it is written; what each function gives back

  const union = (into, more) => { for (const x of more) into.add(x); return into; };
  function named(p, name, at, seen) {
    const m = p.meaning(name, at);
    if (m) return m;
    const from = p.imports.get(name), q = from && programs.get(from.file), there = q && (q.names.get(from.name) || []).find(d => d.block < 0);
    return there ? { ...there, p: q } : null;
  }
  const functionOf = (p, from, to) => { const f = p.startsAt.get(from); if (f && f.last >= to - 1) return f; if (to === from + 1 && p.kind[from] === 'w') { const m = named(p, p.at(from), from); return m?.fn ?? (m?.from !== undefined && (m.p ?? p).startsAt.get(m.from)) ?? null; } return null; };

  // The members of { ... } that are functions, by name.
  function membersOf(p, open) {
    const id = p.file + ':' + open, had = things.get(id);
    if (had) return had;
    const t = { id, p, kind: null, methods: new Map(), from: new Map() };
    things.set(id, t);
    for (let i = open + 1; i < p.pair[open]; i++) {
      const f = p.startsAt.get(i), key = p.kind[i] === 's' ? p.at(i).slice(1, -1) : p.at(i);
      if (f?.name && p.at(i) !== 'get' && p.at(i) !== 'set' && f.params[0] - 2 >= i && p.at(f.params[0] - 2) === f.name && p.at(i) !== 'function') { t.methods.set(f.name, f); i = p.end(f.last + 1); continue; }
      const e = p.end(i);
      if (p.at(i + 1) === ':') { const g = functionOf(p, i + 2, e); if (g) t.methods.set(key, g); }
      else if (e === i + 1 && p.kind[i] === 'w') { const g = functionOf(p, i, e); if (g) t.methods.set(key, g); }
      i = e;
    }
    return t;
  }
  function classOf(c) {
    const id = c.p.file + ':' + c.body, had = things.get(id);
    if (had) return had;
    const t = { id, p: c.p, kind: c.name, methods: new Map(), from: new Map() }, p = c.p;
    things.set(id, t);
    for (let i = c.body + 1; i < p.pair[c.body]; i++) { const f = p.startsAt.get(i); if (f) { if (f.name && !/^(?:get|set)$/.test(p.at(i)) && p.at(i - 1) !== 'static') t.methods.set(f.name, f); i = f.last; } else if (CLOSES[p.at(i)]) i = p.pair[i]; }
    return t;
  }

  const partOf = (p, i) => /^\??\.$/.test(p.at(i + 1)) && !EACH.has(p.at(i + 2));
  // What an expression can be: the things with methods in it, and the parameters it hands on ({ param, of, called }).
  function valueOf(p, from, to, seen) {
    const out = new Set();
    for (let i = from; i < to; i++) {
      const inner = p.startsAt.get(i);
      if (inner) { i = inner.last; continue; }
      const c = p.at(i), before = p.at(i - 1);
      if (c === '{') { const t = membersOf(p, i); if (t.methods.size) out.add(t); continue; }
      if (c === '(' && partOf(p, p.pair[i])) { i = p.pair[i] + 2; continue; }  // (await f()).id is only a part of what f gives
      if (c === '.' || c === '?.') {  // what stands before was looked at; list.map(x => ...) gives what the function gives
        if (EACH.has(p.at(i + 1)) && p.at(i + 2) === '(') { for (const [a, b] of p.args(i + 2)) { const f = functionOf(p, a, b); if (f) union(out, [...gives(f, seen)].filter(x => x.id)); } i = p.pair[i + 2]; }
        else if (p.at(i + 2) === '(') i = p.pair[i + 2]; else i++;
        continue;
      }
      if (p.kind[i] !== 'w' || /^(?:await|async|typeof|void)$/.test(c)) continue;
      if (c === 'new') { const m = named(p, p.at(i + 1), i); if (m?.cls && !listed.has(m.cls.name)) out.add(classOf(m.cls)); i++; if (p.at(i + 1) === '(') i = p.pair[i + 1]; continue; }
      if (p.at(i + 1) === ':' && (before === '{' || before === ',')) continue;  // the name of a field
      let e = i, name = c;
      while ((p.at(e + 1) === '.' || p.at(e + 1) === '?.') && p.kind[e + 2] === 'w') { if (EACH.has(p.at(e + 2))) break; e += 2; name += '.' + p.at(e); }
      const call = p.at(e + 1) === '(';
      let got = new Set();
      if (call) {
        const args = p.args(e + 1);
        i = p.pair[e + 1];
        if (PASSES.test(name)) for (const [a, b] of args) union(got, valueOf(p, a, b, seen));
        else {
          // Another call of the language, under globals or a short name for it.
          const said = calls.get(name) ?? (name.includes('.') ? calls.get(name.replace(/^(?:ctx\.)?\w+\./, '')) : null);
          const m = name.includes('.') ? null : named(p, name, e), f = m ? m.fn ?? (m.from !== undefined ? (m.p ?? p).startsAt.get(m.from) : null) : null;
          if (m?.param !== undefined) got.add(handOn(m, true));  // said(async () => ...): what the function it was given gives
          for (const x of f ? gives(f, seen) : !m && said ? gives(source(said), seen) : []) {
            if (x.id) got.add(x);
            else if (x.of === f && args[x.param]) union(got, x.called ? gives(functionOf(p, ...args[x.param]), seen) : valueOf(p, ...args[x.param], seen));
          }
        }
      } else if (e === i && !(p.at(i + 1) === '[' && /^\??\.$/.test(p.at(p.pair[i + 1] + 1)))) {  // table[x].field is no longer the table
        const m = named(p, c, i);
        if (m?.param !== undefined) got.add(handOn(m));
        else if (m?.from !== undefined) got = held(m.p ?? p, c, m, seen);
      } else {  // st.journal, where st.journal = { ... } stands before
        if (e === i + 2) for (const x of p.puts.get(c) || []) {
          const id = p.file + ':' + x.from;
          if (x.key === p.at(e) && !seen.has(id) && p.meaning(c, x.at)?.block === p.meaning(c, i)?.block) union(got, valueOf(p, x.from, x.to, new Set(seen).add(id)));
        }
        i = p.at(e + 1) === '[' ? p.pair[e + 1] : e;
      }
      if (call && partOf(p, i)) got = new Set();
      // list.map(x => ...) and asked.then(r => ...) are what the function makes of it.
      while (/^\??\.$/.test(p.at(i + 1)) && EACH.has(p.at(i + 2)) && p.at(i + 3) === '(') {
        const [arg] = p.args(i + 3), f = arg && functionOf(p, ...arg);
        if (f && !/^(?:filter|finally)$/.test(p.at(i + 2))) { const made = new Set(); for (const x of gives(f, seen)) if (x.id) made.add(x); else if (x.of === f && !x.called) union(made, got); got = made; }
        i = p.pair[i + 3];
      }
      union(out, got);
    }
    return out;
  }
  const ons = new Map();
  const handOn = (m, called = false) => { const k = [m.of.p.file, m.of.start, m.param, called].join(':'); if (!ons.has(k)) ons.set(k, { param: m.param, of: m.of, called }); return ons.get(k); };
  // A variable is what it was given, and what was put on it afterwards.
  function held(p, name, m, seen) {
    const id = p.file + ':' + m.from;
    if (seen.has(id)) return [];
    const now = new Set(seen).add(id), out = new Set(valueOf(p, m.from, m.to, now));
    const late = (p.puts.get(name) || []).filter(x => p.meaning(name, x.at)?.from === m.from);
    for (const x of late) {
      if (!x.key) { union(out, valueOf(p, x.from, x.to, now)); continue; }
      const f = functionOf(p, x.from, x.to);
      if (!f) continue;
      const key = id + ':put', t = things.get(key) ?? { id: key, p, kind: null, methods: new Map(), from: new Map() };
      things.set(key, t); t.methods.set(x.key, f); out.add(t);
    }
    return out;
  }
  function gives(f, seen = new Set()) {
    if (!f) return [];
    if (given.has(f)) return given.get(f);
    const id = f.p.file + ':' + f.start + ':gives';
    if (seen.has(id)) return [];
    const now = new Set(seen).add(id), out = new Set();
    for (const [a, b] of f.p.returns(f)) union(out, valueOf(f.p, a, b, now));
    if (!seen.size) given.set(f, out);  // whole only when nothing around it was left out
    return out;
  }

  const unread = [];
  for (const [name, fn] of calls) {
    const f = source(fn);
    if (!f) { unread.push(name); continue; }
    const been = new Set();
    const take = (found, far) => { for (const t of found) if (t.id && !been.has(t)) { been.add(t); if (!t.from.has(name) || t.from.get(name) > far) t.from.set(name, far); if (far < 3) for (const m of t.methods.values()) take(gives(m), far + 1); } };
    take(gives(f), 0);
  }
  const text = (p, f) => p.text.slice(p.from[f.params[0]], p.to[f.params[1] - 1] ?? p.from[f.params[0]]).replace(/\s*\/\/[^\n]*/g, '').replace(/\s+/g, ' ');
  const out = [...things.values()].filter(t => t.from.size && t.methods.size).map(t => ({ kind: t.kind, file: path.basename(t.p.file), from: [...t.from].sort((a, b) => a[1] - b[1]).map(x => x[0]),
    methods: [...t.methods].map(([name, f]) => ({ name, sig: `${name}(${f.params[1] > f.params[0] ? text(f.p, f) : ''})` })) }));
  return Object.assign(out, { unread });
}
