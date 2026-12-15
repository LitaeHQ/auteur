// Runs every written recipe against the simulator, from two starts (on foot in the morning, driving at night).
// A recipe marked "needs": "game" is counted and left out: the simulator cannot do what it asks.
import fs from 'node:fs';
import { startSim } from './sim/session.mjs';
const sim = await startSim();
const {LanguageHost} = await import('../mcp/lang/host.mjs');
const host = new LanguageHost();
const dir = new URL('../mcp/guide/recipes/',import.meta.url);
const all = fs.readdirSync(dir).filter(f=>f.endsWith('.json')).map(file=>[file,JSON.parse(fs.readFileSync(new URL(file,dir)))]);
const examples = all.filter(([,r])=>r.needs!=='game').map(([file,r])=>[file,r.use]);
const gameOnly = all.filter(([,r])=>r.needs==='game').map(([file])=>file);
let failed=0;
try {
  for (const seated of [false,true]) for (const [file,code] of examples) {
    const setup = await host.run('await game.stopJob(); await me.leave(); await game.setClock('+(seated?21:8)+');'+
      (seated?'await spawn.vehicle((await facts.vehicles({where:{type:"car"},limit:1}))[0]);':'')+'return await me.seat()');
    if (!setup.ok || setup.value!==(seated?-1:null)) throw Error(setup.error || 'Wrong starting seat');
    const r=await host.run(code,{timeoutMs:30000});
    const ok=r.ok && r.checks.every(c=>c.ok) && !r.value?.notListed?.length;
    if (!ok) { failed++; console.error('FAIL',file,seated,r.error||r.checks); }
  }
  console.log(examples.length+' examples x 2 starts, '+failed+' replay failures'+(gameOnly.length?'; need the game, not replayed: '+gameOnly.join(', '):''));
} finally { await sim.stop(); }
process.exit(failed?1:0);
