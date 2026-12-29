// Real MCP stdio for offline refusals and planning. Real language/native decoder
// for a synthetic readback, NOT the Windows simulator or the game.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

const signatures = [
  ['PLAYER_PED_ID', [], 'entity'],
  ['GET_ENTITY_MODEL', ['entity'], 'uint'],
  ['GET_MODEL_DIMENSIONS', ['uint','any','any'], null],
  ['GET_ENTITY_COORDS', ['entity','bool'], 'vector3'],
  ['GET_ENTITY_ROTATION', ['entity','int'], 'vector3'],
  ['GET_ENTITY_TYPE', ['entity'], 'int'],
  ['DOES_ENTITY_EXIST', ['entity'], 'bool'],
  ['IS_ENTITY_DEAD', ['entity'], 'bool'],
  ['GET_VEHICLE_PED_IS_USING', ['entity','bool'], 'entity'],
];
const natives = Object.fromEntries(signatures.map(([name,params,ret],i) =>
  [name,{id:'0x'+(i+1).toString(16),params,ret}]));
const names = new Map(Object.entries(natives).map(([name,n])=>[n.id,name]));

const ok = value => ({state:'verified',ok:true,value});
const player = { handle:'0x1:0xA', kind:'ped', exists:true, isPlayer:true, dead:false, pos:[0,0,2] };
const baseline = { handle:'0x2:0xA', id:'obj:8', kind:'object', exists:true, source:'adopted', owner:'user',
  attached:false, model:'0x1', pos:[7,7,2], tags:[] };
const hello = {protocol:4, pid:17, instance:'bounds-fixture', game_build:1, simulator:true, player:player.handle};
const plan = {
  origin:[12,0,2],
  props:{
    panel:{model:'0x1',offset:[0,0,0],radiusM:2},
    twin:{model:'0x1',offset:[0,5,0],radiusM:2},
  },
  beats:[{poses:{panel:{offset:[2,0,0],yawDeg:45},twin:{offset:[0,5,0]}}}],
};
const toBuffer = p => { const b=Buffer.alloc(32); p.forEach((v,i)=>b.writeFloatLE(v,4*i)); return b; };
const hex = b => '0x'+b.readBigUInt64LE().toString(16);
const vectorCells = v => { const b=toBuffer(v); return [hex(b),hex(b.subarray(8))]; };

function peer() {
  const objs = new Map([[baseline.handle,structuredClone(baseline)],[player.handle,structuredClone(player)]]);
  const ops=[];
  const request = ({op,...o}) => {
    ops.push(op);
    if (op === 'hello') return hello;
    if (op === 'camera.status') return ok({active:false,exists:false,rendering:false,leaseHeld:false,ownedCamCount:0});
    if (op === 'job.list') return {jobs:[]};
    if (op === 'ledger.list') return {entities:[objs.get(baseline.handle)]};
    if (op === 'entity.inspectMany') return ok({entities:o.entities.map(h=>objs.get(h) ?? {exists:false,handle:h})});
    if (op === 'spawn.many') {
      assert.deepEqual([o.kind,o.persistent,o.groundSnap], ['object',true,false]);
      const rows = o.slots.map(({model,pos,tags},slot) => {
        assert.equal(model,'0x1');
        const handle = '0x'+(slot+3)+':0xA';
        const row = {...baseline,slot,handle,model,pos,tags,id:'obj:'+(slot+9),owner:'auteur',source:'direct_spawn'};
        objs.set(handle,row);
        return row;
      });
      return ok({entities:rows.reverse(),spawned:rows.length});
    }
    if (op === 'entity.appearance') {
      assert.deepEqual([o.collision,o.frozen],[false,true]);
      assert.equal(objs.get(o.entity)?.owner,'auteur');
      return {...ok({entity:o.entity,kind:'object',settings:{collision:{confirmed:true,read:false}}}),state:'partial'};
    }
    if (op === 'entity.delete') {
      assert.equal(objs.get(o.entity)?.owner,'auteur');
      assert.deepEqual([o.ownedOnly,o.force],[true,false]);
      objs.delete(o.entity);
      return ok({deleted:true});
    }
    if (op === 'batch') return {results:o.steps.map(({id,args},i) => {
      // The fresh-player preflight encodes "$1" as the two result cells of
      // the first PLAYER_PED_ID step. Keep that dependency, not a prior pose.
      let handle = args.slice(0,2).join(':');
      if (handle === '$0.0:$0.1') {
        assert.ok(i > 0 && names.get(o.steps[0].id) === 'PLAYER_PED_ID');
        handle = player.handle;
      }
      const row = objs.get(handle);
      const cells = c => ({ok:true,result:{cells:c}});
      switch (names.get(id)) {
      case 'PLAYER_PED_ID': return cells(['0x1','0xA']);
      case 'GET_ENTITY_MODEL': return cells([row.model,0]);
      // For key 1, tools/sim/sim.cpp reports w=1.7 m, l=3.5 m, h=1.2 m.
      // Replicate that oversized answer, not invented small-object bounds.
      case 'GET_MODEL_DIMENSIONS':
        return {ok:true,result:{cells:[0,0],bufs:[[-0.85,-1.75,0],[0.85,1.75,1.2]].map(p=>toBuffer(p).toString('hex'))}};
      case 'GET_ENTITY_COORDS': return cells(vectorCells(row.pos));
      case 'GET_ENTITY_ROTATION': return cells([0,0]);
      case 'GET_ENTITY_TYPE': return cells([3,0]);
      case 'IS_ENTITY_DEAD':
        assert.equal(row.handle,player.handle);
        return cells([0,0]);
      case 'GET_VEHICLE_PED_IS_USING':
        assert.equal(row.handle,player.handle);
        return cells([0,0]);
      case 'DOES_ENTITY_EXIST': return cells([row.exists ? 1 : 0,0]);
      default: throw Error('Unexpected native ID: '+id);
      }
    })};
    throw Error('Unexpected bridge op: '+op);
  };
  return {request,ops,objs};
}

