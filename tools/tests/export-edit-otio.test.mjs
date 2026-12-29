import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { python as pythonCommand } from '../python.mjs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { install as makeTurnover } from '../../mcp/lang/modules/turnover.mjs';
import { exportEditorialOtio as exportEdit } from '../export/export-edit-otio.mjs';
import { sameData } from '../lib/same-data.mjs';

const move=(id,source,frameA,frameB,n,more={})=>({id,source,outputFrames:n,pins:[
  {at:0,frame:frameA},{at:n,frame:frameB}
],...more});
const token='a'.repeat(64);
function scenario() {
  const sources={wide:{fps:24,frames:128},close:{fps:60,frames:128},insert:{fps:24,frames:128}};
  return {format:'auteur.editorial-turnover/1',name:'Window reveal',globalStartFrame:86400,
    edit:{fps:24,sources,segments:[
      move('approach','wide',8,20,12),
      move('original','close',15,30,6),
      move('slow','insert',4,8,12),{id:'pause',source:'insert',outputFrames:6,holdFrame:8},
    ],beats:[{id:'bell',segment:'slow',atFrame:24,sourceFrame:6}]},
    media:{wide:{file:'sources/wide.mov',sourceFrame0:6,mediaStart:177,frames:16},
      close:{file:'sources/close.mxf',mediaStart:3600,frames:100}}};
}
function ready(s=scenario()) {
  const {report}=exportEdit(s),[slow,pause]=report.manifest.slice(-2);
  return {...s,conformed:{
    slow:{file:'conform/slow.mov',planKey:slow.planKey,frames:12},
    pause:{file:'conform/pause.mov',planKey:pause.planKey,frames:6,mediaStart:50},
  },mix:{file:'mix.wav',frames:74000,sampleRate:48000,offsetSamples:2000}};
}
const itemDuration=x=>x.source_range.duration.value/x.source_range.duration.rate;
const selectedTime=x=>x.source_range.start_time.value/x.source_range.start_time.rate;
const ref=x=>x.media_references[x.active_media_reference_key];

test('preserve editable native trims, mixed source FPS, optional mix, and full edit timing',()=>{
  const {otio,report}=exportEdit(ready());
  assert.equal(otio.OTIO_SCHEMA,'Timeline.1');
  assert.equal(otio.global_start_time.value,86400);
  assert.equal(otio.global_start_time.rate,24);
  assert.equal(report.state,'exported');
  assert.equal(report.outputFrames,36);
  assert.equal(report.editorImportVerified,null);
  assert.equal(report.mediaVerified,null);
  assert.equal(report.gameVerified,null);
  assert.deepEqual(report.manifest.map(x=>x.mode),['native','native','retime','hold']);
  const [v,a]=otio.tracks.children;
  assert.equal(v.kind,'Video');
  assert.equal(a.kind,'Audio');
  assert.deepEqual(v.children.map(itemDuration),[.5,.25,.5,.25]);
  assert.equal(v.children.reduce((d,x)=>d+itemDuration(x),0),1.5);
  assert.deepEqual(v.children.map(selectedTime),[179/24,3615/60,0,50/24]);
  assert.deepEqual(v.children.map(x=>ref(x).target_url),['sources/wide.mov','sources/close.mxf','conform/slow.mov','conform/pause.mov']);
  assert.ok(v.children.every(x=>x.effects.length===0));
  assert.equal(v.children[0].metadata.auteur.preconformedDeclared,undefined);
  assert.equal(v.children[2].metadata.auteur.preconformedDeclared,true);
  assert.equal(v.markers[0].name,'bell');
  assert.equal(v.markers[0].marked_range.start_time.value,24);
  assert.equal(v.markers[0].metadata.auteur.sourceFrame,6);
  assert.equal(itemDuration(a.children[0]),1.5);
  assert.equal(selectedTime(a.children[0]),1/24);
});

