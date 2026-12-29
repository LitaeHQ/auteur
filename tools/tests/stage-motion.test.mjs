import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { Engine } from '../../mcp/lang/engine.mjs';
import { install } from '../../mcp/lang/modules/stage_motion.mjs';
import { hex, modelKey } from '../../mcp/natives.mjs';
import { RUNNING } from './fake-bridge.mjs';

const clear={confirmClearStage:true};
const player='0xAA:0xA';
const spectator='0xBB:0xB';
const spec={origin:[10,0,2],props:{
  panel:{model:'mint_am_junction_box',offset:[0,0,0],radiusM:1,yawDeg:0},
  control:{model:'mint_am_junction_box',offset:[0,3,0],radiusM:1,yawDeg:0},
},beats:[
  {poses:{panel:{offset:[2,0,0],yawDeg:45},control:{offset:[0,3,0]}}},
  {poses:{panel:{offset:[2,0,1],yawDeg:-45},control:{offset:[0,3,0]}}},
]};
const {motionPlan}=install({GtaError:Error}).globals.stage;

test('rotate a reusable score without changing the model or the untouched control',()=>{
  const a=motionPlan(spec), b=motionPlan({...spec,headingDeg:90});
  assert.equal(a.executed,false);
  assert.equal(b.visualConfirmed,null);
  assert.deepEqual(a.moves[0].poses.panel,{pos:[12,0,2],yawDeg:45});
  assert.deepEqual(b.moves[0].poses.panel,{pos:[10,2,2],yawDeg:135});
  assert.deepEqual(b.moves[1].poses.control,b.start.control);
  assert.ok(a.moves[1].untilS<a.duration);
});

test('reject intersecting paths between clear endpoints and malformed or unbounded scores',()=>{
  const collision=motionPlan({...spec,beats:[{poses:{
    panel:{offset:[0,3,0]},control:{offset:[0,0,0]},
  }}]});
  assert.equal(collision.state,'blocked');
  assert.equal(collision.tracks,null);
  assert.equal(collision.conflicts[0].against,'control');
  assert.equal(motionPlan({...spec,keepOut:[{pos:[11,0,20],radiusM:.25}]}).state,'blocked');
  for(const delta of [
    {props:{...spec.props,me:{ ...spec.props.panel,handle:player }}},
    {beats:Array(8).fill(spec.beats[0])},
    {beats:[,]},
    {beats:[{poses:{...spec.beats[0].poses,panel:{...spec.beats[0].poses.panel,yawDeg:null}}}]},
    {headingDeg:Infinity},
    {keepOut:[{pos:[10,1,0],radiusM:0}]},
    {beats:[{...spec.beats[0],holdS:.3}]},
  ]) assert.throws(()=>motionPlan({...spec,...delta}),/stage motion/);
  const turn=motionPlan({...spec,headingDeg:350});
  assert.deepEqual(turn.tracks.panel.map(k=>k.rot[2]),[350,395,395,305,305]);
});

