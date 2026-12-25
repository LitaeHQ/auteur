// Every weather a cue asks for is one this build has. "sunny" and "fog" once asked for names of an older game, which
// game.weather refuses, so both cues threw.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BASE_WEATHER } from '../../mcp/lang/modules/scene_state.mjs';

test('the cues ask for weathers the game has', () => {
  const source = fs.readFileSync(new URL('../../mcp/lang/modules/cues.mjs', import.meta.url), 'utf8');
  const cues = Object.fromEntries([...source.matchAll(/(\w+): weather\('([^']+)'\)/g)].map(m => [m[1], m[2]]));
  assert.deepEqual(Object.keys(cues).sort(), ['fog', 'rain', 'storm', 'sunny']);
  for (const [cue, name] of Object.entries(cues)) assert.ok(BASE_WEATHER.includes(name), `cue "${cue}" asks for ${name}`);
});
