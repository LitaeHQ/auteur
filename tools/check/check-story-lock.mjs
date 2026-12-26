// When do the game's saves wait for a changed story, and when not? The addon's own rule, tried without a game:
//   node tools/check/check-story-lock.mjs        (needs clang++ on the PATH; CXX names another compiler with its options)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const root = path.join(import.meta.dirname, '..', '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'story-lock-')), exe = path.join(dir, 'story-lock.exe');
let code = 1;
const run = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 40000, stdio: ['ignore', 'pipe', 'pipe'] }); console.log(`${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? cmd + ': ' + r.error.message : ''}`.trim()); return r.status ?? 1; };
try {
  code = run(process.env.CXX || 'clang++', ['-std=c++17', '-I', path.join(root, 'addon/src'), path.join(import.meta.dirname, 'check-story-lock.cpp'), '-o', exe]) || run(exe, []);
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
process.exit(code);