function rig(change={}) {
  class Entity { constructor(handle){this.handle=handle;} }
  const h={protocol:4,pid:42,game_build:1794606036,instance:'fresh',simulator:change.simulator ?? true};
  const known={id:'obj:99',handle:spectator,exists:true,kind:'object',owner:'ambient',pos:[9,9,9],attached:false};
  const state={time:0,id:'timeline-2',ops:[],rows:new Map([
    [player,{id:'ped:1',handle:player,exists:true,isPlayer:true,kind:'ped',dead:false,pos:[0,0,2]}],
    [spectator,structuredClone(known)],
  ])};
  const verified=(value,target)=>({ok:true,state:'verified',value,...(target?{target}:{})});
  const ctx={GtaError:Error,Entity,E:{bridge:{hello:h,connect:async()=>{}}},s:{h,player},globals:{
    spatial:{box:async()=>({kind:'object',min:[-.25,-.25,-.25],max:[.25,.25,.25]})}
  }};
  function timeline(playback='playing') {
    return verified({id:state.id,playback,seconds:state.time,ok:true,holding:false,clock:{playingMs:100},
      tracks:state.tracks.map(({name})=>({name,kind:'entity',failed:false,writes:2,effect:{measured:true,held:true}}))},state.id);
  }
  ctx.sleep=async ms=>{state.time+=ms/1000;};
  ctx.req=async (op,o)=>{
    state.ops.push([op,structuredClone(o)]);
    if(op==='camera.status') return verified({active:false,exists:false,rendering:false,leaseHeld:false,ownedCamCount:0});
    if(op==='job.list') return {jobs:[]};
    if(op==='ledger.list') return {entities:[...state.rows.values()].map(x=>structuredClone(x))};
    if(op==='entity.inspectMany') {
      const rows=o.entities.map(handle=>structuredClone(state.rows.get(handle) || {handle,exists:false}));
      if(state.tracks && !state.stopped && change.replaceOwned) {
        rows[0].source='adopted';
        state.rows.get(rows[0].handle).source='adopted';
      }
      return verified({entities:rows});
    }
    if(op==='spawn.many') {
      assert.equal(o.kind,'object');
      const rows=o.slots.map(({model,pos,heading,tags},slot)=>{
        const id='obj:'+(slot+12), handle='0x'+(slot+1)+':0xA';
        const row={slot,id,handle,exists:true,kind:'object',owner:'auteur',source:'direct_spawn',
          model:hex(modelKey(model)),tags,pos,heading,attached:false};
        state.rows.set(handle,structuredClone(row));
        return row;
      });
      if(change.forgery) rows[0]={...rows[0],id:known.id,handle:known.handle};
      return verified({spawned:2,entities:rows.reverse()});
    }
    if(op==='entity.appearance') {
      assert.equal(o.collision,false);
      assert.equal(o.frozen,true);
      state.rows.get(o.entity).disabled=true;
      return {...verified({entity:o.entity,kind:'object',settings:{collision:{confirmed:true,read:false},frozen:{confirmed:null}}}),state:'partial'};
    }
    if(op==='timeline.start') {
      assert.equal(o.loop || o.hold,false);
      assert.equal(o.tracks.length,2);
      assert.equal(o.tracks.every(t=>t.kind==='entity' && t.entity!==player && t.entity!==spectator),true);
      state.tracks=o.tracks;
      state.time=0;
      if(change.lostStart) throw Error('reply disappeared after accepting');
      return timeline();
    }
    if(op==='timeline.control') {
      assert.equal(o.timelineId,state.id);
      if(o.action==='status') {
        if(change.jump) state.time=1.8;
        return timeline();
      }
      assert.equal(o.action,'stop');
      if(change.lostStop) throw Error('stop readback unavailable');
      state.stopped=true;
      state.stoppedAt=state.time;
      return timeline('stopped');
    }
    if(op==='entity.delete') {
      assert.equal(o.ownedOnly,true);
      assert.equal(o.force,false);
      assert.notEqual(o.entity,spectator);
      assert.notEqual(o.entity,player);
      if(!change.lieDeletion) state.rows.delete(o.entity);
      return verified({deleted:true});
    }
    throw Error('unexpected '+op);
  };
  ctx.calls=async xs=>{
    const active=state.tracks && !state.stopped;
    const was=state.time;
    if(active) state.time+=.044;
    return xs.map(({name,args})=>{
      if(name==='PLAYER_PED_ID') return new Entity(player);
      const h=args[0]==='$1'?player:args[0].handle,r=state.rows.get(h), tr=active&&state.tracks.find(t=>t.entity===h);
      const k=tr && tr.keys.findLast(k=>k.at<=was);
      if(name==='DOES_ENTITY_EXIST') return !!r;
      if(name==='IS_ENTITY_DEAD') return r.dead;
      if(name==='GET_VEHICLE_PED_IS_USING') return null;
      if(name==='GET_ENTITY_MODEL') return r.model;
      if(name==='GET_ENTITY_COLLISION_DISABLED') return r.disabled;
      if(name==='GET_ENTITY_COORDS') return k?[k.x,k.y,k.z]:r.pos.map((v,i)=>v+(state.stopped && change.restoreMiss && i===0 ? .12 : 0));
      if(name==='GET_ENTITY_ROTATION') {
        const d= k && !change.dropRotation ? k.yaw : r.heading;
        return [0,0,ctx.s.h.simulator ? d : d*Math.PI/180];
      }
      throw Error('unexpected read '+name);
    });
  };
  return {...install(ctx).globals.stage,state,known};
}

