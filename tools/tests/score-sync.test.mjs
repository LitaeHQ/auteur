import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash,randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/score_sync.mjs';
import { install as makeEdit } from '../../mcp/lang/modules/edit_time.mjs';
import { exportScoreMidi } from '../export/export-score-midi.mjs';

const fps={num:24000,den:1001};
const globals=makeEdit({GtaError:Error}).globals;
const tools=install({GtaError:Error,globals}).globals.scoreSync;
const cli=fileURLToPath(new URL('../export/export-score-midi.mjs',import.meta.url));
const spec=()=>({format:'auteur.score-sync/1',title:'Night arrival',fps,
  anchors:[{id:'start',frame:0,tick:0},{id:'cut',frame:48,tick:3840},{id:'end',frame:120,tick:7680}],
  checks:[{id:'door',frame:84,tick:5760,toleranceUs:1}],
  meter:[{tick:0,beats:4,unit:4},{tick:3840,beats:7,unit:8,metronomeClocks:24}],
  tracks:[
    {name:'Electric keys',channel:1,program:4,notes:[
      {tick:3600,length:240,pitch:57,velocity:85},
      {tick:3840,length:1920,pitch:57,velocity:100},
      {tick:3840,length:1920,pitch:60,velocity:75},
      {tick:5760,length:1920,pitch:64,velocity:84},
    ]},
    {name:'Percussion',channel:10,notes:[{tick:5760,length:240,pitch:36,velocity:99}]},
  ]});
const picture=frames=>({fps:24000/1001,sources:{wide:{fps:24,frames:180},close:{fps:24,frames:180}},
  segments:[{id:'intro',source:'wide',outputFrames:frames,holdFrame:10},
    {id:'doorway',source:'close',outputFrames:120-frames,holdFrame:20}]});
const spotted=()=>{
  const s=spec();
  s.anchors=[{id:'start',tick:0,segment:'intro'},
    {id:'cut',tick:3840,segment:'doorway'},{id:'end',tick:7680,segment:'doorway',edge:'end'}];
  // Deliberately keep this non-fitting point tied to a separate picture event after a recut.
  s.checks=[{id:'door',tick:5760,segment:'doorway',edge:'end',offsetFrames:-36,toleranceUs:100}];
  return s;
};

test('conforms exact 24000/1001 frames with 4/4 to 7/8 and independent hit; exports same original bytes',()=>{
  const s=spec(),p=tools.plan(s);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.equal(p.musicalTimingVerified,null);
  assert.deepEqual(p.anchors.map(x=>x.encodedUs),[0,2002000,5005000]);
  assert.deepEqual(p.tempo.map(t=>t.usPerQuarter),[500500,750750]);
  assert.equal(p.checks[0].encodedUs,3503500);
  assert.equal(p.checks[0].errorUs,0);
  assert.equal(p.notes,5);
  assert.equal(p.tracks[1].program,null);
  assert.equal(p.meter[1].unit,8);
  const x=tools.midi(p),d=Buffer.from(x.base64,'base64');
  assert.equal(d.toString('ascii',0,4),'MThd');
  assert.equal(d.readUInt16BE(8),1);
  assert.equal(d.readUInt16BE(10),3);
  assert.equal(x.sha256,createHash('sha256').update(d).digest('hex'));
  p.tempo[0].usPerQuarter=1;p.meter[0].unit=298;p.tracks[0].notes=0;
  s.tracks[0].notes[0].length=999;
  assert.equal(tools.midi(p).base64,x.base64);
  assert.throws(()=>tools.midi({...p}),/original successful/);
});

test('rejects 1/3 microsecond at strict zero rather than rounding it away; permits bounded fit otherwise',()=>{
  const s=spec();s.anchors[1].frame=47;s.checks=[];s.maxStepBpm=60;
  const p=tools.plan({...s,anchorToleranceUs:0});
  assert.equal(p.reason,'anchor-quantization-exceeds-tolerance');
  assert.equal(p.failure.id,'cut');assert.equal(p.failure.errorUs,.333333);
  const good=tools.plan({...s,anchorToleranceUs:1});
  assert.equal(good.state,'planned');assert.ok(good.maxAnchorErrorUs<1);
  assert.deepEqual(good.tempo.map(x=>x.usPerQuarter),[490073,761177]);
});

