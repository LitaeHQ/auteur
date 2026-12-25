// Real language registration, Engine.run, Ped wrappers and intent journals.
// Only the addon's I/O is scripted; no game, model files or native catalog required.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../../mcp/lang/engine.mjs';
import { GameError } from '../../mcp/bridge.mjs';
import { hex, modelKey } from '../../mcp/natives.mjs';
import { api, checks, install } from '../../mcp/lang/modules/blocking.mjs';
import { RUNNING } from './fake-bridge.mjs';

const {plan,fit} = install({GtaError:Error}).globals.blocking;
const spec = {origin:[10,20,2],headingDeg:90,marks:{
  host:{offset:[-1,0,0],face:'guest'},guest:{from:'host',offset:[2,0,0],face:'host'},
}};
const pre = 'const spec = ' + JSON.stringify(spec) + '; const models = {host:"alpha",guest:"0xAB"}; ';
const take = (body='return true') => pre + 'return await blocking.take(spec,models,async cast=>{'+body+'})';

test('installed help examples and verifier run offline without any game requests', async () => {
  const engine = new Engine();
  engine.hello = async () => { throw new GameError('Offline fixture'); };
  engine.natives.load = () => false;
  for (const {name,example} of api.slice(0,2)) {
    const r = await engine.run(example);
    assert.ok(r.ok,r.error);
    assert.equal(r.calls,0);
    assert.ok(r.invoked.includes(name));
    assert.equal(r.value.state,'planned');
    assert.equal((r.value.plan ?? r.value).visualConfirmed,null);
  }
  for (const {code} of checks) assert.equal((await engine.run(code)).value,true);
});

test('out-of-order chained stage marks and mutual facing use the same local axes at any yaw', () => {
  const marks = {
    c:{from:'b',offset:[0,1,-1],turnDeg:360},
    b:{from:'a',offset:[2,0,1],face:'a'},
    a:{offset:[0,0,0],face:'b'},
  };
  const p = plan({...spec,headingDeg:-270,marks});
  assert.deepEqual(p.marks.c.pos,[9,22,2]);
  assert.equal(p.marks.c.headingDeg,90);
  assert.equal(p.marks.a.headingDeg,0);
  assert.equal(p.marks.b.headingDeg,180);
  assert.ok(Math.abs(p.minGapM-.3)<1e-8);
  assert.equal(p.ok,true);
  const close = plan({...spec,marks,clearanceM:.4});
  assert.equal(close.ok,false);
  assert.ok(Math.abs(close.conflicts[0].shortM-.1)<1e-8);
  assert.equal(close.state,'blocked');
  assert.equal(marks.a.radiusM,undefined);
});

test('world keep-outs stay fixed under yaw, travel is minimized, and no fit returns no executable spec', () => {
  const obstacle = {...spec,keepOut:[{pos:[10,19,300],radiusM:.25}]};
  const r = fit(obstacle,{shifts:[[0,5,0],[0,0,0],[0,1,0]],turnsDeg:[0,90]});
  assert.equal(r.tested,6);
  assert.deepEqual(r.shift,[0,1,0]);
  assert.equal(r.turnDeg,0);
  assert.equal(r.travelM,2);
  assert.equal(plan(r.spec).ok,true);
  assert.deepEqual(r.spec.origin,[9,20,2]);
  const rotate = fit(obstacle,{shifts:[[0,0,0]],turnsDeg:[0,90]});
  assert.equal(rotate.feasible,1);
  assert.equal(rotate.turnDeg,90);
  const fail = fit(obstacle,{shifts:[[0,0,0],[0,0,400]]});
  assert.equal(fail.feasible,0);
  assert.equal(fail.spec,null);
  assert.equal(fail.plan.conflicts[0].keepOut,0);
});

