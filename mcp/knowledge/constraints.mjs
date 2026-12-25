// English comparison grammar isn't in the catalog. Field names, units and
// ranking words are. A unit shared by fields needs a default in the table.
export const NUMBER = Object.fromEntries('zero one two three four five six seven eight nine ten'.split(' ').map((w,i) => [w,i]));
const comparisons = {
  'at least': '>=', 'no less than': '>=', minimum: '>=', 'at most': '<=', 'no more than': '<=', maximum: '<=',
  under: '<', below: '<', 'less than': '<', 'fewer than': '<', over: '>', above: '>', 'more than': '>', exactly: '==', between: 'between',
};
const num = '(?:\\d+(?:\\.\\d+)?|' + Object.keys(NUMBER).join('|') + ')';
const bound = new RegExp('\\b(' + Object.keys(comparisons).join('|') + ')\\s+(\\$?)(' + num + ')\\b(?:\\s+(?:and|to)\\s+(\\$?)(' + num + ')\\b)?', 'gi');
const number = w => NUMBER[w] ?? Number(w);
export function bounds(text, fields) {
  const where = {}, gaps = [];
  let rest = text.toLowerCase().replace(/(\d),(?=\d{3}\b)/g,'$1');
  // Money as people write it: "100k", "cheaper than", and a bare amount of thousands with nothing after it. The last is
  // a reading, not a certainty: it is used, and also said.
  const asPrice = (_, op, n) => { gaps.push(`${op} ${n} (read as a price, $${n})`); return `${op} $${n}`; };
  if (Object.values(fields).some(d => d.unit === '$')) rest = rest.replace(/(\$?)\b(\d+(?:\.\d+)?)k\b/g, (_, c, n) => c + Number(n) * 1000)
    .replace(/\bcheaper than\b/g, 'under').replace(/\b(under|below|less than|at most|no more than|over|above|more than) (\d{4,})(?=\s*(?:$|[,.;?!]|and\b|or\b|with\b|that\b|near\b))/g, asPrice);
  for (const m of [...rest.matchAll(bound)].reverse()) {
    const [,op,currency,a,currency2,b] = m;
    const left = rest.slice(0,m.index), right = rest.slice(m.index+m[0].length);
    const candidates = [];
    for (const [field,d] of Object.entries(fields)) {
      if (!d.words && !d.unit && !d.numeric) continue;
      const cues = [...(d.numeric || []), ...(d.words || []).map(([w]) => w), field.toLowerCase()];
      const unit = d.unit?.toLowerCase();
      const names = [...cues, ...(unit && unit !== '$' ? [unit] : [])];
      const suffix = names.filter(w => right.trimStart().startsWith(w) && !/[a-z]/.test(right.trimStart()[w.length] || '')).sort((a,b)=>b.length-a.length)[0];
      const prefix = cues.find(w => (' '+left.trimEnd()).endsWith(' '+w));
      if ((currency || currency2) && unit !== '$') continue;
      if (!suffix && !prefix && !currency && !currency2) continue;
      candidates.push({ field, prefix, suffix, rank: (prefix ? 4 : 0) + (suffix ? 2 : 0) + (d.defaultUnit || d.numeric?.includes(suffix) ? 1 : 0) });
    }
    const [best, next] = candidates.sort((a,b)=>b.rank-a.rank);
    if (!best || best.rank === next?.rank || (op === 'between') !== !!b || where[best?.field] || /\b(not|except|without)\s*$/.test(left)) {
      gaps.push((m[0] + ' ' + right.trim().split(' ')[0]).trim() + (candidates.length > 1 ? ' (choose ' + candidates.map(c=>c.field).join(', ') + ')' : ''));
      continue;
    }
    where[best.field] = [comparisons[op], b ? [number(a), number(b)] : number(a)];
    rest = (best.prefix ? left.trimEnd().slice(0,-best.prefix.length) : left) + ' ' + (best.suffix ? right.trimStart().slice(best.suffix.length) : right);
  }
  return { where, rest, gaps };
}
