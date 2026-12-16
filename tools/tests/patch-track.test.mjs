import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32,deflateSync } from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { install, checks } from '../../mcp/lang/modules/patch_track.mjs';
const {patchTrack}=install({GtaError:Error}).into.capture;
const width=80,height=56,target=[35,27,45,37],control=[12,10,22,20];

function chunk(name,payload) {
  const b=Buffer.alloc(payload.length+12);
  b.writeUInt32BE(payload.length);b.write(name,4);payload.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,b.length-4)),b.length-4);
  return b;
}
function makeFrame(clockMs,{subject=[0,0],camera=[0,0],light=0,alt=null,flat=false,rgba=false,level=6,focus=false,variation=0}={}) {
  const stride=rgba?4:3;
  const bytes=Buffer.alloc(height*(width*stride+1));
  const position=(x,y)=>(width*stride+1)*y+x*stride+1;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)bytes.fill(35+light,position(x,y),position(x,y)+3);
  const paint=(b,delta,seed,uniform)=>{
    for(let y=0;y<b[3]-b[1];y++)for(let x=0;x<b[2]-b[0];x++) {
      const i=position(b[0]+delta[0]+x,b[1]+delta[1]+y);
      for(let k=0;k<3;k++){
        const s=((x+21)*(73+17*y+9*k)+17*y*y+31*seed)>>>0;
        bytes[i+k]=light+(uniform?110:(focus?100+s%26:45+s%135));
      }
    }
  };
  paint(control,camera,8,false);
  if(subject) paint(target,subject,5,flat);
  if(alt) paint(target,alt,5,false);
  if(variation) bytes[position(width-1,height-1)]+=variation;
  if(rgba)for(let y=0;y<height;y++)for(let x=0;x<width;x++)bytes[position(x,y)+3]=255;
  const head=Buffer.alloc(13);head.writeUInt32BE(width);head.writeUInt32BE(height,4);head[8]=8;head[9]=rgba?6:2;
  const buf=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),chunk('IDAT',deflateSync(bytes,{level})),
    chunk('IEND',Buffer.alloc(0))]);
  return {width,height,clockMs,data:buf.toString('base64')};
}
const l0=makeFrame(100);
const l1=makeFrame(200,{subject:[5,1],camera:[2,-1],light:8});
const launch=(frames=[l0,l1],extra={})=>patchTrack({frames,target,control,radius:8,controlRadius:5,...extra});
const claims=r=>{
  assert.equal(r.source,'provided');assert.equal(r.semanticVerdict,null);assert.equal(r.executed,false);
  assert.equal(r.visibility,null);assert.doesNotMatch(JSON.stringify(r),/iVBOR/);
};

test('separate a subject move from shared camera translation and a moderate common brightness shift',()=>{
  const moving=launch();
  claims(moving);
  assert.equal(moving.state,'sampled');
  assert.deepEqual(moving.rows[1].screenShift,[5,1]);
  assert.deepEqual(moving.rows[1].control.shift,[2,-1]);
  assert.deepEqual(moving.rows[1].relativeShift,[3,2]);
  assert.equal(moving.rows[1].control.lightShift,8);
  assert.equal(moving.rows[1].correlation,1);
  assert.deepEqual(moving.spans,[{first:0,last:1}]);
  const cameraOnly=launch([l0,makeFrame(200,{subject:[2,-1],camera:[2,-1]})]);
  assert.deepEqual(cameraOnly.rows[1].screenShift,[2,-1]);
  assert.deepEqual(cameraOnly.rows[1].relativeShift,[0,0]);
  const noControl=launch([l0,makeFrame(200,{subject:[4,0]})],{control:undefined});
  assert.deepEqual(noControl.rows[1].screenShift,[4,0]);
  assert.equal(noControl.rows[1].relativeShift,null);
});

test('same decoded RGB in two encodings does not count as a new timing witness',()=>{
  const repeated=makeFrame(200,{rgba:true,level:0});
  assert.notEqual(repeated.data,l0.data);
  const r=launch([l0,repeated]);
  assert.equal(r.rows[1].reason,'reused-decoded-pixels');
  assert.equal(r.rows[1].screenShift,undefined);
  assert.equal(r.state,'inconclusive');
});