test('missing ramps and freezes block even with draft placeholders enabled',()=>{
  const first=scenario();
  first.placeholders=true;
  const {otio,report}=exportEdit(first);
  assert.equal(otio,null);
  assert.equal(report.state,'blocked');
  assert.deepEqual(report.blocked,['slow','pause']);
  assert.equal(report.manifest[2].issue,'needs_preconformed_media');
  assert.match(report.manifest[2].planKey,/^[a-f0-9]{64}$/);
  first.conformed={slow:{file:'stale.mov',frames:12,planKey:token},
    pause:{file:'incomplete.mov',frames:5,planKey:report.manifest[3].planKey}};
  const x=exportEdit(first);
  assert.equal(x.otio,null);
  assert.deepEqual(x.report.manifest.slice(-2).map(y=>y.issue),['stale_plan_key','wrong_preconformed_frame_count']);
  first.edit.beats[0].sourceFrame=7;
  assert.notEqual(exportEdit(first).report.manifest[2].planKey,report.manifest[2].planKey);
});

test('uses all cubic intervals: exact unit endpoint ratio can conceal intentional retime',()=>{
  const s=scenario();
  s.edit.segments.splice(1);
  s.edit.beats=[];
  s.edit.segments[0].pins=[
    {at:0,frame:8,rate:.6},{at:12,frame:20,rate:.6}
  ];
  const {otio,report}=exportEdit(s);
  assert.equal(otio,null);
  assert.equal(report.manifest[0].mode,'retime');
  assert.deepEqual(report.manifest[0].sourceRange,[8,20]);
  // The same whole-frame duration without curved tangents is truly native.
  s.edit.segments[0].pins.forEach(x=>delete x.rate);
  assert.equal(exportEdit(s).report.state,'exported');
});

test('previous flow affects the solved curve and invalidates only a changed retime receipt',()=>{
  const s={format:'auteur.editorial-turnover/1',name:'Loop seaming',
    edit:{fps:24,sources:{wide:{fps:24,frames:100}},segments:[
      move('a','wide',0,12,24),
      move('b','wide',12,24,24,{join:'flow'}),
      move('c','wide',24,36,24),
    ]}};
  const a=exportEdit(s).report.manifest;
  s.edit.segments[0].pins[1].rate=.25;
  const b=exportEdit(s).report.manifest;
  assert.notEqual(a[1].planKey,b[1].planKey);
  assert.equal(a[2].planKey,b[2].planKey);
});

test('missing native sources become explicit editorial placeholders only by opt-in',()=>{
  const s=ready();delete s.media.close;
  assert.equal(exportEdit(s).otio,null);
  s.placeholders=true;
  const {otio,report}=exportEdit(s);
  assert.equal(report.state,'draft');
  assert.deepEqual(report.draft,['original']);
  assert.equal(otio.metadata.auteur.draft,true);
  const placeholder=otio.tracks.children[0].children[1];
  assert.equal(ref(placeholder).OTIO_SCHEMA,'MissingReference.1');
  assert.equal(ref(placeholder).target_url,undefined);
  assert.equal(itemDuration(placeholder),.25);
  s.media.wide.frames=1;
  const bad=exportEdit(s);
  assert.equal(bad.otio,null);
  assert.equal(bad.report.manifest[0].issue,'trim_outside_declared_media');
});

test('range-checks mix and clips; refuses absolute, remote and traversal links',()=>{
  const sample=ready();
  assert.throws(()=>exportEdit({...sample,mix:{...sample.mix,file:'/absolute.wav'}}),/local mix/);
  sample.mix.frames--;
  assert.equal(exportEdit(sample).report.audio.issue,'mix_is_shorter_than_edit');
  for(const name of ['https://x.test/file.mov','../outside.mov','c:/root/take.mov','dir%2Fout.mov','\\\\machine\\video.mov']) {
    assert.throws(()=>exportEdit({...sample,media:{wide:{file:name,frames:180}}}),/simple relative video/);
  }
  sample.conformed.approach={file:'conform/wrong.mov',frames:12,planKey:token};
  assert.throws(()=>exportEdit(sample),/native segment approach must stay editable/);
  const bad=ready();
  bad.media.close.file='SOURCES/WIDE.MOV';
  assert.throws(()=>exportEdit(bad),/conflicting declarations/);
});

test('source cuts must be split explicitly, even when all ranges seem to fit',()=>{
  const s=scenario();
  s.edit.sources.wide.cuts=[14];
  const result=exportEdit(s);
  assert.equal(result.otio,null);
  assert.match(result.report.reason,/source cut/);
});

