// JSON lines agent protocol: one prompt at a time. Only mcp-call talks to the
// agent's server. The grader has a separate connection for setup and readback.
import fs from 'node:fs';
import { createInterface } from 'node:readline';
import { isDeepStrictEqual as same } from 'node:util';
import tasks from './bench/cases.mjs';
import { startSim } from './sim/session.mjs';
const arg=process.argv[2];
const interactive=arg==='--agent';
const plans=arg==='--plans' ? JSON.parse(fs.readFileSync(process.argv[3])) : null;
const input=interactive ? createInterface({input:process.stdin})[Symbol.asyncIterator]() : null;
const report=[];
const send=x=>console.log(JSON.stringify(x));
process.env.AUTEUR_BENCH='1';
const sim=await startSim();
const build=sim.bridge.hello.game_build;
const {call,close}=await import('./mcp-call.mjs');
const {LanguageHost}=await import('../mcp/lang/host.mjs');
const host=new LanguageHost();
async function run(code) {
  const r=await host.run(code);
  if (!r.ok) throw Error(r.error);
  return r.value;
}
const snapshot=()=>run(`const t=await game.clock();
return {position:await me.pos(), health:await me.health(), seat:await me.seat(),vehicle:(await me.vehicle())?.handle??null,
hour:t.hours,minute:t.minutes,jobs:(await game.jobs()).filter(j=>j.state==="running").map(j=>j.name),
spawns:(await spawn.recent()).map(e=>e.handle),inventory:await me.weapons()}`);
try {
  for (const seated of [false,true]) {
    const start=seated?'driver':'foot';
    await run('await me.leave();'+(seated?'await spawn.vehicle((await facts.vehicles({where:{type:"car"},limit:1}))[0]);':''));
    for (const [i,t] of tasks.entries()) {
      await run('await game.setClock('+(seated?21:8)+',15);await me.teleport('+(seated?'[90,140,10]':'[-120,25,5]')+',{exact:true});'+
        (seated?'if(await me.seat()!==-1)await me.enter((await spawn.recent())[0],-1);':''));
      const before=await snapshot();
      if (before.seat!==(seated?-1:null)) throw Error('Start state lost');
      if (interactive) send({id:i+1,prompt:t.prompt});
      const actions=plans ? structuredClone(plans[i]) : [{tool:'run',args:{code:t.code}}];
      let value,requests=0,tools=[],error;
      for (;;) {
        const a=interactive ? JSON.parse((await input.next()).value) : actions.shift();
        if (!a || a.done) break;
        if (!['help','find','run'].includes(a.tool)||a.args.background) throw Error('Use help, find or foreground run');
        const r=await call(a.tool,a.args);
        const text=r.content.map(c=>c.text).join('\n');
        tools.push(a.tool);
        requests+=r._meta?.requests ?? Number(/(\d+) request\(s\)/.exec(text)?.[1]||0);
        if (interactive) send({result:text});
        if (a.tool==='run') {
          error=r.isError || /[1-9]\d* FAILED/.test(text);
          try { value=JSON.parse(/(?:^|\n)=> ([^\n]*)/.exec(text)[1]); } catch { value=undefined; }
          if (error && !interactive) console.error(i+1,text.slice(0,240));
        }
      }
      const after=await snapshot();
      const effects=t.forbid.filter(k=>!same(before[k],after[k]));
      const correct=!error && !!t.check(before,after,value);
      const row={id:i+1,start,tools,requests,correct,effects};
      report.push(row);
      if (!interactive) send(row);
    }
  }
} finally { close(); await sim.stop(); }
const summary={build,cases:report.length,
  correct:report.filter(r=>r.correct).length,unintended:report.filter(r=>r.effects.length).length,
  calls:report.reduce((s,r)=>s+r.tools.length,0),requests:report.reduce((s,r)=>s+r.requests,0)};
if (process.argv[4]) fs.writeFileSync(process.argv[4],JSON.stringify({summary,report},null,1)+'\n');
send(summary);
process.exit(summary.correct===summary.cases && !summary.unintended ? 0:1);
