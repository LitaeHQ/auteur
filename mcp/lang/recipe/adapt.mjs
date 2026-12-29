// A call that has no writer of its own is written from its own example: what the example makes for itself (a car, a person) is
// replaced by who is in the script already, what it takes away again is left out, and what it returns is what is kept.
const CLASS = [[/^await spawn\.vehicle\(|^\(?\(?await me\.(?:vehicle|lastVehicle)\(/, 'vehicle'], [/^await spawn\.(?:ped|bodyguard)\(/, 'person']];

// The statements of a script, split where a semicolon stands outside of brackets and texts.
export function statements(code) {
  const out = []; let from = 0, depth = 0, text = null;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (text) { if (c === '\\') i++; else if (c === text) text = null; continue; }
    if (c === '"' || c === "'" || c === '`') text = c;
    else if (c === '/' && code[i + 1] === '/') { out.push(code.slice(from, i)); return out.map(x => x.trim()).filter(Boolean); }
    else if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--;
    else if (c === ';' && !depth) { out.push(code.slice(from, i)); from = i + 1; }
  }
  out.push(code.slice(from));
  return out.map(x => x.trim()).filter(Boolean);
}
// What takes something away or changes the story is never written from its example, which knows nothing of what the user has.
const TAKES = /^(?:game\.restore|scene\.\w+|story\.(?!status|missions|running|phone|way|find)|world\.(?:clear|population)|law\.release|mission\.stop)/;
export function adapt(entry, s) {
  if (TAKES.test(entry.name)) return null;
  if (/^(?:check|help|log|until|expect|sleep|state|find|test)$/.test(entry.name) || !entry.example || /\btry\b|\bfor \(|\bif \(/.test(entry.example)) return null;
  const lines = statements(entry.example), rename = new Map(), pre = [];
  if (lines.length > 6) return null;
  const said = x => [...rename].reduce((t, [a, b]) => t.replace(new RegExp(`(?<![\\w."'])${a}(?![\\w"'])`, 'g'), b), x);
  let expr = null; const left = [];  // names the example had from a line that is left out
  const call = entry.name.split('.').pop().split(' ')[0];
  for (const line of lines) {
    const let1 = /^const (\w+) = (.+)$/s.exec(line), kind = let1 && CLASS.find(([re]) => re.test(let1[2]))?.[1];
    if (kind) { const m = kind === 'vehicle' ? s.car() : s.who(); if (!m || kind === 'person' && m.me && !/^me\b/.test(entry.name)) return null; rename.set(let1[1], m.list ? `${m.list}[0]` : m.name); continue; }
    if (/^await (?:sleep|until|check|expect)\b|\.(?:delete|stop|release|restore)\(|^log\(/.test(line) && !line.includes('.' + call + '(')) { if (let1) left.push(let1[1]); continue; }
    if (/^return\b/.test(line)) { const v = said(line.replace(/^return\s+/, '')); if (/\bawait\b/.test(v)) expr = /^await\b/.test(v) && !/[,}\]]\s*$/.test(v) ? v : v; continue; }
    if (/^const [{[]/.test(line)) { pre.push(said(line) + ';'); if (line.includes(call + '(') && !expr) expr = /^const [{[]\s*(\w+)/.exec(line)?.[1] ?? null; continue; }
    if (let1) { const own = s.cast.name(let1[1]); if (own !== let1[1]) rename.set(let1[1], own); if (line.includes(call + '(') && !expr) { pre.push(said(line).replace(/^const \w+/, `const ${own}`)); expr = own; } else pre.push(said(line).replace(/^const \w+/, `const ${own}`)); continue; }
    if (line.includes(call + '(') && !expr) expr = said(line); else pre.push(said(line) + ';');
  }
  if (!expr || left.some(n => new RegExp(`(?<![\\w."'])${n}\\b`).test([...pre, expr].join('\n')))) return null;
  return { pre: pre.map(x => (x.endsWith(';') ? x : x + ';')), expr, choice: `${entry.name.split(' ')[0]} stands as in its own example: put the user's own values there` };
}
