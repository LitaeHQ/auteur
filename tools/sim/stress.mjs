import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Bridge } from '../../mcp/bridge.mjs';
import { diedInside } from '../../mcp/gamefiles.mjs';
import { Engine } from '../../mcp/lang/engine.mjs';
import { Learned } from '../../mcp/lang/learned.mjs';
import { Observed } from '../../mcp/lang/observed.mjs';

export async function stress({ bridge, dir }, host) {
  assert.equal(bridge.hello.simulator,true);
  const status = () => bridge.request('hello');
  const waiting = async n => {
    for (let i=0;i<300;i++) if ((await status()).waiting===n) return;
    assert.equal((await status()).waiting,n);
  };
  const lost = new Bridge();
  await lost.connect();
  const dropped = lost.request('wait',{ms:30000}).catch(e=>e.message);
  const control = bridge.request('wait',{ms:1200});
  const aborts = Array.from({length:64},()=>new AbortController());
  const waits = aborts.map(c=>bridge.request('wait',{ms:30000},{signal:c.signal}).catch(e=>e.message));
  await waiting(66);
  lost.close();
  await dropped;
  await waiting(65);
  const jobs = await host.run('return await Promise.all(Array.from({length:24},(_,i)=>game.every(0,[["GET_CLOCK_HOURS"]],{for:8000,name:"load"+i})))');
  assert.equal(jobs.value?.length,24,jobs.error);
  const t = Date.now();
  await bridge.request('ping');
  assert.ok(Date.now()-t<1000,'new client work starved for a second');
  aborts.forEach(c=>c.abort());
  assert.ok((await Promise.all(waits)).every(x=>x==='cancelled'));
  assert.ok((await control).waited_ms>=1200);
  assert.equal((await host.run('const j=await game.jobs();await game.stopJob();return j.filter(x=>x.name.startsWith("load")&&x.ticks>0).length')).value,24);
  const script = 'return await until.any({never:cond.gone(me)},{timeout:20000})';
  const victim = host.run(script,{requestId:101});
  await host.start('other',script);
  await waiting(2);
  host.cancel(101);
  assert.match((await victim).error,/cancel/i);
  await waiting(1);
  await host.stop('other');
  await waiting(0);
  assert.equal((await host.run(script,{timeoutMs:100})).ok,false);
  await waiting(0);
  const mcp = await import('../mcp-call.mjs');
  try {
    // initialize is id 1. This isolated client sends no other requests first.
    const pending = mcp.call('run',{code:script});
    await waiting(1);
    mcp.cancel(2);
    const result = await pending;
    assert.ok(result.isError && /cancel/i.test(result.content.at(-1).text));
    await waiting(0);
  } finally { mcp.close(); }
  console.log('pass  disconnect, 64 cancelled waits, sibling wait, 24 jobs, script cancellation and timeout');

  const tmp = fs.mkdtempSync(path.join(dir,'evidence-'));
  const note = '2000-01-01 12:00:00 10 # 0 died process 9 stopped inside native ';
  fs.writeFileSync(path.join(tmp,'Auteur.journal'),note+'0x1\n'+note+'0x2 build 2\n'+note+'0x3 build 1\n');
  const notes = diedInside({mods_dir:tmp});
  const learned = new Learned(1);
  learned.file = path.join(tmp,'test.json');
  learned.data = {stopped:{},journalSeen:''};
  assert.deepEqual(learned.takeJournal(notes,String),['0x3']);
  assert.deepEqual(learned.takeJournal(notes,String),[]);
  for (const C of [Observed,Learned]) {
    const file = new C(999).file;
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,JSON.stringify({game_build:2}),{flag:'wx'});
    try { assert.match(new C(999).warning,/ignored/); } finally { fs.unlinkSync(file); }
  }
  const engine = new Engine();
  await engine.hello();
  engine.observed.data = {};
  const verifiedDir = process.env.AUTEUR_DATA;
  process.env.AUTEUR_DATA = tmp;
  try {
    fs.writeFileSync(path.join(tmp,'verified-1.json'),JSON.stringify({format:2,game_build:999,entries:{}}));
    assert.ok(engine.evidence().warnings.some(w=>w.includes('Verification build 999')));
    const {status} = await import('../../mcp/lang/assist.mjs');
    assert.match(await status(engine),/Verification build 999/);
  } finally { process.env.AUTEUR_DATA = verifiedDir; }
  engine.observed.file = path.join(tmp,'measure.json');
  const measure = 'const [v]=await facts.vehicles({limit:1});return await facts.query("vehicle",{where:{id:v.id},measure:true,select:["lengthM"],explain:true})';
  const broad = await engine.run('return await facts.query("vehicle",{where:{seatSlots:[">",1]},explain:true})');
  assert.equal(broad.value.askedTheGame,0);
  assert.ok(broad.value.warnings.some(w=>w.includes('incomplete')));
  const refused = await engine.run('return await facts.vehicles({select:["lengthM"],measure:true})');
  assert.match(refused.error,/one model/);
  const stall = path.join(dir,'stall-models');
  fs.writeFileSync(stall,'');
  try {
    const first = await engine.run(measure);
    assert.equal(first.value?.askedTheGame,1,first.error || JSON.stringify(first.value));
    assert.ok(first.value.warnings.some(w=>w.includes('Game data')));
    assert.equal(first.value.rows[0].lengthM,undefined);
  } finally { fs.unlinkSync(stall); }
  const retry = await engine.run(measure);
  assert.ok(retry.value.rows[0].lengthM>0 && retry.value.askedTheGame===1);
  engine.bridge.close();
  console.log('pass  old journal, wrong builds and retry after temporary model failure');
  fs.writeFileSync(path.join(dir,'stall-drive'),'');
  const drive = await host.run('const car=await spawn.vehicle((await facts.vehicles({where:{type:"car"},limit:1}))[0]);const p=await spawn.bodyguard();const d=await p.drive(car);await me.leave();await car.delete();await p.delete();return d');
  assert.ok(drive.value?.moving && drive.value.retried,drive.error || JSON.stringify(drive.value));
  console.log('pass  stalled driver recovered');
}