test('preflight rejects ambiguous references, sparse/unbounded data and misspelled constraints', () => {
  const m = {offset:[0,0,0]};
  for (const change of [
    {marks:{a:{...m,from:'b'},b:{...m,from:'a'}}},
    {marks:{a:{...m,face:'b'},b:m}},
    {marks:{a:{...m,face:'b',turnDeg:0},b:{offset:[1,0,0]}}},
    {marks:{a:{...m,from:'unknown'}}},{marks:{constructor:m}},
    {marks:{a:{offset:[0,,0]}}},{marks:{a:{...m,radiusM:0}}},
    {keepOut:new Array(1)},{headingDeg:Infinity},{clearenceM:1},{clearanceM:null},
  ]) assert.throws(()=>plan({...spec,...change}),/blocking/);
  assert.throws(()=>fit(spec,{shifts:Array(17).fill([0,0,0]),turnsDeg:Array(16).fill(0)}),/256/);
});

const engine = new Engine();
let sequence = 0;
function stage() {
  const h = {protocol:4,pid:42,instance:'test'+(++sequence),game_build:18,player:'0x9:0x9',simulator:true};
  const db = new Map(), ops = [], deletes = [];
  const io = {db,ops,deletes,h};
  db.set(h.player,{id:'ped:9',handle:h.player,exists:true,isPlayer:true,dead:false,pos:[0,0,2]});
  const ok = value => ({state:'verified',ok:true,value:structuredClone(value)});
  engine.hello = async () => h;
  engine.bridge = {
    ...RUNNING,
    hello:h,notices:[],noticesTold:0,connect:async()=>{},
    async request(op,o) {
      ops.push(op);
      if (op === 'ledger.list') {
        assert.equal(o.includeGone,true);
        return {entities:structuredClone([...db.values()])};
      }
      if (op === 'spawn.many') {
        assert.equal(o.kind,'ped');
        assert.equal(o.groundSnap && o.hold && o.persistent,true);
        const entities = o.slots.map(({model,pos,heading,tags},slot) => {
          const handle = '0x'+(slot+1)+':0xA';
          const row = {exists:true,slot,id:'ped:'+(slot+1),handle,model:/^0x/.test(model)?model:hex(modelKey(model)),
            pos,headingDeg:heading,tags,groundSnapped:true,groundZ:pos[2]-1,aboveGroundM:1,floating:false,held:true,dead:false,
            kind:'ped',isPlayer:false,source:'direct_spawn',owner:'auteur',attached:false};
          db.set(handle,structuredClone(row));
          return row;
        });
        const r = ok({entities:entities.reverse(),spawned:entities.length});
        io.spawn?.(r);
        return r;
      }
      if (op === 'entity.inspectMany') {
        const entities = o.entities.map(handle => db.get(handle) || {handle,exists:false});
        const r = ok({entities});
        if (entities.length) io.inspect?.(r.value.entities);
        return r;
      }
      if (op === 'entity.delete') {
        assert.equal(o.force,false);
        assert.equal(o.ownedOnly,true);
        deletes.push(o.entity);
        if (!io.lie?.(o.entity)) db.delete(o.entity);
        return ok({deleted:true});
      }
      throw Error('unexpected op ' + op);
    },
  };
  io.run = async code => {
    const r = await engine.run(code);
    assert.ok(r.ok,r.error?.message ?? String(r.error));
    return r.value;
  };
  io.engine = engine;
  return io;
}

