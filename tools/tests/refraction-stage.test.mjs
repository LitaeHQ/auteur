import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/refraction_stage.mjs';

const make=opts=>{
  const s={};
  return install({GtaError:Error,s,...opts}).globals.refractionStage;
};
const cam=(pos=[0,-3,0],rotDeg=[0,0,0],lens={fov:90})=>({pos,rotDeg,imageSize:[800,600],...lens});
const fixture=extra=>({
  interface:{origin:[0,0,0],normal:[0,1,0],rightHint:[1,0,0],sizeM:[12,10],nearIOR:1,farIOR:1.333},
  views:{wide:cam()},targets:{lamp:[2,5,1]},...extra,
});
const assertVector=(a,b,tol=1e-6)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<tol,[a,b,tol]));
const sin=a=>Math.sin(a*Math.PI/180);

test('one interface obeys Snell and inverse ray returns authored target, with actual apparent screen shift',()=>{
  const tool=make(),a=tool.plan(fixture()),p=tool.inspect(a,'wide','lamp');
  assert.equal(a.state,'planned');assert.equal(a.chosen,'wide');assert.equal(p.state,'predicted');
  assert.ok(Math.abs(sin(p.incidentDeg)-1.333*sin(p.emergentDeg))<1e-8);
  assert.ok(p.incidentDeg>p.emergentDeg);assert.ok(p.shiftPx>10);
  assert.ok(p.opticalM>p.geometricM);assertVector(p.entry,p.exit);
  const inverse=tool.trace(a,{view:'wide',pixel:p.pixel,farDepthM:p.farDepthM});
  assert.equal(inverse.state,'predicted');
  assertVector(inverse.point,[2,5,1]);assertVector(inverse.entry,p.entry);
  assert.equal(inverse.visualConfirmed,null);assert.equal(inverse.executed,false);
});

test('same medium gives the straight-ray result; normal entry gives zero shift even with different indices',()=>{
  const tool=make(),data=fixture();
  data.interface.farIOR=1;
  const a=tool.plan(data),p=tool.inspect(a,'wide','lamp');
  assert.deepEqual(p.signedShiftPx,[0,0]);assert.equal(p.shiftPx,0);
  assertVector(p.entry,[.75,0,.375]);
  assert.equal(p.opticalM,p.geometricM);
  const q=fixture({targets:{lamp:[0,5,0]}});
  const b=tool.plan(q),r=tool.inspect(b,'wide','lamp');
  assertVector(r.entry,[0,0,0]);assertVector(r.pixel,[400,300]);
  assert.equal(r.incidentDeg,0);assert.equal(r.emergentDeg,0);
});

test('thick parallel pane changes the apparent position while restoring the entry direction in the same exterior medium',()=>{
  const tool=make(),f=fixture();
  Object.assign(f.interface,{thicknessM:.55,paneIOR:1.58,farIOR:1});
  const a=tool.plan(f),p=tool.inspect(a,'wide','lamp');
  assert.equal(p.state,'predicted');assert.ok(p.shiftPx>.5);
  assert.equal(p.entry[1],0);assert.equal(p.exit[1],.55);
  assert.equal(p.incidentDeg,p.emergentDeg);
  assert.ok(p.opticalM-p.geometricM>.30);
  const q=tool.trace(a,{view:'wide',pixel:p.pixel,farDepthM:p.farDepthM});
  assertVector(q.point,[2,5,1]);
  assertVector(q.exit,p.exit);
});

