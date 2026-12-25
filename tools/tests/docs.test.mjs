// The pages hang together: docs/README.md lists each of them once, and every link inside the repository leads somewhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..'), read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const pages = fs.readdirSync(path.join(ROOT, 'docs')).filter(f => f.endsWith('.md') && f !== 'README.md');
const links = text => [...text.replace(/```[\s\S]*?```/g, '').matchAll(/\]\((?!https?:|mailto:)([^)\s]+)\)/g)].map(m => m[1]);
// A heading's anchor, the way GitHub makes it.
const slug = h => h.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').toLowerCase().replace(/`/g, '').replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
const anchors = new Map(), anchorsOf = f => { if (!anchors.has(f)) { const n = {}; anchors.set(f, new Set(read(f).split('\n').filter(l => /^#+ /.test(l)).map(l => { const s = slug(l.replace(/^#+ /, '')); n[s] = (n[s] ?? -1) + 1; return n[s] ? `${s}-${n[s]}` : s; }))); } return anchors.get(f); };

test('docs/README.md lists every page once', () => {
  const lines = read('docs/README.md').split('\n').filter(l => l.startsWith('- [')).map(l => links(l)[0]);
  assert.deepEqual(pages.filter(p => !lines.includes(p)), [], 'pages that are not listed');
  assert.deepEqual(lines.filter((l, i) => lines.indexOf(l) !== i), [], 'listed twice');
});

test('links between pages lead to a file and a heading that are there', () => {
  const broken = [];
  for (const f of ['README.md', 'CONTRIBUTING.md', 'THIRD_PARTY_NOTICES.md', 'docs/README.md', ...pages.map(p => 'docs/' + p)]) for (const link of links(read(f))) {
    const [file, anchor] = link.split('#'), to = file ? path.posix.join(path.posix.dirname(f), decodeURIComponent(file)) : f;
    if (!fs.existsSync(path.join(ROOT, to))) broken.push(`${f}: ${link}`);
    else if (anchor && to.endsWith('.md') && !anchorsOf(to).has(anchor)) broken.push(`${f}: ${link} (no such heading)`);
  }
  assert.deepEqual(broken, []);
});