const a = '0x1:0xA', b = '0x2:0xA';
const audit = pre + 'return await blocking.check(spec,{host:entity("'+a+'"),guest:entity("'+b+'")})';
test('one frame of actual bearings, wrapped yaw, clearance and missing-role evidence; no writes', async () => {
  const w = stage();
  w.db.set(a,{exists:true,handle:a,pos:[10,19,2],headingDeg:359});
  w.db.set(b,{exists:true,handle:b,pos:[10,21,2],headingDeg:180});
  const first = await w.run(audit);
  assert.equal(first.roles.host.headingErrorDeg,1);
  assert.equal(first.ok,true);
  assert.deepEqual(w.ops,['entity.inspectMany']);
  // Both positions and headings are within tolerance but the actors no longer face each other.
  w.db.get(b).pos[0] += .22;
  const angle = await w.run(audit);
  assert.equal(angle.roles.guest.ok,false);
  assert.ok(angle.roles.guest.faceErrorDeg>5);
  w.db.get(b).pos = [10,20.9,2];
  const gaps = await w.run(audit.replace('blocking.check(spec,','blocking.check({...spec,clearanceM:1.25},'));
  assert.equal(gaps.conflicts.length,1);
  assert.equal(gaps.ok,false);
  w.db.delete(b);
  const gone = await w.run(audit);
  assert.equal(gone.state,'partial');
  assert.equal(gone.roles.host.faceErrorDeg,null);
  assert.equal(gone.roles.guest.ok,false);
  assert.equal(gone.visualConfirmed,null);
  assert.equal(w.ops.every(op=>op==='entity.inspectMany'),true);
});

test('invalid inputs never start a take; numeric aliases cannot play two roles', async () => {
  const w = stage();
  for (const code of [
    take().replace('spec,models','{...spec,clearanceM:2},models'),
    take().replace('spec,models','spec,{host:"alpha"}'),
    take().replace('"0xAB"','"0x0"'),take().replace('async cast=>{return true}','null'),
    audit.replace(b,'0x01:0x0a'),
  ]) assert.equal((await w.engine.run(code)).ok,false);
  assert.deepEqual(w.ops,[]);
});

test('a take binds by slot not response order and cleans only its receipts after the callback', async () => {
  const w = stage();
  const r = await w.run(take('const c = await blocking.check(spec,cast); return {checked:c.ok,host:cast.host.handle,kind:cast.guest.kind}'));
  assert.equal(r.ok,true,r.reason);
  assert.deepEqual(r.result,{checked:true,host:a,kind:'ped'});
  assert.equal(r.state,'completed');
  assert.equal(r.cleanup.ok,true);
  assert.equal(r.undo,null);
  assert.equal(r.visualConfirmed,null);
  assert.equal(w.deletes.length,2);
  assert.deepEqual([...w.db.keys()],[w.h.player]);
  assert.deepEqual(await w.run('return intent.journals()'),[]);
});

test('real motion and camera evidence keep their negative verdict after successful cast cleanup', async () => {
  const rows = `const poses = [0,2,0].map((x,i) => ({startMs:100*i,endMs:100*i,
    poses:{host:{pos:[x,0,0],rotDeg:[0,0,0]}}}));`;
  for (const [state, body] of [
    ['contradicted', rows + 'return continuity.analyse(poses,{always:[{role:"host",metric:"travelM",max:.1}]})'],
    ['not_observed', rows + 'return continuity.analyse(poses,{sequence:[{role:"host",metric:"travelM",min:3}]})'],
    ['inconclusive', `const e = coverage.edit({duration:2,
      boxes:{host:{min:[-.25,-.25,0],max:[.25,.25,2],frame:{pos:[0,0,0],rot:[0,0,0]}}},
      views:[{pos:[0,-5,1],target:[0,0,1],fov:45}], beats:[{at:0,roles:["host"]}]});
      return coverage.audit(e,{clock:{playingMs:1000,endedMs:3000},observation:{state:"partial",frames:[]}})`],
  ]) {
    const w=stage();
    const r=await w.run(take(body));
    assert.equal(r.result.state,state);
    assert.equal(r.result.source,'provided');
    assert.equal(r.ok,false);
    assert.equal(r.state,'failed');
    assert.ok(r.reason.includes(state));
    assert.equal(r.check.ok,true);
    assert.equal(r.visualConfirmed,null);
    assert.equal(r.cleanup.ok,true);
    assert.equal(r.undo,null);
    assert.deepEqual(w.deletes,[a,b]); // fixture returns receipts in reverse slot order
    assert.deepEqual([...w.db.keys()],[w.h.player]);
  }
});

