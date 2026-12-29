import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/av_slate.mjs';
import { sameData } from '../lib/same-data.mjs';

const {avSlate}=install({GtaError:Error}).globals;
const cli=fileURLToPath(new URL('../post/av-slate.mjs',import.meta.url));
function fixture(t) {
  const d=mkdtempSync(join(tmpdir(),'auteur-av-check-'));
  t.after(()=>rmSync(d,{recursive:true,force:true}));
  const spec=join(d,'slate.json'),slate=join(d,'slate.mov');
  const run=args=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:300000});
  const make=s=>{writeFileSync(spec,JSON.stringify(s));return run(['--make','--spec',spec,'--out',slate]);};
  const audit=(file=slate,tol=null)=>run(['--audit',file,...tol===null?[]:['--tolerance-ms',String(tol)]]);
  return {d,slate,make,audit};
}
function decoder(t) {
  for(const program of ['ffmpeg','ffprobe']) {
    const x=spawnSync(program,['-version']);
    if(x.error?.code==='ENOENT') {t.skip(program+' not installed');return false;}
    assert.equal(x.status,0,x.stderr?.toString());
  }
  return true;
}
test('irregular predicted cue times and a chosen injection are kept separate from reality',()=>{
  const p=avSlate.plan({frameRate:'24000/1001',offsetMs:-35,driftPpm:8000});
  assert.equal(p.state,'planned');
  assert.equal(p.captureLatencyVerified,null);
  assert.deepEqual(p.marks.map(x=>x.id),[1,2,4,7]);
  const intervals=p.marks.slice(1).map((x,i)=>x.pictureMs-p.marks[i].pictureMs);
  assert.equal(new Set(intervals).size,3);
  assert.ok(Math.abs((p.marks.at(-1).soundMs-p.marks.at(-1).pictureMs)-(-35+(p.marks.at(-1).pictureMs-p.marks[0].pictureMs)*.008))<1e-8);
  assert.throws(()=>avSlate.plan({frameRate:'24'}),/invalid slate clock/);
});
test('pairs by genuine code identity and bounds signed offset/drift without assuming order or uniform cues',()=>{
  const picture=avSlate.plan().marks.map(x=>({id:x.id,atMs:x.pictureMs}));
  const sound=picture.map(x=>({id:x.id,fromMs:x.atMs+9,toMs:x.atMs+11})).reverse();
  const a=avSlate.audit({picture,sound,toleranceMs:2});
  assert.equal(a.state,'outside');
  assert.equal(a.offsets[0].earliestMs,9);
  assert.equal(a.offsets[0].latestMs,11);
  assert.equal(a.drift.state,'uncertain-sign');
  assert.equal(a.captureLatencyVerified,null);
  assert.equal(avSlate.audit({picture,sound:sound.slice(1)}).state,'inconclusive');
  const repeat=avSlate.audit({picture,sound:[...sound,sound[0]]});
  assert.deepEqual(repeat.duplicates,[{id:7,picture:1,sound:2}]);
  const reordered=structuredClone(sound);reordered[1].fromMs=200;reordered[1].toMs=201;
  assert.equal(avSlate.audit({picture,sound:reordered}).state,'inconclusive');
  const unsure=picture.map(x=>({id:x.id,fromMs:x.atMs+1,toMs:x.atMs+3}));
  assert.equal(avSlate.audit({picture,sound:unsure}).state,'inconclusive');
});

