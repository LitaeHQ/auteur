import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { dirname,join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { python } from '../python.mjs';
import { createHash,randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/delivery_bag.mjs';
import { packDeliveryBag } from '../post/pack-delivery-bag.mjs';
import { exportEditorialOtio } from '../export/export-edit-otio.mjs';
import { renderBinauralPreview } from '../post/render-binaural-preview.mjs';
import { sameData } from '../lib/same-data.mjs';

const cli=fileURLToPath(new URL('../post/pack-delivery-bag.mjs',import.meta.url));
const h=install({GtaError:Error}).globals.deliveryBag,sha=b=>createHash('sha256').update(b).digest('hex');
const encode=x=>Buffer.from(JSON.stringify(x));
function dry(){
  const b=Buffer.alloc(64);
  b.write('RIFF',0);b.writeUInt32LE(56,4);b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(48000,24);
  b.writeUInt32LE(96000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
  b.write('data',36);b.writeUInt32LE(20,40);b.writeInt16LE(4000,44);
  return b;
}
function assemble() {
  const src=dry(),notes=Buffer.from('# Stage review note\n','utf8');
  // A real export from Auteur; the draft source itself has opaque source-media
  // role and is not purported to be decoded media in this unit fixture.
  const edit={format:'auteur.editorial-turnover/1',name:'Arrival',edit:{fps:24,sources:{wide:{fps:24,frames:40}},
    segments:[{id:'door',source:'wide',outputFrames:6,pins:[{at:0,frame:1},{at:6,frame:7}]}]},media:{wide:{file:'sources/take.mov',frames:40}}};
  const turn=exportEditorialOtio(edit),timeline=encode(turn.otio);
  assert.equal(turn.report.state,'exported',JSON.stringify(turn.report));
  const row=az=>[az,[1,3],[[.4,.15],[.4,.15]]];
  const scene={format:'auteur.binaural-preview/1',sampleRate:48000,durationMs:20,
    hrir:{id:'author',provenance:'authored',rows:[0,60,120,180,240,300,360].map(row),
      checks:[{row:row(30),maxDelayErrorSamples:.1,maxTapError:.01},{row:row(150),maxDelayErrorSamples:.1,maxTapError:.01}]},
    listener:[[0,0,0,0],[20,0,0,0]],sources:[{id:'door',path:[[0,1,1],[20,1,1]]}]};
  const q=renderBinauralPreview({format:'auteur.binaural-render/1',scene,audio:{door:{file:'door.wav'}}},()=>src);
  assert.equal(q.report.state,'rendered');
  const files=new Map([['assets/dry.wav',src],['assets/take.mov',Buffer.from('opaque named source bytes')],
    ['cut.otio',timeline],['sound.wav',q.data],['receipts/sound.json',encode(q.report)],['notes.md',notes]]);
  const rowSpec=(id,role,file,path,extra={})=>({id,role,file,path,sha256:sha(files.get(file)),...extra});
  const entries=[
    rowSpec('dry','source-media','assets/dry.wav','source/dry.wav'),
    rowSpec('practical','source-media','assets/take.mov','picture/sources/take.mov'),
    rowSpec('timeline','editorial-timeline','cut.otio','picture/scene.otio',{dependsOn:['practical']}),
    rowSpec('headphone','binaural-wave','sound.wav','sound/preview.wav',{dependsOn:['dry'],evidence:'headphone-proof'}),
    rowSpec('headphone-proof','technical-receipt','receipts/sound.json','receipts/preview.json'),
    rowSpec('notes','production-notes','notes.md','notes.md'),
  ];
  return {spec:{format:'auteur.delivery-bag/1',title:'Night arrival',revision:'cut-07',intent:'technical-review',
    requiredRoles:['editorial-timeline','binaural-wave','production-notes'],entries},files};
}
const pack=(a)=>packDeliveryBag(a.spec,name=>a.files.get(name));
const file=(a,id)=>a.spec.entries.find(x=>x.id===id);
const update=(a,id,b)=>{const n=file(a,id);a.files.set(n.file,b);n.sha256=sha(b);};

test('manifest planning catches cycles, layout collisions, special names, and missing receipts without reading files',()=>{
  const a=assemble(),p=h.plan(a.spec);
  assert.equal(p.state,'planned');assert.equal(p.integrityVerified,null);
  assert.ok(p.order.indexOf('dry')<p.order.indexOf('headphone'));
  assert.ok(!JSON.stringify(p).includes('assets/take.mov'));
  file(a,'dry').dependsOn=['headphone'];
  assert.match(JSON.stringify(h.plan(a.spec).issues),/dependency-cycle/);
  delete file(a,'dry').dependsOn;delete file(a,'headphone').evidence;
  assert.match(JSON.stringify(h.plan(a.spec).issues),/missing-required-technical-receipt/);
  file(a,'dry').path='../dry.wav';assert.throws(()=>h.plan(a.spec),/local\/package path/);
  file(a,'dry').path='NUL.wav';assert.throws(()=>h.plan(a.spec),/local\/package path/);
  file(a,'dry').path='Picture/dry.wav';assert.throws(()=>h.plan(a.spec),/directory casing/);
  let count=0;
  Object.defineProperty(a.spec.entries[0],'file',{get(){count++;return 'foo.wav';},enumerable:true});
  assert.throws(()=>h.plan(a.spec),/plain own data/);assert.equal(count,0);
});

test('bag integrity binds actual timeline media and hash-based input/output evidence without promoting authorship or game claims',()=>{
  const a=assemble(),x=pack(a);
  assert.equal(x.report.state,'packed',JSON.stringify(x.report));
  assert.equal(x.report.integrityVerified,true);assert.equal(x.report.authorshipVerified,null);assert.equal(x.report.gameVerified,null);
  assert.deepEqual(x.report.timelines,[{id:'timeline',media:['practical']}]);
  assert.deepEqual(x.report.evidence,[{entry:'headphone',receipt:'headphone-proof',claim:'synthetic-ear-response',
    subjectSha256:file(a,'headphone').sha256,boundInputSha256:[file(a,'dry').sha256]}]);
  const shuffled=structuredClone(a.spec);
  shuffled.entries.reverse();shuffled.requiredRoles.reverse();
  sameData(packDeliveryBag(shuffled,name=>a.files.get(name)).data,x.data);
  const old=a.files.get(file(a,'headphone').file),later=Buffer.from(old);
  later[50]^=1;a.files.set(file(a,'headphone').file,later);
  assert.equal(pack(a).report.issues[0].reason,'supplied-source-hash-mismatch');
  update(a,'headphone',later);
  assert.equal(pack(a).report.issues[0].reason,'stale-receipt-subject');
  update(a,'headphone',old);
  const src=Buffer.from(a.files.get(file(a,'dry').file));src[46]^=1;
  update(a,'dry',src);
  assert.equal(pack(a).report.issues[0].reason,'receipt-input-not-bound-to-declared-source');
});

test('never follows external OTIO paths and requires its relative references to be closed by declared media',()=>{
  const a=assemble();file(a,'practical').path='picture/take.mov';
  assert.equal(pack(a).report.issues[0].reason,'timeline-reference-not-in-bag');
  file(a,'practical').path='picture/sources/take.mov';delete file(a,'timeline').dependsOn;
  assert.equal(pack(a).report.issues[0].reason,'timeline-reference-not-declared-media-input');
  const o=JSON.parse(a.files.get('cut.otio')),c=o.tracks.children[0].children[0];
  const ref=c.media_references[c.active_media_reference_key];
  ref.target_url='https://example.invalid/take.mov';
  update(a,'timeline',encode(o));
  assert.equal(pack(a).report.issues[0].reason,'unsupported-external-timeline-reference');
  c.media_references[c.active_media_reference_key]={OTIO_SCHEMA:'MissingReference.1'};
  update(a,'timeline',encode(o));
  assert.ok(pack(a).report.issues.some(f=>f.reason==='timeline-has-unresolved-placeholder'));
  a.spec.intent='draft';
  assert.equal(pack(a).report.state,'packed');
});

const verify=String.raw`
import hashlib,json,sys,tarfile
from pathlib import PurePosixPath
with tarfile.open(sys.argv[1]) as t:
    assert all(x.isfile() and x.mtime==0 and x.uid==0 and x.gid==0 and x.mode==0o644 for x in t.getmembers())
    data={n:t.extractfile(n).read() for n in t.getnames()}
    assert len(data)==len(t.getnames())
    assert data["bagit.txt"]==b"BagIt-Version: 1.0\nTag-File-Character-Encoding: UTF-8\n"
    def manifest(name):
        got=set()
        for row in data[name].decode("utf-8").splitlines():
            sha,path=row.split("  ",1)
            assert path not in got
            assert hashlib.sha256(data[path]).hexdigest()==sha
            got.add(path)
        return got
    payload=manifest("manifest-sha256.txt")
    assert payload=={x for x in data if x.startswith("data/")} and len(payload)==6
    tags=manifest("tagmanifest-sha256.txt")
    assert tags==set(data)-payload-{"tagmanifest-sha256.txt"}
    assert ("Payload-Oxum: "+str(sum(len(data[p]) for p in payload))+".6") in data["bag-info.txt"].decode()
    graph=json.loads(data["auteur-graph.json"])
    shot="data/picture/scene.otio"
    edit=json.loads(data[shot])
    clip=edit["tracks"]["children"][0]["children"][0]
    ref=clip["media_references"][clip["active_media_reference_key"]]["target_url"]
    assert str(PurePosixPath(shot).parent/ref) in payload
    assert graph["timelines"]==[{"id":"timeline","media":["practical"]}]
    assert graph["provenance"]["gameVerified"] is None
    try:
        import opentimelineio as otio
    except ModuleNotFoundError:
        pass
    else:
        timeline=otio.adapters.read_from_string(data[shot].decode("utf-8"))
        assert timeline.tracks[0][0].media_reference.target_url==ref
        print("OpenTimelineIO independently read the packaged edit")
print("verified tags, 6 payload files, 1 timeline link")
`;
test('real CLI writes deterministic BagIt USTAR; independent Python verifies both manifests, completeness and relative edit links',{timeout:300000},t=>{
  const dir=mkdtempSync(join(tmpdir(),'auteur-delivery-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const a=assemble(),spec=join(dir,'bag.json'),source=join(dir,'review.tar'),failed=join(dir,'refused.tar'),py=join(dir,'verify.py');
  for(const [name,bytes] of a.files){const path=join(dir,name);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,bytes);}
  const run=o=>spawnSync(process.execPath,[cli,'--spec',spec,'--out',o],{encoding:'utf8'});
  writeFileSync(spec,JSON.stringify({...a.spec,entries:a.spec.entries.map(n=>n.id==='notes'?{...n,sha256:'b'.repeat(64)}:n)}));
  const fail=run(failed);assert.equal(fail.status,2,fail.stderr+fail.stdout);assert.ok(!existsSync(failed));
  writeFileSync(spec,JSON.stringify(a.spec));
  const b=run(source);assert.equal(b.status,0,b.stderr+b.stdout);
  const got=readFileSync(source),report=JSON.parse(b.stdout);
  assert.equal(sha(got),report.sha256);
  assert.equal(run(source).status,1);sameData(readFileSync(source),got);
  writeFileSync(py,verify);
  const x=spawnSync(python(),[py,source],{encoding:'utf8',timeout:300000});
  if(x.error?.code==='ENOENT') return t.diagnostic('Python not installed; exact deterministic TAR bytes, local checks and CLI exercised');
  assert.equal(x.status,0,x.stdout+'\n'+x.stderr);assert.match(x.stdout,/verified tags, 6 payload files, 1 timeline link/);
});

test('real disconnected MCP finds delivery planning without reading package bytes or reaching the game',{timeout:300000},async t=>{
  const id='auteur-delivery-bag-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  assert.match((await client.call('help',{goal:'deliveryBag.plan'})).content[0].text,/reproducible production bag/);
  const r=await client.call('run',{code:'const p=deliveryBag.plan('+JSON.stringify(assemble().spec)+');return [p.state,p.entries.length,p.integrityVerified,p.gameVerified];'});
  const txt=r.content.find(x=>x.type==='text').text;
  assert.equal(!!r.isError,false,txt);assert.equal(r._meta.requests,0);
  assert.match(txt,/=> \["planned",6,null,null\]/);
});