test('only direct check failures veto completion; telemetry may include discarded attempts', async () => {
  for (const result of [{ok:true,state:'contradicted'},{state:'gap'},{state:'outside'},{state:'unavailable'},
    {state:'compared',pick:null},{state:'measured',isolatedGain:false},{state:'measured',backToBaseline:false},
    {semanticVerdict:false},{visualConfirmed:false},{ok:false,motion:{state:'not_observed'}}]) {
    const r=await stage().run(take('return '+JSON.stringify(result)));
    assert.equal(r.ok,false,JSON.stringify(result));
    assert.equal(r.cleanup.ok,true);
  }
  for (const body of ['','return 0','return {speed:0,frame:42}','return {state:"observed",semanticVerdict:null}',
    'return {state:"compared",pick:0}','return {ok:true,previous:{state:"contradicted"}}',
    'return [{state:"partial"},{state:"sampled"}]']) {
    const r=await stage().run(take(body));
    assert.equal(r.state,'completed',body);
    assert.equal(r.visualConfirmed,null);
    assert.equal(r.cleanup.ok,true);
  }
});

test('an inconclusive callback and an uncertain removal are both retained for scoped retry', async () => {
  const w=stage();
  w.lie=handle=>handle===a;
  const r=await w.run(take('return {state:"inconclusive"}'));
  assert.equal(r.ok,false);
  assert.match(r.reason,/inconclusive/);
  assert.equal(r.cleanup.ok,false);
  assert.match(r.cleanup.failed.join(' '),/absence not confirmed/);
  assert.ok(r.undo);
  w.lie=undefined;
  const retry=await w.run('return await intent.undo("'+r.undo+'")');
  assert.equal(retry.ok,true);
  assert.deepEqual(w.deletes,[a,b,a]);
});

test('partial spawn cleans successful slots, skips the callback and does not invent a missing actor', async () => {
  const w = stage();
  w.spawn = r => {
    r.state='partial'; r.value.spawned=1;
    r.value.entities[0]={slot:1,exists:false,error:'not created'};
    w.db.delete(b);
  };
  const r = await w.run(take());
  assert.equal(r.ok,false);
  assert.equal(r.result,undefined);
  assert.deepEqual(w.deletes,[a]);
  assert.equal(r.cleanup.ok,true);
});

test('stale, ambient, mismatched model, wrong nonce and player receipts never authorize removal', async () => {
  for (const change of [
    x => {x.owner='ambient'}, x=>{x.isPlayer=true}, x=>{x.tags=[]}, x=>{x.model='0xAC'},
    x=>{x.source='adopted'}, x=>{x.handle='0x9:0x9'}, null,
  ]) {
    const w=stage();
    if (!change) w.db.set(b,{id:'ped:2',handle:b});
    else w.spawn = r => change(r.value.entities[0],w);
    const r = await w.run(take());
    assert.equal(r.ok,false);
    assert.equal(r.result,undefined);
    assert.deepEqual(w.deletes,[a]);
    assert.equal(r.cleanup.ok,false);
  }
});

test('lost and duplicate receipts cannot be reconstructed by searching the ledger', async () => {
  for (const spawn of [
    () => { throw Error('lost spawn reply'); },
    r => {r.value.entities[0].slot=0},
    r => {r.value.entities[0].id='ped:1'},
  ]) {
    const w=stage();
    w.spawn=spawn;
    const r=await w.run(take());
    assert.equal(r.cleanup.ok,false);
    assert.equal(r.cleanup.uncertain,true);
    assert.deepEqual(w.deletes,[]);
    assert.equal(w.db.size,3);
  }
});