test('equally good lookalikes and exact search-edge positions are not identified as the target',()=>{
  const tied=launch([l0,makeFrame(200,{subject:[-6,0],alt:[6,0]})]);
  assert.equal(tied.rows[1].reason,'ambiguous-translation');
  assert.equal(tied.rows[1].target.runnerUpGap,0);
  const edge=launch([l0,makeFrame(200,{subject:[8,0]})]);
  assert.equal(edge.rows[1].reason,'match-at-search-edge');
  assert.equal(edge.rows[1].screenShift,undefined);
});

test('a destroyed target, a bad PNG and reappearance all keep uncertainty separate from consecutive matches',()=>{
  const missing=makeFrame(300,{subject:null});
  const bad={...makeFrame(400,{subject:[4,0]}),data:l0.data.slice(0,-12)+'AAAAAAAAAAAA'};
  const r=launch([l0,l1,missing,bad,makeFrame(500,{subject:[3,-1],variation:1})]);
  assert.equal(r.state,'inconclusive');
  assert.deepEqual(r.rows.map(x=>x.state),['reference','matched','inconclusive','inconclusive','matched']);
  assert.equal(r.rows[2].reason,'template-not-matched');
  assert.equal(r.rows[3].reason,'unreadable-frame-png');
  assert.deepEqual(r.spans,[{first:0,last:1},{first:4,last:4}]);
  assert.deepEqual(r.rows[4].relativeShift,[3,-1]);
});

test('flat templates and control brightness changes do not become confident translation',()=>{
  const flat=launch([makeFrame(100,{flat:true}),l1]);
  assert.equal(flat.reason,'low-target-texture');
  const wash=launch([l0,makeFrame(200,{subject:[1,0],light:45})]);
  assert.equal(wash.rows[1].reason,'control-unconfirmed');
  assert.equal(wash.rows[1].control.reason,'control-light-shift-too-large');
  const flattened=launch([makeFrame(100,{focus:true}),makeFrame(200,{focus:true,subject:[2,0],flat:true})],
    {minTexture:3,maxError:30});
  assert.equal(flattened.rows[1].reason,'low-template-correlation');
});

test('crop, decode-size and work limits fail closed without taking a shorter search',()=>{
  for(const [frames,options] of [
    [[l0,l1],{target:[1,1,9,9],control:undefined}],
    [[l0,{...l1,width:79}],{}],
    [[l1,l0],{}],
  ]) assert.throws(()=>launch(frames,options),/capture.patchTrack:/);
  const overBudget=Array.from({length:12},(_,i)=>({...l0,clockMs:i+1}));
  assert.throws(()=>launch(overBudget,{target:[49,16,79,40],control:[16,16,48,40],radius:16,controlRadius:16}),
    /tracking budget exceeds/);
  const oversized=launch([l0,makeFrame(200,{camera:[-2,0],subject:[-1,0]})],{target:[8,32,18,42]});
  assert.equal(oversized.reason,'low-target-texture');
});

test('real disconnected MCP measures subject-only image shift and withholds an ambiguous duplicate',{timeout:45_000},async()=>{
  const name='auteur-offline-patch-track-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const{call,close}=await import('../mcp-call.mjs');
  async function ask(tool,args) {
    const r=await call(tool,args),t=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,t);
    assert.equal(r._meta.requests,0,t);
    assert.equal(r.content.length,1,t);
    assert.doesNotMatch(t,/\(cut:|nested too deep|iVBOR/);
    return t;
  }
  try{
    assert.match(await ask('help',{goal:'capture.patchTrack'}),/distinctive|textured target/);
    assert.match(await ask('run',{code:checks[0].code}),/=> true/);
    const frames=[l0,l1,makeFrame(300,{subject:[-6,0],alt:[6,0]})];
    const t=await ask('run',{code:'return capture.patchTrack('+JSON.stringify({frames,target,control,radius:8,controlRadius:5})+')'});
    const r=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    claims(r);
    assert.deepEqual(r.rows[1].screenShift,[5,1]);
    assert.deepEqual(r.rows[1].relativeShift,[3,2]);
    assert.equal(r.rows[2].reason,'ambiguous-translation');
    assert.equal(r.rows[2].screenShift,undefined);
    assert.equal(r.state,'inconclusive');
  }finally{close();}
});
