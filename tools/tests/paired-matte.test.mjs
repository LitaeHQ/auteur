// Four synthetic images and real disconnected MCP. No file decode, capture or game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pairedMatte as compare } from '../../mcp/lang/modules/paired_matte.mjs';

const slot='auteur-paired-matte-'+randomUUID();
process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+slot:join(tmpdir(),slot);
process.env.AUTEUR_DATA=join(tmpdir(),slot+'-absent');
process.env.AUTEUR_BENCH='1';

const width=24,height=16,target=[2,2,14,14],controls=[[16,1,20,5],[16,9,20,13]];
const inside=([l,t,r,b],x,y)=>x>=l&&x<r&&y>=t&&y<b;
const square=[4,4,12,12], left=[4,4,8,12];
const staticRgb=[40,50,60], clearOn=[140,70,30], stagedOff=[60,60,70], stagedOn=[158,80,40];
function rgb(f) {
  const b=Buffer.alloc(width*height*3);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) b.set(f(x,y)??staticRgb,(y*width+x)*3);
  return b.toString('base64');
}
const patch=(rect,color)=>rgb((x,y)=>inside(rect,x,y)?color:staticRgb);
const staged=(on=left)=>{
  const off=patch(square,stagedOff);
  return {off,on:rgb((x,y)=>inside(on,x,y)?stagedOn:inside(square,x,y)?stagedOff:staticRgb)};
};
const fixture=()=>({width,height,target,controls,
  reference:{off:rgb(()=>staticRgb),on:patch(square,clearOn)},treatment:staged(),mask:true});
const unknown=r=>{
  assert.equal(r.visibility,null);
  assert.equal(r.semanticVerdict,null);
  assert.equal(r.executed,false);
  assert.equal(r.source,'provided');
};

test('separate a matching perturbation from suppression inside the same target region',()=>{
  const r=compare(fixture());
  assert.equal(r.state,'measured');
  assert.deepEqual(r.counts,{referenceSupport:64,outsideSupport:80,matching:32,suppressed:32,different:0,'no-headroom':0,novel:0});
  assert.deepEqual(r.summary,{matchingPct:50,suppressedPct:50,unknownPct:0,novelPct:0});
  assert.deepEqual(r.regions.matching,[4,4,8,12]);
  assert.deepEqual(r.regions.suppressed,[8,4,12,12]);
  assert.equal(r.mask.rows[3],'..++++----..');
  assert.ok(r.control.every(c=>c.ok));
  unknown(r);
});

test('one disturbed control defeats a useful target ratio regardless of which pair drifted',()=>{
  for (const phase of ['reference-on','treatment-on','treatment-baseline']) {
    const s=fixture();
    const [pair,key]=phase==='reference-on'?['reference','on']:['treatment',phase==='treatment-on'?'on':'off'];
    const b=Buffer.from(s[pair][key],'base64');
    b[(2*width+17)*3]=180;
    s[pair][key]=b.toString('base64');
    if(phase==='treatment-baseline') {
      const after=Buffer.from(s.treatment.on,'base64');
      after[(2*width+17)*3]=180; // no change within treated pair, but different between baselines
      s.treatment.on=after.toString('base64');
    }
    const r=compare(s);
    assert.equal(r.state,'inconclusive');
    assert.deepEqual(r.issues,['control-drift']);
    assert.equal(r.summary.matchingPct,null);
    assert.equal(r.counts.suppressed,32);
    assert.equal(r.control[0].ok,false);
    assert.equal(r.control[1].ok,true);
    if(phase==='treatment-baseline') {
      assert.equal(r.control[0].treatmentChanged,0);
      assert.equal(r.control[0].baselineChanged,1);
    }
    unknown(r);
  }
});

test('quiet clipped pixels are ambiguous and cannot support an absence',()=>{
  const off=patch(square,[250,250,5]);
  const r=compare({...fixture(),treatment:{off,on:off}});
  assert.equal(r.state,'inconclusive');
  assert.equal(r.counts['no-headroom'],64);
  assert.equal(r.counts.suppressed,0);
  assert.equal(r.summary.unknownPct,100);
  assert.ok(r.issues.includes('ambiguous-reference-pixels'));
  unknown(r);
});