test('synthetic takes verify independent XYZ and yaw at two orientations, and stop then delete only their own receipts',async()=>{
  for (const [headingDeg,simulator] of [[0,true],[90,false]]) {
    const w=rig({simulator});
    const result=await w.motionTake({...spec,headingDeg},clear);
    assert.equal(result.ok,true,JSON.stringify(result));
    assert.equal(result.source,simulator?'simulator':'game');
    assert.equal(result.visualConfirmed,null);
    assert.deepEqual(result.beats[0].poses.panel.pos,headingDeg?[10,2,2]:[12,0,2]);
    assert.deepEqual(result.beats[0].poses.control.pos,result.plan.start.control.pos);
    assert.equal(result.beats[0].poses.panel.yawErrorDeg,0);
    assert.deepEqual(w.state.rows.get(spectator),w.known);
    assert.deepEqual(new Set(result.cleanup.removed),new Set(['obj:12','obj:13']));
    assert.equal(result.cleanup.baselineRestored,true);
    assert.ok(w.state.stoppedAt>=result.plan.moves.at(-1).untilS-.001,'the last pose is held to its end: stopped at '+w.state.stoppedAt);
    const stop=w.state.ops.findIndex(([op,o])=>op==='timeline.control'&&o.action==='stop');
    assert.ok(stop<w.state.ops.findIndex(([op])=>op==='entity.delete'));
    assert.equal(w.state.ops.some(([op])=>op==='camera.release'||op==='job.stop'),false);
  }
});

test('faked turn evidence, stale identities, missed windows and incomplete cleanup cannot pass',async()=>{
  for(const [mod,pattern] of [
    [{dropRotation:true},/measured pose/],
    [{forgery:true},/spawn receipts/],
    [{replaceOwned:true},/changed|attached/],
    [{jump:true},/missed the pose window/],
    [{restoreMiss:true},/not restored/],
    [{lieDeletion:true},/cleanup/],
  ]) {
    const w=rig(mod), r=await w.motionTake(spec,clear);
    assert.equal(r.ok,false);
    assert.match(r.reason,pattern);
    assert.deepEqual(w.state.rows.get(spectator),w.known);
    if(mod.dropRotation) {
      assert.equal(r.beats[0].poses.panel.posErrorM,0);
      assert.equal(r.beats[0].poses.panel.yawErrorDeg,45);
      assert.equal(r.cleanup.ok,true);
    }
    if(mod.forgery) assert.equal(w.state.ops.some(([op])=>op==='timeline.start'),false);
    if(mod.restoreMiss || mod.lieDeletion) assert.equal(r.cleanup.ok,false);
  }
});

test('no effect without explicit stage clearance; unknown start or stop does not target unknown resources',async()=>{
  const w=rig();
  await assert.rejects(()=>w.motionTake(spec),/confirmClearStage/);
  assert.deepEqual(w.state.ops,[]);
  for(const change of [{lostStart:true},{lostStop:true}]) {
    const b=rig(change), r=await b.motionTake(spec,clear);
    assert.equal(r.cleanup.ok,false);
    assert.equal(b.state.ops.some(([op])=>op==='entity.delete'),false);
    if (change.lostStart) assert.equal(b.state.ops.some(([op])=>op==='timeline.control'),false);
    assert.deepEqual(b.state.rows.get(spectator),b.known);
    await assert.rejects(()=>b.motionTake(spec,clear),/unresolved cleanup/);
  }
});