test('real CLI encodes and measures matching coded signals, then detects deliberate editor offset through an independent remux',{timeout:300000},t=>{
  if(!decoder(t))return;
  const {d,slate,make,audit}=fixture(t);
  const x=make({frameRate:'24000/1001'});
  assert.equal(x.status,0,x.stderr);
  assert.ok(existsSync(slate));
  const file=readFileSync(slate),r=audit();
  assert.equal(r.status,0,r.stderr||r.stdout);
  const report=JSON.parse(r.stdout);
  assert.equal(report.state,'within');
  assert.deepEqual(report.picture.map(x=>x.id),[1,2,4,7]);
  assert.deepEqual(report.sound.map(x=>x.id),[1,2,4,7]);
  assert.ok(report.offsets.every(x=>x.earliestMs<=0&&x.latestMs>=0));
  assert.equal(report.drift.state,'uncertain-sign');
  const over=make({offsetMs:120});
  assert.equal(over.status,1);
  assert.match(over.stderr,/EEXIST/);
  sameData(readFileSync(slate),file);
  const late=join(d,'late.mov'),y=spawnSync('ffmpeg',['-hide_banner','-v','error','-i',slate,'-itsoffset','0.085','-i',slate,
    '-map','0:v:0','-map','1:a:0','-c','copy',late],{encoding:'utf8'});
  assert.equal(y.status,0,y.stderr);
  const lag=audit(late);
  assert.equal(lag.status,2,lag.stderr||lag.stdout);
  const z=JSON.parse(lag.stdout);
  assert.equal(z.state,'outside');
  assert.ok(z.offsets.every(t=>t.earliestMs>82&&t.latestMs<88));
});

test('real coded slate detects known injected drift and refuses absence of soundtrack marks',{timeout:300000},t=>{
  if(!decoder(t))return;
  const {d,slate,make,audit}=fixture(t);
  const expected=avSlate.plan({frameRate:'30/1',offsetMs:-42,driftPpm:7000});
  const ar=make({frameRate:'30/1',offsetMs:-42,driftPpm:7000});
  assert.equal(ar.status,0,ar.stderr);
  const r=audit();assert.equal(r.status,2,r.stderr||r.stdout);
  const got=JSON.parse(r.stdout);
  assert.equal(got.state,'outside');
  assert.equal(got.drift.state,'encoded-offset-change');
  assert.ok(got.drift.earliestPpm>6000&&got.drift.latestPpm<8000);
  got.offsets.forEach((v,i)=>{
    const exact=expected.marks[i].soundMs-expected.marks[i].pictureMs;
    assert.ok(v.earliestMs<=exact+.001&&v.latestMs>=exact-.001);
  });
  const mute=join(d,'mute.mov'),x=spawnSync('ffmpeg',['-hide_banner','-v','error','-i',slate,'-map','0:v:0','-map','0:a:0',
    '-af','volume=0','-c:v','copy','-c:a','pcm_s16le',mute],{encoding:'utf8'});
  assert.equal(x.status,0,x.stderr);
  const empty=audit(mute);
  assert.equal(empty.status,2,empty.stderr||empty.stdout);
  assert.equal(JSON.parse(empty.stdout).state,'inconclusive');
  assert.ok(JSON.parse(empty.stdout).missing.every(w=>w.sound&&!w.picture));
  const mask=join(d,'mask.mov'),y=spawnSync('ffmpeg',['-hide_banner','-v','error','-i',slate,'-map','0:v:0','-map','0:a:0',
    '-vf','drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill','-c:v','png','-threads','1','-c:a','copy',mask],{encoding:'utf8'});
  assert.equal(y.status,0,y.stderr);
  const blind=audit(mask);
  assert.equal(blind.status,2,blind.stderr||blind.stdout);
  assert.ok(JSON.parse(blind.stdout).missing.every(w=>!w.sound&&w.picture));
});

test('actual disconnected MCP exposes auditable signed synthetic witnesses without game requests',{timeout:300000},async t=>{
  const id='auteur-av-slate-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  const h=await client.call('help',{goal:'avSlate.audit'});
  assert.match(h.content[0].text,/unique coded slate witnesses/);
  const r=await client.call('run',{code: `
      const p=avSlate.plan();
      const picture=p.marks.map(m=>({id:m.id,atMs:m.pictureMs}));
      const sound=picture.map(x=>({id:x.id,fromMs:x.atMs+9,toMs:x.atMs+11}));
      const r=avSlate.audit({picture,sound});
      return [r.state,r.offsets.length,r.offsets[0].earliestMs,r.offsets[0].latestMs,r.captureLatencyVerified];`});
  const txt=r.content.find(x=>x.type==='text').text;
  assert.equal(!!r.isError,false,txt);
  assert.equal(r._meta.requests,0);
  assert.match(txt,/=> \["outside",4,9,11,null\]/);
});
