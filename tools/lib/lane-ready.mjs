// For game.ps1: is the player in the world of the game on AUTEUR_PIPE?   node tools/lib/lane-ready.mjs <that lane's mods folder> [--silent]
// Exit code 0 yes, 1 not yet, 3 the addon that answers was loaded from another folder, 4 --silent and it can be heard.
import path from 'node:path';
import { Bridge } from '../../mcp/bridge.mjs';
import { LanguageHost } from '../../mcp/lang/host.mjs';

const normal = p => path.resolve(p).toLowerCase();
const bridge = new Bridge();
let code = 1;
try {
  await bridge.connect();
  const { mods_dir } = bridge.hello;
  if (normal(mods_dir) !== normal(process.argv[2])) { console.log(`the addon was loaded from ${mods_dir}, not from the lane's own folder`); code = 3; }
  else {
    const r = await new LanguageHost().run('return (await me.exists()) && (await me.pos()).some(v => Math.abs(v) > 1)', { timeoutMs: 5000 });
    if (r.ok && r.value === true) code = 0;
    if (!code && process.argv.includes('--silent')) {
      const s = await new LanguageHost().run('return await sound.output()', { timeoutMs: 5000 });
      if (!s.ok || (s.value.silent ?? s.value.value?.silent) !== true) { console.log('the game is not silent: ' + JSON.stringify(s.value ?? s.error)); code = 4; }
    }
  }
} catch { /* not up yet */ }
process.exit(code);
