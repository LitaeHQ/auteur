import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/surface_board.mjs';

const make=opts=>{
  const s={};
  return install({GtaError:Error,s,...opts}).globals.surfaceBoard;
};
const baseNormal=[0,-1,0];
const baseWorld=(x,z)=>[x,5,z];
function fixture(world=baseWorld,N=baseNormal) {
  const bases={A:[0,0],B:[2,0],C:[2,2],D:[0,2],E:[3,0],F:[5,0],G:[5,2],H:[3,2]};
  return {
    vertices:Object.fromEntries(Object.entries(bases).map(([k,a])=>[k,world(...a)])),
    faces:{low:['A','B','C'],high:['A','D','C'],rightLow:['E','F','G'],rightHigh:['E','G','H']},
    witnesses:[['one','low',1.5,.4],['two','high',.4,1.5],['three','rightLow',4.5,.4],['four','rightHigh',3.4,1.5]]
      .map(([id,face,x,y])=>({id,face,pos:world(x,y),normal:N})),
    originVertex:'A',outward:N,rightHint:[1,0,0],
  };
}
const assertVector=(a,b,tol=1e-6)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<tol,[a,b,tol]));
const panel=(id,uv,sizeM,more={})=>({id,uv,sizeM,...more});

test('same wall portions mount across witnessed seams and refuse a gap even when all rectangle corners lie on declared faces',()=>{
  const tool=make(),fit=tool.fit(fixture());
  assert.equal(fit.state,'fitted');assert.equal(fit.supportedAreaM2,8);
  assertVector(fit.frame.origin,[0,5,0]);assertVector(fit.frame.normal,[0,-1,0]);
  const a=tool.mount(fit,[panel('a',[1,1],[1.2,1.2],{standOffM:.03}),panel('bridge',[2.5,1],[2,1])]);
  assert.equal(a.state,'partial');assert.equal(a.patches[0].state,'planned');
  assert.deepEqual(a.patches[0].faces,['low','high']);
  assertVector(a.patches[0].frame.origin,[1,4.97,1]);
  assert.equal(a.patches[1].reason,'footprint_not_fully_witnessed');
  assert.equal(a.patches[1].missingM2,1);
  assert.equal(a.patches[1].frame,undefined);
  assert.equal(a.visualConfirmed,null);assert.equal(a.worldClearance,null);
});

test('a witness on the wrong side, moved plane or absent stays local to the associated face',()=>{
  const tool=make(),data=fixture();
  data.witnesses[1].normal=[0,1,0];data.witnesses[2].pos[1]+=.15;data.witnesses.pop();
  const fit=tool.fit(data);
  assert.equal(fit.state,'partial');assert.equal(fit.supportedAreaM2,2);
  assert.deepEqual(fit.faces.map(a=>a.reason),[null,'witness_normal_disagrees','witness_height_disagrees','no_interior_witness']);
  const hit=tool.ray(fit,{from:[1.5,0,.4],to:[1.5,9,.4]});
  assert.equal(hit.state,'predicted');assert.deepEqual(hit.faces,['low']);
  assertVector(hit.point,[1.5,5,.4]);assert.equal(hit.distanceM,5);
  assert.equal(tool.ray(fit,{from:[.4,0,1.5],to:[.4,9,1.5]}).reason,'unwitnessed_patch');
  assert.equal(tool.ray(fit,{from:[2.5,0,1],to:[2.5,9,1]}).reason,'outside_declared_surface');
  assert.equal(tool.ray(fit,{from:[1.5,9,.4],to:[1.5,0,.4]}).reason,'rear_side_of_fitted_plane');
  assert.equal(tool.ray(fit,{from:[1.5,9,.4],to:[1.5,0,.4],frontOnly:false}).state,'predicted');
  assert.equal(tool.ray(fit,{from:[1.5,0,.4],to:[2.5,0,.4]}).reason,'parallel_to_fitted_plane');
});

