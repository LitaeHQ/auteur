// Owned-set evidence packet through real disconnected MCP. Every receipt here is synthetic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/set_layout.mjs';

const set = install({GtaError:Error}).globals.setLayout;
const spec = {anchors:{floor:{pos:[10,20,2],yawDeg:0}},
  assets:{base:{model:'vase_base',source:'model',box:{min:[-.5,-.5,0],max:[.5,.5,.75]}},
    vase:{model:'vase_prop',source:'model',box:{min:[-.2,-.2,-.05],max:[.2,.2,.6]}}},
  props:{pedestal:{asset:'base',anchor:'floor',offset:[0,0,0]},
    centerpiece:{asset:'vase',anchor:'floor',offset:[0,0,0],on:'pedestal',scale:1.2}},clearanceM:.1};
const session='studio-1', sample='stage-1';
const root='set-anchor', assembly='asm2', name='studio';
const receipt=(part,kind,model,n,parent,scale)=>({name:part,kind,model,id:'obj:'+n,handle:'0x'+n+':0x1',parent,
  made:true,exists:true,settings:kind==='anchor'?{
    visible:{asked:false,read:false,confirmed:true},collision:{asked:false,read:false,confirmed:true},frozen:{asked:true,confirmed:null}}:
    {scale:{asked:scale,read:scale,confirmed:true}},...(kind!=='anchor'?{attach:{attached:true,toParent:true,posOk:true}}:{})});
const parts=[
  receipt(root,'anchor','anchor_model',1,null),receipt('pedestal','object','vase_base',2,root,1),
  receipt('centerpiece','object','vase_prop',3,root,1.2),
];
const rows=parts.map((p,i)=>{
  const pos=i===2?[10,20,2.81]:[10,20,2];
  return {id:p.id,handle:p.handle,kind:'object',model:p.model,owner:'auteur',source:'assembly',exists:true,pos,rotDeg:[0,0,0],
    attached:i>0,visible:i>0,...(i>0?{attachedTo:parts[0].handle}:{}),
    tags:['assembly:'+assembly,'assemblyName:'+name,'part:'+p.name,...(i>0?['root:'+parts[0].id,'parent:'+root]:['assemblyRoot'])],
    ...(i>0?{baseBox:{model:p.model,...spec.assets[i===1?'base':'vase'].box},
      scaleEvidence:{method:'collision-top',sample,hit:p.handle,point:i===1?[10.4,20.4,2.75]:[10,20,3.53]}}:{})};
});
const samplePack={
  before:{atMs:1000,session,complete:true,basis:'whole-ledger-including-gone',rows:[{id:'ped:42',handle:'0x32:0x9'}]},
  build:{atMs:2000,session,state:'partial',name,assembly,root:parts[0].handle,ofParts:3,made:3,attached:2,parts},
  staged:{atMs:2100,session,sample,rows},
  after:{atMs:2200,session,sample:'cleanup-1',rows:rows.map(r=>({id:r.id,handle:r.handle,exists:false}))},
};
const run = (change=()=>{},input=spec)=>{
  const e=structuredClone(samplePack);
  change(e);
  return set.auditTake(set.rehearse(input,{name}),e);
};

test('rehearsal pins bounded exact prefab shape and explicit unit scale but never clears execution',()=>{
  const r=set.rehearse(spec,{name,anchor:'floor'});
  assert.equal(r.state,'planned');
  assert.equal(r.execution,'blocked');
  assert.equal(r.executed,false);
  assert.equal(r.visualConfirmed,null);
  assert.deepEqual(r.draft.parts.map(p=>p.scale),[1,1.2]);
  assert.deepEqual(r.draft.at,[10,20,2]);
  assert.ok(r.blockers.some(x=>/Lost/.test(x)));
  r.draft.parts[1].scale=1.5;
  assert.equal(set.auditTake(r,samplePack).state,'sampled'); // immutable original draft
  assert.equal(set.auditTake(structuredClone(r),samplePack).state,'inconclusive');
  const more=structuredClone(spec);
  more.props.other={...more.props.pedestal,offset:[0,2,0]};
  more.props.extra={...more.props.pedestal,offset:[0,4,0]};
  assert.match(set.rehearse(more).reasons.join(' '),/one to three/);
  const flat=structuredClone(spec);
  flat.assets.vase.box.max[2]=.1;
  assert.match(set.rehearse(flat).reasons.join(' '),/top height/);
});

