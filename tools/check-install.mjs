// What is wrong with this install, and the next step for each thing. Changes nothing.
//   node tools/check-install.mjs          ends with 1 when something is wrong
// tools/sync.ps1 runs it at its end; an agent has the same as setup.check().
import { tooOld } from '../mcp/node_version.mjs';

const old = tooOld();
if (old) { console.log(old); process.exit(1); }
const { Bridge } = await import('../mcp/bridge.mjs'), { checkInstall } = await import('../mcp/install_check.mjs');
const bridge = new Bridge();
bridge.absent = true;  // one look: nobody waits for a game here
let hello = null, reached = null;
try { await bridge.connect(); hello = bridge.hello; } catch (e) { reached = e; }
const r = checkInstall({ hello, reached });
for (const [i, p] of r.problems.entries()) console.log(`${i + 1}. ${p.what}\n   Next: ${p.next}`);
if (r.ok) console.log(`Nothing is wrong with this install.${hello ? ' The game answers.' : ' Start the game, and your agent can begin.'}`);
if (!process.argv.includes('--brief')) {
  for (const p of r.optional) console.log(`(optional) ${p.what}\n   ${p.next}`);
  console.log(`Looked at and right: ${r.fine.join('; ')}.`);
}
bridge.close();
process.exitCode = r.ok ? 0 : 1;