test('disallow front checks near a seam, duplicate witnesses and unclassified physical risk',()=>{
  const tool=make(),data=fixture();
  data.witnesses[0].pos=[1,5,1]; // fit support edge, not its interior
  data.witnesses.push({...data.witnesses[1],id:'copy'});
  const fit=tool.fit(data);
  assert.equal(fit.state,'partial');assert.equal(fit.faces[0].reason,'witness_outside_interior');
  assert.equal(fit.faces[1].reason,'reused_witness_sample');
  assert.equal(fit.faces[2].reason,null);
  assert.equal(fit.worldClearance,null);
});

test('translated and tilted world basis produces the right outward mount rotation',()=>{
  const tool=make(),world=(x,y)=>[20+x,1+.6*y,-4+.8*y],normal=[0,-.8,.6];
  const a=tool.fit(fixture(world,normal));
  assert.equal(a.state,'fitted');
  assertVector(a.frame.normal,normal);assertVector(a.frame.upInPlane,[0,.6,.8]);
  const m=tool.mount(a,[panel('panel',[1,1],[.6,.6],{yawDeg:90,standOffM:.1})]).patches[0];
  assert.equal(m.state,'planned');assertVector(m.frame.right,[0,.6,.8]);assertVector(m.frame.upInPlane,[-1,0,0]);
  assertVector(m.frame.origin,[21,1.52,-3.14]);
  const norm=normal.map(v=>v*3),point=world(.4,1.5),from=point.map((v,i)=>v+norm[i]),to=point.map((v,i)=>v-norm[i]);
  assertVector(tool.ray(a,{from,to}).point,point);
});

test('overlapping triangles, warped or line-only fit and unsupported whole plans fail closed',()=>{
  const tool=make(),o=fixture();o.faces.duplicate=['A','C','B'];
  assert.deepEqual(tool.fit(o).issues,['declared_faces_overlap']);
  const warped=fixture();warped.vertices.B[1]+=.3;
  assert.deepEqual(tool.fit(warped).issues,['fit_disagrees']);
  const line=fixture();let t=0;
  for(const k of Object.keys(line.vertices))line.vertices[k]=[t++,5,0];
  assert.deepEqual(tool.fit(line).issues,['indistinct_fit_extent']);
  const no=fixture();no.witnesses=[];
  assert.deepEqual(tool.fit(no).issues,['no_witnessed_faces']);
});

test('private original board, malformed segments and evidence getters fail safely',()=>{
  let session={};
  const tool=make({E:{als:{getStore:()=>session}}}),a=tool.fit(fixture());
  assert.throws(()=>tool.mount({...a},[panel('a',[1,1],[.4,.4])]),/original witnessed/);
  assert.throws(()=>tool.ray(a,{from:[0,0,0],to:[0,0,0]}),/invalid finite ray/);
  assert.throws(()=>tool.mount(a,[panel('a',[1,1],[-.4,.4])]),/dimensions/);
  session={};
  assert.throws(()=>tool.ray(a,{from:[1,0,1],to:[1,10,1]}),/this script/);
  const a1=fixture();Object.defineProperty(a1.vertices,'A',{enumerable:true,get(){throw Error('must not run');}});
  assert.throws(()=>tool.fit(a1),/unexpected vertices field/);
});

test('public disconnected workflow fits an irregular board, places a patch, and refuses a hole with zero game traffic',{timeout:300000},async()=>{
  const token='offline-surface-board-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'surfaceBoard.fit'});
    assert.match(help.content[0].text,/surfaceBoard\.fit/);
    const r=await call('run',{code:'const m=surfaceBoard.fit('+JSON.stringify(fixture())+');'
      +' const a=surfaceBoard.mount(m,[{id:"sign",uv:[1,1],sizeM:[.5,.5]}]);'
      +' const h=surfaceBoard.ray(m,{from:[2.5,0,1],to:[2.5,9,1]});'
      +' return {ready:m.state,area:m.supportedAreaM2,result:a.state,origin:a.patches[0].frame.origin,hole:h.reason,clear:h.worldClearance};'});
    const t=r.content.find(v=>v.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    const v=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.deepEqual(v,{ready:'fitted',area:8,result:'planned',origin:[1,5,1],hole:'outside_declared_surface',clear:null});
  } finally { close(); }
});
