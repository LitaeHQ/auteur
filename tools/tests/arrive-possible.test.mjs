import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { impossible } from '../lib/arrive-possible.mjs';

// What the map files say about places the game was asked about by hand: water, a set that is off, a vault, and plain ones.
const has = ['mcp/knowledge/data/instances.bin', 'mcp/knowledge/raw/game/types.json', 'mcp/knowledge/raw/game/placements.json'].every(f => fs.existsSync(new URL('../../' + f, import.meta.url)));
test('the map files say where nobody can stand, and in doubt that one can', { skip: !has && 'needs the local map data' }, () => {
  assert.match(impossible({ kind: 'street', pos: [12000, -8000] }), /open water/);
  assert.match(impossible({ kind: 'wilderness', pos: [-9983.6, -2807] }), /off in free play/);
  assert.match(impossible({ kind: 'interior', pos: [-334.6, 1669.6, -11.8] }), /sealed room/);
  assert.equal(impossible({ kind: 'under a bridge', pos: [-77.3, 2411.4] }), null);   // the bank is 30 m off
  assert.equal(impossible({ kind: 'street', pos: [-2548, -3208.3] }), null);
  assert.equal(impossible({ kind: 'roof', pos: [0, 0, 0], near: 'no such model' }), null);
});
