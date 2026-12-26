import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {prepareSetTransferBundle,verifySetTransferBundle} from '../export/export-set-performance.mjs';
import {performanceDigest} from '../../mcp/lang/modules/performance_bridge.mjs';
const ax=d=>[0,0,Math.sin(d*Math.PI/360),Math.cos(d*Math.PI/360)],axis=[0,0,1],
  point=([x,y,z])=>[3-y,2+x,z+.1];
function spec(){
  const rig={root:{parent:null},shoulder:{parent:'root',offset:[0,0,0]},elbow:{parent:'shoulder',offset:[.4,0,0]},
    hand:{parent:'elbow',offset:[.35,0,0]},heel:{parent:'root',offset:[0,-.1,-.8]}};
  const W=[.75*Math.cos(Math.PI/6),.05*Math.sin(Math.PI/6),1.3], F=[0,-.1,.5],W2=point(W),F2=point(F);
  const targetRig=structuredClone(rig);targetRig.elbow.offset=[.44,0,0];targetRig.hand.offset=[.36,0,0];
  for(const name of ['shoulder','elbow','hand'])targetRig[name].axes=[{axis,minDeg:-105,maxDeg:105}];
  const box={torso:{joint:'root',min:[-.13,-.11,-.26],max:[.13,.11,.26]},palm:{joint:'hand',min:[-.07,-.04,-.04],max:[.07,.04,.04],colour:'#60ad48'}};
  const frame=(atS)=>({atS,root:[0,0,1.3],rotations:{shoulder:ax(30),elbow:ax(-60),hand:ax(30)}});
  return {name:'Opposite gallery handle',clock:{fps:'24/1',frames:13},
    match:{marks:{apron:{from:[0,0,0],to:point([0,0,0])},wing:{from:[3,0,0],to:point([3,0,0])},
      back:{from:[0,2,0],to:point([0,2,0])},witness:{from:[3,2,0],to:point([3,2,0]),check:true}}},
    source:{take:{rig,frames:[frame(0),frame(.5)]},sockets:{handle:{keys:[[0,W],[12,W]],toward:[1,0,0]},
      heel:{keys:[[0,F],[12,F]]}},proxy:{roles:box,view:{pos:[1,-4,2],target:[0,0,1],fov:48}}},
    destination:{rig:targetRig,sockets:{handle:{keys:[[0,[W2[0],W2[1]+.02,W2[2]]],[6,[W2[0],W2[1]+.12,W2[2]]],[12,[W2[0],W2[1]+.02,W2[2]]]],toward:[0,1,0]},
      heel:{keys:[[0,F2],[12,F2]]}},proxy:{roles:box,view:{pos:[5,-2,2],target:[3,2,1.2],fov:48}}},
    contacts:[{id:'palm_seat',joint:'hand',socket:'handle',positionM:.013,localDirection:[1,0,0],angleDeg:2},
      {id:'heel_hold',joint:'heel',socket:'heel',positionM:.006}]};
}
const cli='tools/export/export-set-performance.mjs';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const hash=b=>createHash('sha256').update(b).digest('hex');
function run(args){return spawnSync(process.execPath,[cli,...args],{encoding:'utf8'});}
function withFixture(fn,modify=x=>x){
  const dir=mkdtempSync(join(tmpdir(),'set-performance-bundle-')),input=join(dir,'spec.json'),out=join(dir,'out');
  writeFileSync(input,JSON.stringify(modify(spec())));
  try{fn({dir,input,out});}finally{rmSync(dir,{recursive:true,force:true});}
}

test('round-trips an offline source/failure/repair proof with aligned exact images, guards and portable keys',()=>{
  withFixture(({input,out})=>{
    const cliResult=run(['--spec',input,'--out',out,'--include-recipe']);
    assert.equal(cliResult.status,0,cliResult.stderr);
    const review=read(join(out,'manifest.json')),E=read(join(out,'frame-evidence.json')),K=read(join(out,'retargeted-keys.json'));
    assert.equal(review.state,'authored-proxy-transfer-ready');assert.deepEqual(review.repairFrames,[6]);
    assert.deepEqual(E.sections.map(s=>s.imageState),['proxy-reviewed','failed-review','failed-review','proxy-reviewed']);
    assert.ok(E.sections.every(s=>s.frames.length===13&&s.tiles.map(t=>t.frame).includes(6)));
    const moved=E.repairs.find(x=>x.guard==='palm_seat');
    assert.ok(moved.beforePositionM>.1&&moved.afterPositionM<.004);
    const heel=E.repairs.find(x=>x.guard==='heel_hold');
    assert.equal(heel.beforePositionM,0);assert.equal(heel.afterPositionM,0);
    assert.deepEqual(K.retargetedKeys.frames.map(x=>x.atS),[0,.25,.5]);
    assert.equal(K.destinationPackage.sha256,review.destinationPackageSha256);
    for(const f of review.files)assert.equal(hash(readFileSync(join(out,f.path))),f.sha256);
    for(const bytes of E.sections.map(s=>readFileSync(join(out,s.imagePath))))assert.ok(bytes.includes(Buffer.from('NOT GAME CAPTURE')));
    const replay=run(['--verify',out,'--replay']);
    assert.equal(replay.status,0,replay.stderr);assert.equal(JSON.parse(replay.stdout).replayed,true);
    assert.equal(JSON.parse(replay.stdout).sha256,review.sha256);
  });
});