// Use the actual lazy player cache, language VM, native encoder/decoder and request path.
async function clearanceInEngine({current=player, pos=[0,0,2], car=false, dead=false}={}) {
  const ops=[], batches=[];
  const h={protocol:4,pid:42,game_build:1794606036,instance:'real-host-fixture',simulator:false,player};
  const old={id:'ped:1',handle:player,exists:true,isPlayer:true,kind:'ped',dead:false,pos:[0,0,2]};
  const verified=value=>({ok:true,state:'verified',value});
  const engine=new Engine();
  const defs=[
    ['PLAYER_PED_ID',[],'entity'],
    ['DOES_ENTITY_EXIST',['entity'],'bool'],
    ['IS_ENTITY_DEAD',['entity'],'bool'],
    ['GET_VEHICLE_PED_IS_USING',['entity','bool'],'entity'],
    ['GET_ENTITY_COORDS',['entity','bool'],'vector3'],
  ].map(([name,params,ret],i)=>({name,params,ret,id:hex(i+1),cells:params.reduce((n,x)=>n+(x==='entity'?2:1),0)}));
  engine.natives.load=()=>true;
  engine.natives.build=h.game_build;
  engine.natives.list=defs;
  engine.natives.byName=new Map(defs.map(x=>[x.name,x]));
  engine.observed={build:String(h.game_build)};
  const nothing=()=>{};
  engine.learned={takeJournal:()=>[],takeEndings:()=>[],endings:nothing,isStopped:nothing,ran:nothing};
  const pack=v=>{
    const f=Buffer.alloc(16);
    v.forEach((x,i)=>f.writeFloatLE(x,4*i));
    return [hex(f.readBigUInt64LE()),hex(f.readBigUInt64LE(8))];
  };
  engine.bridge={...RUNNING,hello:h,notices:[],noticesTold:0,connect:async()=>{},
    async request(op,o) {
      ops.push(op);
      if(op==='camera.status') return verified({active:false,exists:false,rendering:false,leaseHeld:false,ownedCamCount:0});
      if(op==='job.list') return {jobs:[]};
      if(op==='ledger.list') return {entities:[old]};
      if(op==='entity.inspectMany') return verified({entities:o.entities.map(()=>structuredClone(old))});
      if(op==='spawn.many') return {ok:false,state:'failed',reason:'fixture reached spawn boundary',
        value:{spawned:0,entities:o.slots.map((_,slot)=>({slot,exists:false,error:'fixture does not spawn'}))}};
      if(op==='batch'){
        batches.push(o.steps);
        return {results:o.steps.map(step=>{
          const name=engine.natives.byId(step.id).name;
          if(name!=='PLAYER_PED_ID') assert.deepEqual(step.args.slice(0,2),['$0.0','$0.1']);
          const cells={
            PLAYER_PED_ID:current?.split(':')??['0x0','0x0'], DOES_ENTITY_EXIST:[current?'0x1':'0x0'],
            IS_ENTITY_DEAD:[dead?'0x1':'0x0'], GET_VEHICLE_PED_IS_USING:car?['0xF','0x1']:['0x0','0x0'],
            GET_ENTITY_COORDS:pack(pos),
          }[name];
          return {ok:true,result:{cells}};
        })};
      }
      throw Error('unanticipated bridge read '+op);
    },
  };
  assert.equal((await engine.run('return 1')).ok,true);
  assert.equal(engine.playerHandle,player);
  const code='return await stage.motionTake('+JSON.stringify(spec)+', {confirmClearStage:true})';
  assert.doesNotMatch(code,/\bme\b|player/i);  // the engine will not trigger its textual refresh hint
  const result=await engine.run(code);
  assert.equal(result.ok,true,JSON.stringify(result.error));
  return {r:result.value,ops,batches};
}

test('Engine.run refuses a stale player cache and current unsafe poses before the first spawn',async()=>{
  for(const [fixture,reason] of [
    [{current:'0xCC:0xC',pos:[10,0,2]},/player identity/],
    [{current:null},/player identity/],
    [{pos:[10,0,2]},/entire stage at least/],
    [{pos:[-16,0,2]},/within 25 m/],
    [{car:true},/on foot/],
    [{dead:true},/on foot/],
    [{pos:[NaN,0,2]},/on foot/],
  ]) {
    const {r,ops,batches}=await clearanceInEngine(fixture);
    assert.ok(!ops.includes('spawn.many'),'must not attempt to spawn');
    assert.equal(r.cleanup.status,'no_changes');
    assert.match(r.reason,reason);
    assert.equal(batches.length,1);
    assert.equal(batches[0].length,5);
  }
  const {r,ops}=await clearanceInEngine();
  assert.equal(r.reason,'stage motion: fixture reached spawn boundary');
  assert.equal(ops.indexOf('batch')+1,ops.indexOf('spawn.many'));
});

test('real MCP stdio exposes and runs the plan with zero addon requests',{timeout:300000},async()=>{
  const dir='auteur-stage-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+dir:join(tmpdir(),dir);
  process.env.AUTEUR_DATA=join(tmpdir(),dir+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'stage.motionTake'});
    assert.match(help.content[0].text,/stage\.motionTake/);
    const r=await call('run',{code:'return stage.motionPlan('+JSON.stringify(spec)+')'});
    assert.equal(!!r.isError,false,r.content[0].text);
    assert.equal(r._meta.requests,0);
    assert.match(r.content[0].text,/"executed": false/);
  } finally { close(); }
});