test('ground, readback, nested-take and cue failures all unwind the confirmed cast', async () => {
  for (const mode of ['floating','off-mark','player-entered','missing','nested','throw','false','partial']) {
    const w=stage();
    if (mode==='floating') w.spawn = r=>{r.value.entities[0].floating=true};
    if (mode==='off-mark') w.spawn = ()=>{w.db.get(a).headingDeg=55};
    if (mode==='missing') w.inspect=rows=>{if(rows.length>1) rows.pop()};
    if (mode==='player-entered') w.spawn=()=>{w.db.get(w.h.player).pos=[10,19,2]};
    const body = {nested:'return await blocking.take(spec,models,async()=>true)',throw:'throw Error("bad cue")',
      false:'return false',partial:'return {state:"partial"}'}[mode];
    const r = await w.run(take(body));
    assert.equal(r.ok,false,mode);
    assert.equal(r.cleanup.ok,true,mode);
    assert.deepEqual([...w.db.keys()],[w.h.player]);
    assert.equal(w.ops.filter(op=>op==='spawn.many').length,1);
  }
});

test('identity loss at cleanup refuses the changed actor; retry checks it again without replaying peers', async () => {
  const w=stage();
  w.inspect = rows=>{if(rows.length===1 && rows[0].handle===a) rows[0].id='ped:99'};
  const r=await w.run(take());
  assert.equal(r.ok,false);
  assert.equal(r.cleanup.ok,false);
  assert.deepEqual(w.deletes,[b]);
  assert.ok(r.undo);
  w.inspect=undefined;
  const retry=await w.run('return await intent.undo("'+r.undo+'")');
  assert.equal(retry.ok,true);
  assert.deepEqual(w.deletes,[b,a]);
});

test('a deletion receipt is not enough; uncertain cleanup cannot be retried after a game switch', async () => {
  const w=stage();
  w.lie = handle=>handle===a;
  const r=await w.run(take());
  assert.equal(r.ok,false);
  assert.match(r.cleanup.failed.join(' '),/absence not confirmed/);
  w.h.instance='next';
  const retry=await w.run('return await intent.undo("'+r.undo+'")');
  assert.equal(retry.ok,false);
  assert.equal(w.deletes.length,2);
});

test('copy learns local offsets from one frame and transposes them without retaining live handles', async () => {
  const w = stage();
  w.db.set(a,{exists:true,handle:a,pos:[101.5,50,5],headingDeg:90});
  w.db.set(b,{exists:true,handle:b,pos:[100,52,5.25],headingDeg:270});
  const copy = 'return await blocking.copy({guest:entity("'+b+'"),host:entity("'+a+'")},'+
    '{anchor:"host",radiiM:{guest:.6},clearanceM:.25})';
  const r = await w.run(copy);
  assert.equal(r.state,'measured');
  assert.equal(r.plan.ok,true);
  assert.equal(JSON.stringify(r.spec).includes('0x'),false);
  assert.deepEqual(r.spec.marks.guest,{offset:[2,1.5,.25],turnDeg:180,radiusM:.6});
  const moved = plan({...r.spec,origin:[0,0,0],headingDeg:0});
  assert.deepEqual(moved.marks.guest.pos,[2,1.5,.25]);
  assert.equal(moved.marks.guest.headingDeg,180);
  assert.deepEqual(w.ops,['entity.inspectMany']);
  w.db.get(b).pos[0]=NaN;
  const broken = await w.run(copy);
  assert.equal(broken.state,'partial');
  assert.equal(broken.spec,null);
  assert.match(broken.problems[0],/guest/);
});

test('refuse remote, player-overlapping or unobservable stage conditions before any spawn', async () => {
  for (const pos of [[10,19,2],[500,0,0],null]) {
    const w=stage();
    w.db.get(w.h.player).pos=pos;
    assert.equal((await w.engine.run(take())).ok,false);
    // Engine.run may independently issue entity.find for its failure report.
    assert.deepEqual(w.ops.filter(op => op !== 'entity.find'),['ledger.list','entity.inspectMany']);
  }
});

test('a session change after the spawn cannot authorize a cue or stale cleanup', async () => {
  const w=stage();
  w.spawn=()=>{w.engine.bridge.hello={...w.h,instance:'new'}};
  const r=await w.run(take());
  assert.equal(r.ok,false);
  assert.equal(r.result,undefined);
  assert.equal(r.cleanup.ok,false);
  assert.equal(r.cleanup.uncertain,true);
  assert.deepEqual(w.deletes,[]);
});