async function setup(t) {
  const temp=await fs.mkdtemp(join(tmpdir(),'auteur-stage-gap-'));
  const name='auteur-stage-gap-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(temp,'missing-bridge');
  process.env.AUTEUR_DATA=join(temp,'data');
  process.env.AUTEUR_NATIVES=join(temp,'synthetic-natives.json');
  process.env.AUTEUR_BENCH='1';
  await fs.writeFile(process.env.AUTEUR_NATIVES,JSON.stringify({natives}));
  t.after(()=>fs.rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
}

test('real language rejects oversized model readback before motion and only removes trial-owned receipts', async t => {
  await setup(t);
  const {Engine}=await import('../../mcp/lang/engine.mjs');
  const p=peer(), engine=new Engine();
  engine.bridge.hello=hello;
  engine.bridge.connect=async()=>{};
  engine.bridge.request=async (op,o,opts)=>{
    opts?.onSend?.(null);
    return p.request({op,...o});
  };
  const r=await engine.run('return await stage.motionTake('+JSON.stringify(plan)+',{confirmClearStage:true})');
  assert.equal(r.ok,true,r.error);
  assert.ok(r.calls>0);
  const outcome=r.value;
  assert.equal(outcome.ok,false);
  assert.equal(outcome.state,'failed');
  assert.equal(outcome.source,'simulator'); // inherited from the fixture hello
  assert.match(outcome.reason,/declared prop radius does not cover the model box for (?:panel|twin)/);
  assert.deepEqual(outcome.beats,[]);
  assert.equal(outcome.timeline,undefined);
  assert.equal(outcome.visualConfirmed,null);
  const {removed,...cleanup}=outcome.cleanup;
  assert.deepEqual(removed.sort(),['obj:10','obj:9']);
  assert.deepEqual(cleanup,{ok:true,status:'checked',uncertain:[],cameraIdle:true});
  assert.equal(p.ops.some(o=>o.startsWith('timeline.')),false);
  assert.equal(p.ops.filter(x=>x==='entity.delete').length,2);
  assert.deepEqual([...p.objs.values()],[baseline,player]);
});

test('real MCP can turn and transplant the score, not run it without an identified addon', {timeout:300000}, async t=>{
  await setup(t);
  const {call,close}=await import('../mcp-call.mjs');
  const invoke=async (code, error=false)=>{
    const r=await call('run',{code});
    const text=r.content[0]?.text;
    assert.equal(!!r.isError,error,text);
    assert.equal(r._meta.requests,0,text);
    return text;
  };
  const spec=JSON.stringify(plan);
  try {
    assert.match(await invoke('return await stage.motionTake('+spec+')',true),/confirmClearStage/);
    assert.match(await invoke('return await stage.motionTake('+spec+',{confirmClearStage:true})',true),/identified addon/);
    const out=await invoke('const p=stage.motionPlan({...'+spec+',origin:[30,40,2],headingDeg:90});'+
      'return [p.start.panel.pos,p.moves[0].poses.panel.pos,p.moves[0].poses.panel.yawDeg,'+
      'p.start.twin.pos,p.moves[0].poses.twin.pos,p.executed,p.visualConfirmed]');
    assert.match(out,/=> \[\[30,40,2\],\[30,42,2\],135,\[25,40,2\],\[25,40,2\],false,null\]/);
  } finally { close(); }
});
