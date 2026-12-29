// node --test tools/tests/own-hooks.test.mjs
// The game check of game.build() lets Auteur's own hooks differ from the described build, by name. A hook that is put in
// only once a call needs it would make that check pass or fail by what ran before it: so every name is on its list.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checks } from '../../mcp/lang/modules/game_build.mjs';

test('every place of the game the addon hooks is on the list of the check', () => {
  const dir = new URL('../../addon/src/engine/', import.meta.url), found = new Set();
  for (const f of fs.readdirSync(dir).filter(f => /\.(cpp|inl)$/.test(f))) {
    const text = fs.readFileSync(new URL(f, dir), 'utf8');
    for (const m of text.matchAll(/\b(?:install|hook)\([^;]*?\badr::(\w+)[^;]*;/g)) for (const n of m[0].matchAll(/adr::(\w+)/g)) found.add(n[1]);
  }
  assert.ok(found.has('pose_publish') && found.has('store_order'), 'the search finds the hooks: ' + [...found]);
  const listed = checks.find(c => /own = \[/.test(c.code)).code.match(/own = \[([^\]]*)\]/)[1];
  assert.deepEqual([...found].filter(n => !listed.includes(`'${n}'`)), []);
});