test('preserves editable musical placement when cuts move but blocks held-out picture mismatch on a recut',()=>{
  const e=globals.editTime.plan(picture(48)),s=spotted(),m=tools.forEdit(e,s);
  assert.equal(m.state,'planned');
  assert.equal(m.source,'supplied-edit-plan');
  assert.deepEqual(m.anchors.map(p=>p.frame),[0,48,120]);
  assert.deepEqual(exportScoreMidi({edit:picture(48),score:s}).data,Buffer.from(tools.midi(m).base64,'base64'));
  const r=tools.forEdit(globals.editTime.plan(picture(49)),s);
  assert.equal(r.reason,'held-out-picture-hit-missed');
  assert.equal(r.failure.id,'door');
  assert.ok(r.failure.errorUs>20000);
  assert.throws(()=>tools.midi(r),/original successful/);
  assert.throws(()=>tools.forEdit({...e},s),/original planned edit/);
  assert.throws(()=>tools.forEdit(e,{...s,fps:24}),/does not match/);
});

test('rejects impossible tempo, sudden acceleration, falsely independent witness and displaced score endpoint',()=>{
  const s=spec();
  const x=structuredClone(s);x.anchors[1].frame=8;
  assert.equal(tools.plan(x).reason,'tempo-outside-range');
  const y=tools.plan({...s,maxStepBpm:25});
  assert.equal(y.reason,'tempo-step-too-large');
  assert.equal(y.failure.to,'end');
  const f=structuredClone(s);f.checks[0].tick=f.anchors[1].tick;
  assert.throws(()=>tools.plan(f),/unique spot/);
  const e=globals.editTime.plan(picture(48)),r=spotted();
  r.anchors.at(-1).offsetFrames=-1;
  assert.throws(()=>tools.forEdit(e,r),/exclusive end/);
  assert.throws(()=>tools.plan({...s,meter:[s.meter[0],{...s.meter[1],tick:3000}]}),/prior bar grid/);
});

test('rejects collision-prone MIDI states and accessor callbacks, while true polyphony is accepted',()=>{
  const s=spec(),x=structuredClone(s);
  x.tracks[0].notes[1].tick=3700;
  assert.throws(()=>tools.plan(x),/overlapping same-pitch/);
  s.tracks[1].channel=1;
  assert.throws(()=>tools.plan(s),/channel once/);
  const y=spec();y.tracks[1].program=20;
  assert.throws(()=>tools.plan(y),/percussion/);
  const z=spec();z.tracks[1].notes[0].length=7680;
  assert.throws(()=>tools.plan(z),/exceeds score/);
  let count=0;
  const nxt=spec();
  Object.defineProperty(nxt.anchors[0],'frame',{get(){count++;return 0;},enumerable:true});
  assert.throws(()=>tools.plan(nxt),/plain own data/);
  assert.equal(count,0);
});

// Java Sound is a separate SMF parser with independent duration calculation and no synth device.
const java=`
import javax.sound.midi.*;
import java.io.File;

class MidiProbe {
  static String hex(byte[] b) {
    StringBuilder s=new StringBuilder();
    for (byte x : b) s.append(String.format("%02x", x & 255));
    return s.toString();
  }
  public static void main(String[] args) throws Exception {
    File f = new File(args[0]);
    MidiFileFormat type = MidiSystem.getMidiFileFormat(f);
    Sequence seq = MidiSystem.getSequence(f);
    Track[] tracks=seq.getTracks();
    System.out.println("FORMAT " + type.getType() + " " + seq.getDivisionType() + " " +
      seq.getResolution() + " " + seq.getTickLength() + " " + seq.getMicrosecondLength() + " " + tracks.length);
    for (int i=0;i<tracks.length;i++) {
      Track t=tracks[i];
      for (int k=0;k<t.size();k++) {
        MidiEvent e=t.get(k);
        MidiMessage m=e.getMessage();
        String prefix=i+" "+e.getTick()+" ";
        if(m instanceof MetaMessage) {
          MetaMessage n=(MetaMessage)m;
          System.out.println(prefix+"META "+n.getType()+" "+hex(n.getData()));
        } else if(m instanceof ShortMessage) {
          ShortMessage n=(ShortMessage)m;
          System.out.println(prefix+"CHANNEL "+n.getCommand()+" "+n.getChannel()+" "+n.getData1()+" "+n.getData2());
        } else throw new IllegalStateException("unknown "+m);
      }
    }
  }
}
`;

