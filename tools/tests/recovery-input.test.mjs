// The real take, intent journal and recovery methods in the offline Engine.
// The only substitute is the addon's I/O. No game, assets or native calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../../mcp/lang/engine.mjs';
import { RUNNING } from './fake-bridge.mjs';

const hidden = 'C:/private/callback.log';
const player = '0x9:0x9', actor = '0x1:0xA';
function fixture({ deletion = 'verified' } = {}) {
  const h = {protocol:4,pid:42,instance:'recovery-test',game_build:18,player,simulator:true};
  const db = new Map([[player,{id:'ped:9',handle:player,exists:true,isPlayer:true,dead:false,pos:[0,0,2]}]]);
  const ops = [], deletes = [];
  const ok = value => ({state:'verified',ok:true,value:structuredClone(value)});
  const engine = new Engine();
  engine.hello = async () => h;
  engine.bridge = {
    ...RUNNING,
    hello:h,notices:[],noticesTold:0,connect:async()=>{},
    async request(op,o) {
      ops.push(op);
      if (op === 'ledger.list') return {entities:structuredClone([...db.values()])};
      if (op === 'spawn.many') {
        const [slot] = o.slots;
        const row = {exists:true,slot:0,id:'ped:1',handle:actor,model:slot.model,pos:slot.pos,headingDeg:slot.heading,
          tags:slot.tags,groundSnapped:true,groundZ:slot.pos[2]-1,aboveGroundM:1,floating:false,held:true,dead:false,
          kind:'ped',isPlayer:false,source:'direct_spawn',owner:'auteur',attached:false};
        db.set(actor,row);
        return ok({entities:[row],spawned:1});
      }
      if (op === 'entity.inspectMany') {
        const rows = o.entities.map(handle => db.get(handle) || {handle,exists:false});
        return ok({entities:rows});
      }
      if (op === 'entity.delete') {
        assert.equal(o.force,false);
        assert.equal(o.ownedOnly,true);
        assert.equal(o.entity,actor);
        deletes.push(o.entity);
        if (deletion === 'verified') db.delete(actor);
        if (deletion === 'changed') db.set(actor,{...db.get(actor),id:'ped:2'});
        return ok({deleted:true});
      }
      throw Error('unexpected operation ' + op);
    },
  };
  return {engine,db,ops,deletes};
}
const setup = `
const spec = {origin:[10,20,2],marks:{lead:{offset:[0,0,0]}}};
const models = {lead:'0xAB'};
const question = report => ({take:{use:'blocking.take',report,callback:'continuity.analyse'}});
const reply = x => continuity.analyse([0,x].map((n,i)=>({
  startMs:100*i,endMs:100*i,poses:{lead:{pos:[n,0,0],rotDeg:[0,0,0]}}
})),{sequence:[{role:'lead',metric:'travelM',min:2}]});
`;
const expectSafe = (advice, token, reason) => {
  assert.equal(advice.executed,false);
  assert.equal(advice.decision,'stop');
  assert.equal(advice.state,'inconclusive');
  assert.equal(advice.source,'supplied');
  assert.equal(advice.semanticVerdict,null);
  assert.match(advice.next.why,reason);
  for (const secret of [hidden,'ped:1',actor,token]) if (secret) assert.ok(!JSON.stringify(advice).includes(secret));
};

