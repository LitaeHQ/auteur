import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,readdirSync,existsSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import { python } from '../python.mjs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {inflateSync,crc32} from 'node:zlib';
import {install,firstTakeArchiveDraft} from '../../mcp/lang/modules/first_take.mjs';
import {archiveFirstTake} from '../post/archive-first-take.mjs';
import { sameData } from '../lib/same-data.mjs';

const cli=fileURLToPath(new URL('../post/archive-first-take.mjs',import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
function authored(){
  return {
    format:'auteur.first-take/1',title:'Parcel shadow proof',
    clock:{source:'rehearsal-wide',num:24000,den:1001},
    scene:{boxes:{
      lead:{pos:[0,5,1.3],min:[-.33,-.18,-.43],max:[.33,.18,.43],colour:'#ef8728'},
      control:{pos:[-1.42,5,1.3],min:[-.35,-.18,-.45],max:[.35,.18,.45],colour:'#42d65c'},
      blocker:{pos:[0,2.4,1.3],min:[-.36,-.17,-.55],max:[.36,.17,.55],colour:'#4878f4'}
    },frames:[{frame:12},{frame:13,poses:{lead:{pos:[.05,5,1.3]}}},{frame:14}]},
    views:{
      original:{pos:[0,-5,1.32],target:[-.4,4,1.32],fov:48},
      clear:{pos:[-2.7,-5,1.32],target:[-.45,4,1.32],fov:48},
      risky:{pos:[2.4,-5,1.32],target:[-.35,4,1.32],fov:48}
    },initial:'original',repairs:['risky','clear'],
    checks:[
      {id:'parcel',role:'lead',type:'target',from:12,to:15,minPixels:20,minVisiblePermille:850,safe:[.25,.25,.78,.76]},
      {id:'twin',role:'control',type:'control',from:12,to:15,minPixels:20,minVisiblePermille:850,safe:[.22,.25,.77,.76]}
    ],size:[144,84]
  };
}
function bytesPng(b){
  assert.equal(b.toString('hex',0,8),'89504e470d0a1a0a');
  const w=b.readUInt32BE(16),h=b.readUInt32BE(20),idat=[];
  let label='';
  for(let i=8;i<b.length;){
    const len=b.readUInt32BE(i),j=i+8+len;
    assert.equal(crc32(b.subarray(i+4,j)),b.readUInt32BE(j));
    const k=b.toString('ascii',i+4,i+8),p=b.subarray(i+8,j);
    if(k==='IDAT')idat.push(p);
    if(k==='tEXt')label+=p.toString();
    i=j+4;
  }
  assert.match(label,/AUTEUR OFFLINE PROXY ONLY; NOT GAME CAPTURE/);
  const bytes=inflateSync(Buffer.concat(idat)),stride=w*3+1;
  assert.equal(bytes.length,h*stride);
  return [w,h,bytes,stride];
}
function visibleCounts(b,x0,y0,width,height){
  const [w,h,p,stride]=bytesPng(b);
  assert.ok(x0+width<=w&&y0+height<=h);
  const counts=[0,0];
  for(let y=y0;y<y0+height;y++)for(let x=x0;x<x0+width;x++){
    assert.equal(p[y*stride],0);
    const i=y*stride+1+x*3,r=p[i],g=p[i+1],b=p[i+2];
    if(r>140&&g>72&&g<158&&r>g*1.65&&b<52)counts[0]++;
    if(g>123&&g>2.6*r&&g>2.05*b&&b>41)counts[1]++;
  }
  return counts;
}
function memberBytes(raw){
  const out=new Map();
  for(let i=0;i<raw.length;){
    if(raw.subarray(i,i+512).every(v=>v===0))break;
    const h=raw.subarray(i,i+512),name=h.toString('ascii',0,100).split('\0')[0];
    const length=parseInt(h.toString('ascii',124,136).split('\0')[0],8);
    assert.ok(length>0&&name&&!out.has(name));
    out.set(name,raw.subarray(i+512,i+512+length));i+=512+Math.ceil(length/512)*512;
  }
  return out;
}

test('actual proxy first-take failure, controlled correction choices and sampled original/corrected pixels',()=>{
  let session={images:[]};const {firstTake:p}=install({E:{als:{getStore:()=>session}},GtaError:Error}).globals;
  const input=authored(),first=p.rehearse(input),opt=p.options(first);
  assert.equal(first.state,'proxy-rejected');assert.equal(first.attempt.firstFailure.reason,'occluded');
  assert.equal(first.attempt.firstFailure.visible,0);assert.ok(first.attempt.firstFailure.projected>=40);
  assert.equal(first.media.image,1);assert.equal(session.images.length,1);
  assert.deepEqual(opt.options.map(x=>[x.choice,x.verdict,x.regressions.length]),[['risky','blocked',3],['clear','accepted-for-offline-review',0]]);
  assert.equal(session.images.length,1,'evaluating options did not emit media or write state');
  assert.ok(opt.options[0].regressions.every(x=>x.role==='control'));
  first.attempt.firstFailure.visible=999;input.scene.boxes.lead.pos=[90,90,90];
  assert.equal(p.inspect(first,{role:'lead',frame:13}).rows[0].visible,0);
  const rejected=p.repair(first,'risky',{attach:false});
  assert.equal(rejected.state,'proxy-rejected');assert.equal(rejected.regressions.length,3);assert.equal(rejected.media.image,null);
  assert.throws(()=>p.repair(rejected,'clear'),/original unchanged first take/);
  assert.throws(()=>p.repair(first,'unoffered'),/not authorized/);
  assert.throws(()=>p.repair({...first},'clear'),/original first-take result/);
  const accepted=p.repair(first,'clear');
  assert.equal(accepted.state,'accepted-for-offline-review');assert.equal(accepted.attempt.attemptSha256,opt.options[1].attemptSha256);
  assert.equal(accepted.visualConfirmed,null);assert.equal(accepted.humanReview,null);
  assert.equal(accepted.liveConfirmed,null);assert.equal(accepted.betweenFrames,null);
  assert.equal(accepted.media.image,2);assert.equal(session.images.length,2);
  const media=session.images.map(x=>Buffer.from(x.data,'base64'));
  assert.equal(sha(media[0]),accepted.baseline.artifact.sha256);assert.equal(sha(media[1]),accepted.attempt.artifact.sha256);
  const rows=p.inspect(accepted).rows,prior=p.inspect(first).rows;
  for(let i=0;i<3;i++){
    const [x,y,w,h]=[4+i*148,17,144,84];
    assert.deepEqual(visibleCounts(media[0],x,y,w,h),prior.slice(i*2,i*2+2).map(o=>o.visible));
    assert.deepEqual(visibleCounts(media[1],x,y,w,h),rows.slice(i*2,i*2+2).map(o=>o.visible));
  }
  session={images:[]};
  assert.throws(()=>p.inspect(accepted),/this script/);
});

test('coverage gaps, malformed rational clocks, missing controls and non-inert authoring fail before attachment',()=>{
  const s={images:[]},p=install({s,GtaError:Error}).globals.firstTake;
  const a=authored();a.scene.frames[1].frame=15;
  assert.throws(()=>p.rehearse(a),/consecutive/);
  const b=authored();b.clock.num*=2;b.clock.den*=2;
  assert.throws(()=>p.rehearse(b),/reduced exact/);
  const c=authored();c.checks[1].from=13;
  assert.throws(()=>p.rehearse(c),/every edit frame/i);
  const d=authored();let getter=0;
  Object.defineProperty(d,'checks',{enumerable:true,get(){getter++;return [];}});
  assert.throws(()=>p.rehearse(d),/plain own data/);assert.equal(getter,0);
  const e=authored();e.views.clear={...e.views.original};e.repairs=['clear'];
  const start=p.rehearse(e,{attach:false});assert.equal(p.options(start).options[0].verdict,'blocked');
  assert.equal(s.images.length,0);
});

test('depth ties stay unowned; mirrored view samples cannot displace baseline audit or inherit approval',()=>{
  const a=authored(),first=firstTakeArchiveDraft(a,{choice:'clear'});
  assert.equal(first.ready,true);assert.equal(first.report.promoted,false);assert.equal(first.report.archiveIntegrityVerified,undefined);
  a.scene.boxes.copy={...a.scene.boxes.lead,colour:'#fc79b4'};
  const tied=firstTakeArchiveDraft(a,{choice:'clear'});
  assert.equal(tied.ready,false);assert.equal(tied.selected,null);
  assert.equal(tied.report.candidate.firstFailure.reason,'ambiguous-depth');
  assert.equal(tied.report.accepted,null);
  const replay=archiveFirstTake(a,{choice:'clear',expectAttempt:first.report.accepted.attemptSha256});
  assert.equal(replay.data,null);assert.equal(replay.report.reason,'attempt-seal-mismatch');
});

test('local immutable archive writes actual bound images and removes only its own scratch; blocked or stale reviews write nothing',()=>{
  const dir=mkdtempSync(join(tmpdir(),'auteur-first-take-'));
  try{
    const j=join(dir,'spec.json'),out=join(dir,'review.tar'),repeat=join(dir,'repeat.tar'),bad=join(dir,'bad.tar');
    const config=authored();writeFileSync(j,JSON.stringify(config));
    const go=(...more)=>spawnSync(process.execPath,[cli,'--spec',j,...more],{encoding:'utf8',timeout:300000});
    const pick=go('--choose','clear');assert.equal(pick.status,0,pick.stderr+pick.stdout);
    const receipt=JSON.parse(pick.stdout),seal=receipt.accepted.attemptSha256;
    assert.equal(receipt.state,'sampled-proxy-review-draft');assert.equal(receipt.humanReview,null);
    assert.equal(existsSync(out),false);
    const fail=go('--choose','risky','--expect',seal,'--out',bad);
    assert.equal(fail.status,2,fail.stderr+fail.stdout);assert.equal(existsSync(bad),false);
    const run=fn=>go('--choose','clear','--expect',seal,'--out',fn);
    const ok=run(out);assert.equal(ok.status,0,ok.stderr+ok.stdout);
    const finished=JSON.parse(ok.stdout),bytes=readFileSync(out),files=memberBytes(bytes);
    assert.equal(sha(bytes),finished.packageSha256);assert.equal(finished.localScratchCleaned,true);
    assert.equal(finished.archiveIntegrityVerified,true);assert.equal(finished.promoted,false);
    assert.equal(finished.state,'archived-proxy-review-draft');
    const [before,after]=['initial-proxy.png','selected-proxy.png'].map(x=>files.get('data/'+x));
    const verified=JSON.parse(files.get('data/first-take-review.json'));
    assert.equal(verified.state,'sampled-proxy-review-draft');assert.equal(verified.humanReview,null);
    assert.equal(sha(before),verified.baseline.artifact.sha256);assert.equal(sha(after),verified.accepted.artifact.sha256);
    assert.deepEqual(verified.clock,{den:1001,num:24000,source:'rehearsal-wide',firstFrame:12,exclusiveEnd:15});
    assert.equal(visibleCounts(before,4,17,144,84)[0],0);
    assert.ok(visibleCounts(after,4,17,144,84)[0]>0);
    for(const man of ['manifest-sha256.txt','tagmanifest-sha256.txt']){
      for(const row of files.get(man).toString().trim().split('\n')){
        const [h,path]=row.split('  ');assert.equal(sha(files.get(path)),h);
      }
    }
    const reader=spawnSync(python(),['-c',
      'import tarfile,sys,json\nwith tarfile.open(sys.argv[1]) as t:\n assert all(a.isreg() and a.mtime==0 for a in t.getmembers())\n assert json.load(t.extractfile("data/first-take-review.json"))["humanReview"] is None\n',
      out],{encoding:'utf8',timeout:300000});
    if(reader.error?.code!=='ENOENT')assert.equal(reader.status,0,reader.stdout+reader.stderr);
    assert.equal(run(out).status,1);sameData(readFileSync(out),bytes);
    writeFileSync(j,JSON.stringify(Object.fromEntries(Object.entries(config).reverse())));
    assert.equal(run(repeat).status,0);sameData(readFileSync(repeat),bytes);
    config.title='Same pixels, changed authored inputs';writeFileSync(j,JSON.stringify(config));
    assert.equal(run(bad).status,2);assert.equal(existsSync(bad),false);
    assert.deepEqual(readdirSync(dir).sort(),['repeat.tar','review.tar','spec.json']);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('fresh disconnected public MCP can discover, diagnose, retain the failed image and rerender an allowed repair',{timeout:300000},async()=>{
  const n='auteur-first-take-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-missing');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    const help=await call('help',{goal:'firstTake.rehearse'});
    assert.match(help.content[0].text,/firstTake\.rehearse/);
    const found=await call('find',{kind:'api',query:'first take proxy review',limit:8});
    assert.match(found.content.find(x=>x.type==='text').text,/firstTake\./);
    const scene=authored();scene.title='Different stage labels';scene.scene.boxes.lead.pos[2]+=.08;
    scene.scene.frames[1].poses.lead.pos[2]+=.08;
    for(const v of Object.values(scene.views))v.fov=49.5;
    const r=await call('run',{code:'const p=firstTake.rehearse('+JSON.stringify(scene)+');const q=firstTake.options(p);'+
      'const choice=q.options.find(x=>x.verdict==="accepted-for-offline-review");const a=firstTake.repair(p,choice.choice);'+
      'return {start:p.state,problem:p.attempt.firstFailure.reason,final:a.state,choice:choice.choice,proof:a.visualConfirmed,'+
      'first:p.media.artifact.sha256,last:a.media.artifact.sha256,clock:a.clock};'});
    const t=r.content.find(i=>i.type==='text').text;
    assert.equal(Boolean(r.isError),false,t);assert.equal(r._meta.requests,0,t);
    assert.match(t,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    const result=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),images=r.content.filter(i=>i.type==='image');
    assert.equal(result.start,'proxy-rejected');assert.equal(result.problem,'occluded');
    assert.equal(result.final,'accepted-for-offline-review');assert.equal(result.choice,'clear');
    assert.equal(result.proof,null);assert.equal(result.clock.num,24000);assert.equal(result.clock.den,1001);
    assert.deepEqual(images.map(im=>sha(Buffer.from(im.data,'base64'))),[result.first,result.last]);
    assert.ok(visibleCounts(Buffer.from(images[1].data,'base64'),4,17,144,84)[0]>0);
  }finally{close();}
});

test('actionable authoring diagnostics name the missing or unrecognized field without relaxing evidence gates',()=>{
  const {firstTake:p}=install({s:{images:[]},GtaError:Error}).globals;
  const schema=p.schema();
  assert.equal(schema.format,'auteur.first-take/1');assert.equal(schema.executed,false);
  assert.deepEqual(schema.fields.find(x=>x.path==='spec').required,['format','title','scene','clock','views','initial','repairs','checks']);
  assert.ok(schema.fields.some(x=>x.path==='scene.boxes.<role>'&&x.required.includes('min')));
  assert.ok(schema.fields.some(x=>x.path==='checks[]'&&x.required.includes('minVisiblePermille')));
  assert.ok(schema.archive.command.includes('tools/post/archive-first-take.mjs'));
  const unknown=authored();unknown.actors={};
  assert.throws(()=>p.rehearse(unknown),/first-take spec has unknown field: actors; accepted fields:.*scene.*firstTake\.schema\(\)/);
  const missing=authored();delete missing.clock.den;
  assert.throws(()=>p.rehearse(missing),/spec\.clock is missing required field: den.*firstTake\.schema\(\)/);
  const missingGate=authored();delete missingGate.checks[1].minVisiblePermille;
  assert.throws(()=>p.rehearse(missingGate),/spec\.checks\[1\] is missing required field: minVisiblePermille/);
  const missingPose=authored();delete missingPose.scene.frames[1].poses.lead.pos;
  assert.throws(()=>p.rehearse(missingPose),/authored frame pose is missing required field: pos/);
  const a=p.rehearse(authored(),{attach:false});
  assert.equal(p.archivePlan(a).state,'blocked');assert.equal(p.archivePlan(a).command,undefined);
  const fixed=p.repair(a,'clear',{attach:false}),archive=p.archivePlan(fixed);
  assert.deepEqual(archive.command,['node','tools/post/archive-first-take.mjs','--spec','SPEC.json','--choose','clear','--expect',fixed.attempt.attemptSha256,'--out','REVIEW.tar']);
  assert.ok(archive.members.includes('initial-proxy.png')&&archive.members.includes('selected-proxy.png'));
  assert.equal(archive.promoted,false);assert.equal(archive.humanReview,null);
  assert.throws(()=>p.archivePlan({...fixed}),/original first-take result/);
});

test('fresh plain-language offline direction reaches public schema and executable archive contract without runtime discovery',{timeout:300000},async()=>{
  const id='auteur-first-take-help-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-missing');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?first-take-discovery');
  try{
    const goal='From this supplied scene, review the first take. Find why the featured object stays hidden, fix it with an offered view without losing the control witness, and preserve the original and corrected images in a package.';
    const help=await call('help',{goal}),h=help.content.find(x=>x.type==='text').text;
    assert.equal(Boolean(help.isError),false,h);
    assert.match(h,/^Offline production leads/);
    for(const name of ['schema','rehearse','inspect','options','repair','archivePlan'])assert.ok(h.includes('firstTake.'+name),h);
    assert.doesNotMatch(h,/Now:|capture\.(?:observe|start)|intent\.expect|\bshot\(/);
    const tools=await call('run',{code:'const h=await game.routes('+JSON.stringify(goal)+
      ',{mode:"commands",limit:8});const q=firstTake.schema();return {methods:q.methodOrder,required:q.fields[0].required,archive:q.archive.command,route:h.paths.map(a=>[a.use,a.scope])};'});
    const t=tools.content.find(x=>x.type==='text').text;
    assert.equal(Boolean(tools.isError),false,t);assert.equal(tools._meta.requests,0,t);
    const data=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.deepEqual(data.route,[['firstTake.rehearse','offline']]);assert.ok(data.archive.includes('tools/post/archive-first-take.mjs'));
    assert.ok(data.methods.includes('firstTake.archivePlan'));assert.ok(data.required.includes('checks'));
    const live=await call('help',{goal:'Film the first take in Story Mode and move the camera around the van'});
    const l=live.content.find(x=>x.type==='text').text;
    assert.doesNotMatch(l,/^Offline production leads|firstTake\.archivePlan/);
    const u=await call('run',{code:'firstTake.rehearse({subject:"lead"})'});
    assert.equal(Boolean(u.isError),true);assert.equal(u._meta.requests,0);
    assert.match(u.content.find(x=>x.type==='text').text,/unknown field: subject.*accepted fields:.*firstTake\.schema\(\)/s);
  }finally{close();}
});