test('real CLI writes MIDI once; Java Sound independently parses duration, meter, markers, and notes',{timeout:300000},t=>{
  const d=mkdtempSync(join(tmpdir(),'auteur-score-midi-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
  const src=join(d,'score.json'),mid=join(d,'arrival.mid'),impl=join(d,'MidiProbe.java'),blocked=join(d,'missing.mid');
  const run=o=>spawnSync(process.execPath,[cli,'--spec',src,'--out',o],{encoding:'utf8'});
  writeFileSync(src,JSON.stringify({edit:picture(49),score:spotted()}));
  const fail=run(blocked);
  assert.equal(fail.status,2,fail.stderr);assert.equal(existsSync(blocked),false);
  writeFileSync(src,JSON.stringify({edit:picture(48),score:spotted()}));
  const ok=run(mid);assert.equal(ok.status,0,ok.stderr);
  const saved=readFileSync(mid),repeat=run(mid);
  assert.equal(repeat.status,1,repeat.stderr);
  assert.match(repeat.stderr,/EEXIST/);assert.deepEqual(readFileSync(mid),saved);
  assert.equal(JSON.parse(ok.stdout).sha256,createHash('sha256').update(saved).digest('hex'));
  writeFileSync(impl,java);
  const x=spawnSync('java',[impl,mid],{encoding:'utf8',timeout:300000,env:{...process.env,HOME:d}});
  if(x.error?.code==='ENOENT') return t.diagnostic('Java Sound not installed; CLI and exact timing already exercised');
  const version=spawnSync('java',['-version'],{encoding:'utf8'});
  if(/version "1\.8\./.test(version.stdout+version.stderr))return t.diagnostic('Java runtime unavailable in source-launch mode; CLI and exact timing already exercised');
  assert.equal(x.status,0,x.stdout+'\n'+x.stderr);
  const rows=x.stdout.trim().split(/\r?\n/);
  assert.equal(rows[0],'FORMAT 1 0.0 960 7680 5005000 3');
  assert.deepEqual(rows.slice(1).filter(r=>r.startsWith('0 ')),[
    '0 0 META 3 4e69676874206172726976616c',
    '0 0 META 81 07a314','0 0 META 88 04021808','0 0 META 6 7374617274',
    '0 3840 META 81 0b749e','0 3840 META 88 07031808','0 3840 META 6 637574',
    '0 5760 META 6 646f6f72','0 7680 META 6 656e64','0 7680 META 47 ',
  ]);
  assert.deepEqual(rows.filter(r=>r.startsWith('1 3840 ')),[
    '1 3840 CHANNEL 128 0 57 0','1 3840 CHANNEL 144 0 57 100','1 3840 CHANNEL 144 0 60 75'
  ]);
  assert.ok(rows.includes('1 0 CHANNEL 192 0 4 0'));
  assert.ok(rows.includes('2 5760 CHANNEL 144 9 36 99'));
  assert.ok(!rows.some(r=>r.startsWith('2 0 CHANNEL 192')));
});

test('real disconnected MCP re-spots supplied edit then exposes deterministic editable MIDI with no game requests',{timeout:300000},async t=>{
  const id='auteur-score-sync-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  assert.match((await client.call('help',{goal:'scoreSync.plan'})).content[0].text,/editable MIDI tempo map/);
  const r=await client.call('run',{code:
    'const p = editTime.plan('+JSON.stringify(picture(48))+'); const s = scoreSync.forEdit(p,'+JSON.stringify(spotted())+'); '+
    'const m=scoreSync.midi(s);return [s.state,s.checks[0].errorUs,m.state,m.sha256,m.musicalTimingVerified];'});
  const txt=r.content.find(x=>x.type==='text').text;
  assert.equal(!!r.isError,false,txt);assert.equal(r._meta.requests,0);
  const h=exportScoreMidi({edit:picture(48),score:spotted()}).report.sha256;
  assert.ok(txt.includes('=> ["planned",0,"encoded","'+h+'",null]'),txt);
});