test('distinguish changed signature and new diff regions from legitimate quiet treatment',()=>{
  const s=fixture();
  const inv=compare({...s,treatment:{off:patch(square,[150,60,70]),on:patch(square,[50,40,100])},tolerance:128});
  assert.equal(inv.state,'inconclusive');
  assert.equal(inv.counts.different,64);
  assert.equal(inv.counts.matching,0);
  const a=compare({...s,treatment:staged([10,4,16,12])});
  assert.equal(a.state,'inconclusive');
  assert.ok(a.counts.novel>4);
  assert.ok(a.issues.includes('novel-treatment-change'));
  const quiet=compare({...s,treatment:staged([0,0,0,0])});
  assert.equal(quiet.state,'measured');
  assert.equal(quiet.summary.suppressedPct,100);
  unknown(quiet); // the input cannot distinguish a hidden effect from duplicate supplied pixels
  const none=compare({...s,reference:{...s.reference,on:s.reference.off}});
  assert.equal(none.state,'inconclusive');
  assert.ok(none.issues.includes('insufficient-reference-signal'));
});

test('invalid sampling inputs fail closed and the optional matte is bounded',()=>{
  let hit=0;
  assert.throws(()=>compare({get width(){hit++;return 10;}}),/data fields/);
  assert.throws(()=>compare(new Proxy({},{ownKeys(){hit++;return[];}})),/plain data|expected spec/);
  const p=new Proxy([],{get(){hit++;return 10;}});
  assert.throws(()=>compare({...fixture(),controls:p}),/controls array/);
  assert.equal(hit,0);
  const s=fixture();
  assert.throws(()=>compare({...s,controls:[[0,0,5,5]]}),/must not overlap/);
  assert.throws(()=>compare({...s,threshold:0}),/integer channel/);
  assert.throws(()=>compare({...s,maxControlPct:99}),/caps must be within/);
  assert.throws(()=>compare({...s,treatment:{...s.treatment,on:s.treatment.on.slice(0,-1)+'!'}}),/RGB8 base64/);
  assert.throws(()=>compare({...s,width:128,height:128,target:[0,0,128,64],controls:[[0,70,8,78]]}),/mask output limited/);
});

test('MCP: a modeled concealment and independent paired pixel result can disagree without a visibility verdict', {timeout:300000}, async()=>{
  const { call,close }=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'capture.matte'});
    assert.match(help.content[0].text,/directional highlight\/shadow headroom/);
    const r=await call('run',{code:[
      'const box={min:[-.5,-.5,-.5],max:[.5,.5,.5]}; const view={pos:[0,0,1],target:[0,8,1],fov:50}',
      'const poses=(x,p)=>({clock:{pos:[x,8,1]},screen:{pos:[p,4,1]}})',
      'const d=reveal.plan({subject:"clock",boxes:{clock:box,screen:{...box,opacity:"opaque"}},',
      'keys:[{at:0,poses:poses(0,0)},{at:1,poses:poses(0,0)},{at:2,poses:poses(.5,3)}],',
      'cameras:[{name:"wide",keys:[{at:0,...view},{at:2,...view}]}],',
      'beats:[{from:0,to:.7,minCovered:.9},{from:1.75,to:2,maxCovered:.1}]})',
      'const model=reveal.frame(d,d.picked,.4)',
      'const pixels=capture.matte('+JSON.stringify(fixture())+')',
      'return {modeledCover:model.covered, pixels:pixels.state, matches:pixels.summary.matchingPct,',
      'suppressed:pixels.summary.suppressedPct,visibility:pixels.visibility,semantic:pixels.semanticVerdict,executed:pixels.executed}',
    ].join('\n')});
    const message=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,message);
    assert.equal(r._meta?.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(message);
    assert.ok(m,message);
    assert.deepEqual(JSON.parse(m[1]),{modeledCover:[1,1],pixels:'measured',matches:50,suppressed:50,
      visibility:null,semantic:null,executed:false});
  } finally { close(); }
});