test('refuses ordinary export after a blocked transfer and keeps negative evidence only when explicitly selected',()=>{
  withFixture(({input,out})=>{
    const gated=run(['--spec',input,'--out',out]);
    assert.equal(gated.status,2);assert.equal(existsSync(out),false);
    const inspected=run(['--spec',input,'--out',out,'--inspect-failed']);
    assert.equal(inspected.status,2,inspected.stderr);
    const m=read(join(out,'manifest.json')),f=read(join(out,'frame-evidence.json'));
    assert.equal(m.state,'failed-transfer-review');assert.equal(existsSync(join(out,'retargeted-keys.json')),false);
    assert.ok(f.sections.some(x=>x.imageState==='failed-review'));
    assert.equal(verifySetTransferBundle(out).state,'verified-authored-bundle');
  },s=>({...s,maxRepairKeys:0}));
});

test('rejects altered image bytes and does not overwrite an existing destination',()=>{
  withFixture(({input,out})=>{
    const first=run(['--spec',input,'--out',out]);assert.equal(first.status,0,first.stderr);
    const m=read(join(out,'manifest.json'));
    const repeat=run(['--spec',input,'--out',out]);assert.equal(repeat.status,1);
    assert.equal(read(join(out,'manifest.json')).sha256,m.sha256);
    const path=join(out,'target-01-failed.png'),bytes=readFileSync(path);bytes[bytes.length-5]^=1;writeFileSync(path,bytes);
    assert.throws(()=>verifySetTransferBundle(out),/entry digest changed/);
  });
});

test('rejects a rehashed but semantically detached image tile witness',()=>{
  withFixture(({input,out})=>{
    assert.equal(run(['--spec',input,'--out',out]).status,0);
    const manifest=read(join(out,'manifest.json')),ev=read(join(out,'frame-evidence.json'));
    ev.sections[1].tiles[0].poseSha256='0'.repeat(64);
    const bytes=Buffer.from(JSON.stringify(ev,null,2)+'\n');
    writeFileSync(join(out,'frame-evidence.json'),bytes);
    const e=manifest.files.find(x=>x.path==='frame-evidence.json');e.sha256=hash(bytes);e.bytes=bytes.length;
    delete manifest.sha256;manifest.sha256=performanceDigest(manifest);
    writeFileSync(join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
    assert.throws(()=>verifySetTransferBundle(out),/tile does not match/);
  });
});

test('rejects rehashed detached proxy role labels and replay refuses plausible but wrong counts',()=>{
  withFixture(({input,out})=>{
    assert.equal(run(['--spec',input,'--out',out,'--include-recipe']).status,0);
    const manifest=read(join(out,'manifest.json')),E=read(join(out,'frame-evidence.json')),file='frame-evidence.json';
    function replace(e){
      const b=Buffer.from(JSON.stringify(e,null,2)+'\n');writeFileSync(join(out,file),b);
      const f=manifest.files.find(x=>x.path===file);f.sha256=hash(b);f.bytes=b.length;
      delete manifest.sha256;manifest.sha256=performanceDigest(manifest);
      writeFileSync(join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
    }
    const role=structuredClone(E),t=role.sections[1].tiles[0];
    t.counts.foreign=t.counts.palm;delete t.counts.palm;replace(role);
    assert.throws(()=>verifySetTransferBundle(out),/detached from exact tile geometry or named roles/);
    const palette=structuredClone(E);palette.sections[1].proxyEvidence.palette[0][1]='#ff0000';replace(palette);
    assert.throws(()=>verifySetTransferBundle(out),/proxy role palette is detached/);
    const invented=structuredClone(E),counts=invented.sections[0].tiles[0].counts;
    [counts.palm,counts.torso]=[counts.torso,counts.palm];replace(invented);
    assert.throws(()=>verifySetTransferBundle(out,{replay:true}),/offline replay did not reproduce/);
  });
});

test('does not silently invent a portable recipe for independent replay',()=>{
  const r=prepareSetTransferBundle(spec());
  assert.equal(r.state,'authored-proxy-transfer-ready');assert.ok(!r.entries.some(x=>x.path==='recipe.json'));
  withFixture(({input,out})=>{
    assert.equal(run(['--spec',input,'--out',out,'--review-frames','0,6,12']).status,0);
    assert.throws(()=>verifySetTransferBundle(out,{replay:true}),/requires the explicit included recipe/);
    assert.equal(verifySetTransferBundle(out).replayed,false);
  });
});