test('one synthetic owned scope needs independent mark, scale, support and absence proof',()=>{
  const r=run();
  assert.equal(r.state,'sampled');
  assert.equal(r.execution,'blocked');
  assert.equal(r.runtimeTrusted,false);
  assert.equal(r.scope.objects,3);
  assert.equal(r.anchor.frozen,null);
  assert.equal(r.marks.roles.centerpiece.support,'match');
  assert.equal(r.marks.roles.centerpiece.scale,'match');
  assert.equal(r.cleanup.ambientRestoration,null);
  assert.deepEqual(r.cleanup.checked.map(x=>x.state),['absent','absent','absent']);
  assert.deepEqual(r.settings.map(x=>x.state),['sampled','sampled']);
});

test('do not reconstruct a lost receipt or extend ownership from tags, partial lists or stale IDs',()=>{
  for (const edit of [
    e=>{e.build=null}, e=>{e.build.name='another'}, e=>{e.before.complete=false},
    e=>{e.before.rows.push({id:'obj:3',handle:'0xA:0xF'})},
    e=>{e.build.root=parts[1].handle},e=>{e.build.parts.pop()},e=>{e.build.parts[1].handle=e.build.parts[2].handle},
    e=>{e.staged.rows[1].owner='ambient'},e=>{e.staged.rows[1].sample='different'},
    e=>{e.staged.rows[1].tags=['assembly:'+assembly]},e=>{e.staged.rows.push(e.staged.rows[1])},
    e=>{e.staged.atMs=e.build.atMs},e=>{e.staged.session='other'},
  ]) {
    const r=run(edit);
    assert.equal(r.state,'inconclusive');
    assert.equal(r.scope.state,'unconfirmed');
    assert.equal(r.cleanup.state,'inconclusive');
    assert.equal(r.marks,null);
  }
});

test('cleanup must cover every scoped object; valid cleanup does not erase staging counterevidence',()=>{
  assert.equal(run(e=>{e.after.rows.pop()}).cleanup.state,'inconclusive');
  assert.equal(run(e=>{e.after.rows=[]}).cleanup.state,'inconclusive');
  assert.equal(run(e=>{e.after.sample=e.staged.sample}).cleanup.state,'inconclusive');
  assert.equal(run(e=>{e.after.rows[0].sample=e.staged.sample}).cleanup.state,'inconclusive');
  assert.equal(run(e=>{e.after.session='another'}).cleanup.state,'inconclusive');
  assert.equal(run(e=>{e.after.rows[0].exists=true}).cleanup.state,'contradicted');
  const r=run(e=>{e.staged.rows[2].pos[0]+=1;e.staged.rows[2].scaleEvidence.point[0]+=1});
  assert.equal(r.state,'contradicted');
  assert.equal(r.marks.firstMismatch.kind,'mark');
  assert.equal(r.cleanup.state,'sampled');
  assert.equal(run(e=>{e.build.parts[1].settings.scale.confirmed=null}).state,'inconclusive');
  assert.equal(run(e=>{e.build.parts[1].settings.scale.read=.8}).state,'contradicted');
  assert.equal(run(e=>{e.staged.rows[0].visible=true}).anchor.state,'contradicted');
  assert.equal(run(e=>{e.staged.rows[1].attachedTo='0xF:0x1'}).settings[0].state,'contradicted');
});

test('real disconnected MCP rehearses and audits consistent, lost-receipt and remaining-part controls without operations',
  {timeout:45_000},async()=>{
    const slot='auteur-set-take-'+randomUUID();
    process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+slot:join(tmpdir(),slot);
    process.env.AUTEUR_DATA=join(tmpdir(),slot+'-absent');
    process.env.AUTEUR_BENCH='1';
    const {call,close}=await import('../mcp-call.mjs');
    try {
      assert.match((await call('help',{goal:'setLayout.rehearse'})).content[0].text,/Always blocks execution/);
      const r=await call('run',{code:'const spec='+JSON.stringify(spec)+';const evidence='+JSON.stringify(samplePack)+
        '; const p=setLayout.rehearse(spec,{name:"studio"}); return {execution:p.execution,scales:p.draft.parts.map(x=>x.scale),'+
        'good:setLayout.auditTake(p,evidence).state,lost:setLayout.auditTake(p,{...evidence,build:null}).scope.state,'+
        'left:setLayout.auditTake(p,{...evidence,after:{...evidence.after,rows:evidence.after.rows.slice(1)}}).cleanup.state};'});
      const msg=r.content[0].text;
      assert.ok(!r.isError,msg);
      assert.equal(r._meta.requests,0);
      assert.deepEqual(JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n('))),{
        execution:'blocked',scales:[1,1.2],good:'sampled',lost:'unconfirmed',left:'inconclusive'});
    } finally { close(); }
  });
