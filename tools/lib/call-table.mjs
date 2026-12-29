// The numbers of tools/bench/call-times.mjs: a few runs of a call as one line, and two measurements side by side.
export const median = list => { const l = [...list].sort((a, b) => a - b), m = l.length >> 1; return l.length ? (l.length % 2 ? l[m] : (l[m - 1] + l[m]) / 2) : null; };

export function summary(rows) {
  const good = rows.filter(r => !r.failed), one = (k, l = good) => { const v = median(l.map(r => r[k]).filter(Number.isFinite)); return v === null ? undefined : Math.round(v); };
  const parts = new Map(); for (const r of good) for (const [k, [n, ms]] of Object.entries(r.in ?? {})) { const p = parts.get(k) ?? [0, 0]; parts.set(k, [p[0] + n, p[1] + ms]); }
  const waits = [...parts].sort((a, b) => b[1][1] - a[1][1]).slice(0, 3).map(([k, [n, ms]]) => `${k} ${Math.round(ms / good.length)} ms in ${+(n / good.length).toFixed(1)}`);
  return { runs: rows.length, ms: one('ms'), slowest: good.length ? Math.max(...good.map(r => r.ms)) : undefined, requests: one('requests'), frames: one('frames'),
    states: [...new Set(good.map(r => r.state).filter(Boolean))], ...(waits.length && { waitsIn: waits.join(', ') }), ...(rows.length > good.length && { failed: rows.find(r => r.failed).failed.slice(0, 300) }) };
}

export const compared = (a, b) => Object.keys(b.calls).filter(k => a.calls[k]?.ms != null && b.calls[k].ms != null)
  .map(k => ({ call: k, before: a.calls[k].ms, after: b.calls[k].ms, times: +(a.calls[k].ms / Math.max(1, b.calls[k].ms)).toFixed(1), states: [a.calls[k].states.join('/'), b.calls[k].states.join('/')], waitsIn: b.calls[k].waitsIn ?? '' }))
  .sort((x, y) => (y.before - y.after) - (x.before - x.after));

// The calls that take much longer than they are known to, with what is known. The clock and the frames both have to say so: a busy
// computer has long frames, and a quick one many of them. A new state (no longer "verified") counts too.
export const slower = (known, now) => Object.entries(now).flatMap(([call, n]) => {
  const k = known?.[call]; if (!k || n.ms == null) return [];
  const long = n.ms > 2 * k.ms + 100 && (n.frames ?? Infinity) > 1.6 * (k.frames ?? 0) + 4, asks = (n.requests ?? 0) > (k.requests ?? 0) + 4;
  const worse = k.states?.length === 1 && k.states[0] === 'verified' && !n.states.includes('verified');
  return long || asks || worse ? [{ call, why: [long && `${n.ms} ms in ${n.frames ?? '?'} frames, known: ${k.ms} ms in ${k.frames}`, asks && `${n.requests} requests, known: ${k.requests}`, worse && `answers ${n.states.join('/') || 'nothing'}, known: verified`].filter(Boolean).join('; ') }] : [];
});
export const kept = calls => Object.fromEntries(Object.entries(calls).filter(([, v]) => v.ms != null).map(([k, v]) => [k, { ms: v.ms, frames: v.frames, requests: v.requests, states: v.states }]));

export const tableOf = (rows, markdown = false) => markdown
  ? ['| Call | Before | After |', '|---|---|---|', ...rows.map(r => `| \`${r.call}\` | ${r.before} ms | ${r.after} ms |`)].join('\n')
  : rows.map(r => `${r.call.padEnd(22)} ${String(r.before).padStart(6)} -> ${String(r.after).padStart(6)} ms  x${r.times}  ${r.states[0]} -> ${r.states[1]}  ${r.waitsIn}`).join('\n');