test('aperture limits and edge reserves are independent on entry and exit, and a camera goal does not make the ray fit',()=>{
  const tool=make(),f=fixture({targets:{lamp:[0,5,0]}});
  Object.assign(f.interface,{thicknessM:.3,exitOffsetM:[.9,0],exitSizeM:[2,2],edgeM:.2});
  const a=tool.plan(f),p=tool.inspect(a,'wide','lamp');
  assert.equal(a.state,'blocked');assert.equal(p.state,'near_aperture_edge');assert.equal(p.aperture.limiting,'exit');
  assert.equal(tool.trace(a,{view:'wide',pixel:[400,300],farDepthM:4.7}).reason,'near_aperture_edge');
  f.interface.exitOffsetM=[1.5,0];
  const b=tool.plan(f);
  assert.equal(tool.inspect(b,'wide','lamp').state,'aperture_miss');
  assert.equal(tool.trace(b,{view:'wide',pixel:[400,300],farDepthM:4.7}).limiting,'exit');
  const g=fixture({views:{good:cam(),back:cam([0,2,0]),edge:cam([0,-3,0],[0,0,80])},goals:{lamp:{minShiftPx:2,pixelRect:[440,240,600,300]}}}),
    h=tool.plan(g);
  assert.equal(h.chosen,'good');assert.equal(h.candidates[1].failures[0].reason,'camera_not_in_near_medium');
  assert.notEqual(h.candidates[2].state,'planned');
});

test('inverse ray reports total internal reflection at the actual interface and cautions on the critical ray',()=>{
  const tool=make(),d=fixture();
  Object.assign(d.interface,{nearIOR:1.5,farIOR:1});
  const a=tool.plan(d),p=tool.trace(a,{view:'wide',pixel:[760,300],farDepthM:3});
  assert.equal(p.state,'unknown');assert.equal(p.reason,'total_internal_reflection');assert.equal(p.stage,'entry');assert.equal(p.point,undefined);
  const critical=400+300*Math.tan(Math.asin(1/1.5));
  assert.equal(tool.trace(a,{view:'wide',pixel:[critical,300],farDepthM:3}).reason,'critical_or_grazing');
  Object.assign(d.interface,{thicknessM:.4,paneIOR:1.6});
  const b=tool.plan(d),q=tool.trace(b,{view:'wide',pixel:[760,300],farDepthM:3});
  assert.equal(q.reason,'total_internal_reflection');assert.equal(q.stage,'exit');assert.ok(q.exit);assert.equal(q.point,undefined);
});

test('shifted intrinsics, rotated camera, plane translation and private snapshots round trip without mutation',()=>{
  let session={};
  const tool=make({E:{als:{getStore:()=>session}}}),g=fixture({
    views:{wide:cam([21,-1,1],[9,17,-6],{intrinsics:[410,380,360,245]})},
    targets:{lamp:[21.4,8,2.4]},
  });
  Object.assign(g.interface,{origin:[20,1,-1],normal:[0,1,0],rightHint:[1,0,.3],thicknessM:.35,paneIOR:1.55});
  const a=tool.plan(g),p=tool.inspect(a,'wide','lamp');
  assert.equal(p.state,'predicted');
  const q=tool.trace(a,{view:'wide',pixel:p.pixel,farDepthM:p.farDepthM});
  assertVector(q.point,g.targets.lamp);
  p.pixel[0]=0;g.targets.lamp[0]=100;
  assert.ok(tool.inspect(a,'wide','lamp').pixel[0]>100);
  assert.throws(()=>tool.inspect({...a},'wide','lamp'),/original optical/);
  session={};
  assert.throws(()=>tool.trace(a,{view:'wide',pixel:[400,300],farDepthM:3}),/this script/);
});

test('public disconnected workflow compares finite apertures and inverse-propagates a calibrated point with zero game traffic',{timeout:300000},async()=>{
  const token='offline-refraction-stage-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const help=await call('help',{goal:'refractionStage.plan'});
    assert.match(help.content[0].text,/refractionStage\.plan/);
    const r=await call('run',{code:'const m=refractionStage.plan('+JSON.stringify(fixture())+');'
      +' const a=refractionStage.inspect(m,"wide","lamp");'
      +' const t=refractionStage.trace(m,{view:"wide",pixel:a.pixel,farDepthM:a.farDepthM});'
      +' return {ready:m.state,selected:m.chosen,shift:a.shiftPx,point:t.point,clear:t.worldClearance,visual:t.visualConfirmed};'});
    const t=r.content.find(v=>v.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0);assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    const v=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.equal(v.ready,'planned');assert.equal(v.selected,'wide');assert.ok(v.shift>10);
    assertVector(v.point,[2,5,1]);assert.equal(v.clear,null);assert.equal(v.visual,null);
  } finally { close(); }
});