test('a native callback exception does not conceal owned cleanup failure or copy its details', async () => {
  for (const deletion of ['still-present','changed']) {
    const w = fixture({deletion});
    const result = await w.engine.run(setup + `
      const t = await blocking.take(spec,models,()=>{
        const e = new Error(${JSON.stringify(hidden)});
        return {state:'failed',failure:{error:e}};
      });
      const p = recovery.assess(question(t));
      const journal = intent.journals().find(j=>j.token===t.undo);
      return {p,token:t.undo,matches:t.cleanup.token===t.undo&&journal?.token===t.undo,
        failed:t.cleanup.failed.length,cleanup:t.cleanup.ok,receipt:t.receipts.lead,remaining:journal?.changes.length};
    `);
    assert.equal(result.ok,true,result.error?.message ?? String(result.error));
    const {p,token,matches,failed,cleanup,receipt,remaining} = result.value;
    assert.equal(matches,true);
    assert.equal(receipt,'ped:1');
    assert.equal(cleanup,false);
    assert.equal(failed,1);
    assert.equal(remaining,1);
    expectSafe(p,token,/reconcile take receipts/);
    assert.deepEqual(w.deletes,[actor]);
    assert.deepEqual(w.ops,['ledger.list','entity.inspectMany','spawn.many','entity.inspectMany',
      'entity.inspectMany','entity.delete','entity.inspectMany']);
    assert.equal(w.db.get(actor).id,deletion==='changed'?'ped:2':'ped:1');
  }
});

test('same-run verification does not replace a retained receipt warning with changed criteria', async () => {
  const w = fixture({deletion:'still-present'});
  const result = await w.engine.run(setup + `
    // The local take wrapper stays the same; the earlier supplied evidence missed a beat.
    const t = await blocking.take(spec,models,()=>new Error(${JSON.stringify(hidden)}));
    const earlier = {...t,ok:false,state:'failed',cleanup:{ok:true,uncertain:false,failed:[]},
      undo:null,result:reply(1)};
    const p = recovery.assess(question(earlier));
    const q = recovery.verify(p,{reports:{take:t}});
    return {prior:p.decision,q,token:t.undo};
  `);
  assert.equal(result.ok,true,result.error?.message ?? String(result.error));
  assert.equal(result.value.prior,'retry');
  expectSafe(result.value.q,result.value.token,/reconcile take receipts/);
  assert.deepEqual(w.deletes,[actor]);
});

test('clean take teardown does not make an exceptional callback measured evidence', async () => {
  const w = fixture();
  const result = await w.engine.run(setup + `
    let invoked = false;
    const t = await blocking.take(spec,models,()=>{
      const error = new Error(${JSON.stringify(hidden)});
      Object.defineProperty(error,'ignored',{get(){invoked = true; throw Error('called')}});
      return {...reply(2),diagnostic:error};
    });
    const p = recovery.assess(question(t));
    return {p,invoked,cleanup:t.cleanup.ok,token:t.undo};
  `);
  assert.equal(result.ok,true,result.error?.message ?? String(result.error));
  assert.equal(result.value.cleanup,true);
  assert.equal(result.value.token,null);
  assert.equal(result.value.invoked,false);
  expectSafe(result.value.p,null,/callback returned an exception/);
  assert.deepEqual([...w.db.keys()],[player]);
});

test('other exception paths and arbitrary callback objects are still rejected without invoking them', async () => {
  const w = fixture();
  const result = await w.engine.run(setup + `
    let touches = 0;
    const touch = () => { touches++; throw Error('invoked'); };
    const error = new Error(${JSON.stringify(hidden)});
    const proxy = new Proxy(error,{ownKeys:touch,getPrototypeOf:touch,getOwnPropertyDescriptor:touch,get:touch});
    let rejected = 0;
    for (const data of [
      question({result:{error,accessor:{get x(){return touch();}}}}),
      question({result:{error:proxy}}),
      question({result:{error:Object.create(Error.prototype)}}),
      question({cleanup:{error},result:reply(2)}),
      {take:{use:'continuity.analyse',report:{result:error}}},
    ]) {
      try { recovery.assess(data); }
      catch (e) { if (!e.message.startsWith('recovery:')) throw e; rejected++; }
    }
    return {touches,rejected};
  `);
  assert.equal(result.ok,true,result.error?.message ?? String(result.error));
  assert.deepEqual(structuredClone(result.value),{touches:0,rejected:5});
  assert.deepEqual(w.ops,[]);
});
