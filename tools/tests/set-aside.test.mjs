// ViceHook 0.32 and newer start the game without a plugin that ended it before. Auteur says so instead of "not installed".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setAside } from '../../mcp/gamefiles.mjs';

const stamp = file => { const s = fs.statSync(file, { bigint: true }), t = s.mtimeNs / 100n + 116444736000000000n, w = v => v.toString(16).toUpperCase().padStart(8, '0'); return `${s.size.toString(16).toUpperCase()}-${w(t >> 32n)}${w(t & 0xffffffffn)}`; };
const inMods = look => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-aside-')); try { fs.writeFileSync(path.join(dir, 'Auteur.asi'), 'the one that crashed'); look(dir, path.join(dir, 'ViceHook-setaside.txt')); } finally { fs.rmSync(dir, { recursive: true, force: true }); } };

test('Auteur on the list: what happened and when', () => inMods((dir, list) => {
  fs.writeFileSync(list, `Other.asi|1-0000000000000000|script|2026-12-25 10:00|\nAuteur.asi|${stamp(path.join(dir, 'Auteur.asi'))}|crash|2026-12-25 10:05|Auteur.asi+0x1234\n`);
  assert.deepEqual(setAside({ mods_dir: dir }), { kind: 'crash', time: '2026-12-25 10:05', where: 'Auteur.asi+0x1234' });
}));

test('a newer Auteur.asi than the one that crashed is loaded again, so it is not reported', () => inMods((dir, list) => {
  fs.writeFileSync(list, `Auteur.asi|${stamp(path.join(dir, 'Auteur.asi'))}|crash|2026-12-25 10:05|\n`);
  fs.writeFileSync(path.join(dir, 'Auteur.asi'), 'a newer one, of another size');
  assert.equal(setAside({ mods_dir: dir }), null);
}));

test('no list, or another plugin on it: nothing to say', () => inMods((dir, list) => {
  assert.equal(setAside({ mods_dir: dir }), null);
  fs.writeFileSync(list, 'Other.asi|1-0000000000000000|crash|2026-12-25 10:00|\n');
  assert.equal(setAside({ mods_dir: dir }), null);
  assert.equal(setAside({}), null);
}));