const reader=`
import json
import sys
import opentimelineio as otio
a=otio.adapters.read_from_file(sys.argv[1])
p,m=a.tracks
frames=lambda t: int(round(t.value_rescaled_to(24)))
print(json.dumps({
   'duration':frames(a.duration()), 'start':frames(a.global_start_time),
   'starts':[frames(p.range_of_child(x).start_time) for x in p],
   'sourceStarts':[int(x.source_range.start_time.value) for x in p],
   'nativeTrimCounts':[int(x.source_range.duration.value) for x in p],
   'mix':frames(m.duration()), 'mixStart':int(m[0].source_range.start_time.value),
   'beat':frames(p.markers[0].marked_range.start_time),
   'retime':p[2].metadata['auteur']['mode'],
}))
`;
test('real CLI reports then writes once; official OTIO reader confirms mixed clocks, locations and tracks',t=>{
  const dir=mkdtempSync(join(tmpdir(),'auteur-editorial-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const cli=fileURLToPath(new URL('../export/export-edit-otio.mjs',import.meta.url));
  const spec=join(dir,'spec.json'),out=join(dir,'assembly.otio');
  const go=(...more)=>spawnSync(process.execPath,[cli,'--spec',spec,...more],{encoding:'utf8'});
  writeFileSync(spec,JSON.stringify(scenario()));
  const check=go(); assert.equal(check.status,2,check.stderr);
  assert.equal(JSON.parse(check.stdout).manifest[2].issue,'needs_preconformed_media');
  assert.equal(go('--out',out).status,2);
  assert.equal(existsSync(out),false);
  writeFileSync(spec,JSON.stringify(ready()));
  const good=go('--out',out);
  assert.equal(good.status,0,good.stderr);
  const before=readFileSync(out);
  const over=go('--out',out);assert.equal(over.status,1);assert.match(over.stderr,/EEXIST/);
  sameData(readFileSync(out),before);
  assert.equal(JSON.parse(before).tracks.children.length,2);
  const python=pythonCommand();
  const base=spawnSync(python,['-c','import opentimelineio'],{encoding:'utf8'});
  if(base.error?.code==='ENOENT'||base.status!==0&&/No module named 'opentimelineio'/.test(base.stderr))
    return t.diagnostic('Official OpenTimelineIO reader not installed; raw JSON checks still passed');
  assert.equal(base.status,0,base.stderr);
  const parsed=spawnSync(python,['-c',reader,out],{encoding:'utf8'});
  assert.equal(parsed.status,0,parsed.stderr);
  assert.deepEqual(JSON.parse(parsed.stdout),{duration:36,start:86400,starts:[0,12,18,30],sourceStarts:[179,3615,0,50],
    nativeTrimCounts:[12,15,12,6],mix:36,mixStart:2000,beat:24,retime:'retime'});
});

test('inspection refuses getters and proxies without evaluating them',()=>{
  const {turnover}=makeTurnover({GtaError:Error}).globals;
  let called=0;
  const s=scenario();
  assert.throws(()=>turnover.inspect(new Proxy(s,{ownKeys(){called++;throw Error('called!');}})),/plain data/);
  assert.throws(()=>turnover.inspect({...s,media:{wide:{get file(){called++;return 'hidden.mov';}}}}),/refuses getters/);
  assert.equal(called,0);
  assert.equal(turnover.inspect(ready()).state,'ready');
  assert.equal(turnover.inspect(s).written,false);
});

test('real disconnected MCP identifies bake requirements; same input becomes ready without opening media',{timeout:300000},async t=>{
  const id='auteur-turnover-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-without-game');
  process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  const h=await client.call('help',{goal:'turnover.inspect'});
  assert.match(h.content[0].text,/preconformed links/);
  const a=await client.call('run',{code:`
    ${'const spec='+JSON.stringify(scenario())+';'}
    const a=turnover.inspect(spec);
    spec.conformed=Object.fromEntries(a.manifest.filter(x=>x.mode!=="native").map(x=>[x.id,{
      file:x.id+".mov", frames:x.outputFrames, planKey:x.planKey,
    }]));
    const b=turnover.inspect(spec);
    return [a.state,a.blocked,b.state,b.outputFrames,b.written,b.mediaVerified];`});
  const message=a.content.find(c=>c.type==='text').text;
  assert.equal(!!a.isError,false,message);
  assert.equal(a._meta.requests,0);
  assert.match(message,/=> \["blocked",\["slow","pause"\],"ready",36,false,null\]/);
});
