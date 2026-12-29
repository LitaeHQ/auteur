import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,verify,createHash,randomUUID} from 'node:crypto';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/review_seal.mjs';
import {buildReviewPress} from '../post/review-press.mjs';
import {encodeStereoPCM16} from '../post/render-foley.mjs';

const tool=install({GtaError:Error});
const sha=x=>createHash('sha256').update(x).digest('hex');
const h=c=>c.repeat(64);
const when='2027-05-04T10:00:00Z';
function spec(){
  return {format:'auteur.review-seal/1',caseId:'desk-review',edition:'coverage-01',archive:{file:'review.tar',archiveSha256:h('a'),packageKey:h('b')},
    policy:{file:'trusted.json',sha256:h('c')},asOf:when,attestations:[]};
}
function exec(k,a,input,enc=null){
  const x=spawnSync(k,a,{input,encoding:enc,timeout:300000,maxBuffer:40<<20,windowsHide:true});if(x.error)throw x.error;return x;
}
function ok(r){assert.equal(r.status,0,String(r.stderr)+String(r.stdout).slice(0,1200));return r.stdout;}
function put(d,name,q){const f=join(d,name);writeFileSync(f,JSON.stringify(q,null,2)+'\n');return f;}
function cli(d,x,args){return exec(process.execPath,['tools/post/review-seal.mjs','--spec',put(d,'input.json',x),...args],undefined,'utf8');}
function createArchive(d){
  const w=48,H=32,N=8,b=Buffer.alloc(w*H*3*N);
  for(let i=0;i<b.length;i++)b[i]=(i*71+(i>>10)*51)%237;
  const image=join(d,'source.mov'),wav=encodeStereoPCM16(Buffer.alloc(4*N*2000),48000);
  ok(exec('ffmpeg',['-hide_banner','-v','error','-nostdin','-f','rawvideo','-pixel_format','rgb24','-video_size',w+'x'+H,
    '-framerate','24/1','-i','pipe:0','-an','-c:v','png','-pix_fmt','rgb24','-threads','1','-video_track_timescale','24000',image],b));
  writeFileSync(join(d,'source.wav'),wav);
  const r=buildReviewPress({plan:{format:'auteur.review-press/1',revision:'coverage-01',rate:'24/1',transfer:'srgb',fadeMs:0,turnover:{
    format:'auteur.editorial-turnover/1',name:'Observed mock rehearsal',placeholders:true,globalStartFrame:13,
    edit:{fps:24,sources:{wide:{fps:24,frames:N}},segments:[{id:'desk',source:'wide',outputFrames:N,pins:[{at:0,frame:0},{at:N,frame:N}]}]}}},
  sources:{wide:{picture:{file:'source.mov',sha256:sha(readFileSync(image)),rate:'24/1',encoding:'full-rgb'},sound:{file:'source.wav',sha256:sha(wav)}}}},
    (name,max)=>{const a=readFileSync(join(d,name));assert.ok(a.length<=max);return a;});
  writeFileSync(join(d,'review.tar'),r.data);return {file:'review.tar',archiveSha256:sha(r.data),packageKey:r.report.packageKey};
}
test('reviewSeal plan is inert, immutable, strict about canonical UTC and bounded local declarations',()=>{
  const x=spec(),q=tool.globals.reviewSeal.plan(x);assert.equal(q.state,'planned');assert.equal(q.filesRead,false);assert.equal(q.signaturesVerified,null);
  assert.equal(q.publishingAuthorized,false);x.archive.archiveSha256=h('e');q.asOf=null;
  assert.equal(tool.local(q).m.archive.archiveSha256,h('a'));assert.equal(tool.local(q).r.asOf,when);
  assert.throws(()=>tool.globals.reviewSeal.plan({...spec(),asOf:'2027-02-29T10:00:00Z'}),/UTC/);
  assert.throws(()=>tool.globals.reviewSeal.plan({...spec(),attestations:['../signed.json']}),/bounded envelope/);
  assert.throws(()=>tool.globals.reviewSeal.plan({...spec(),attestations:['SIGNED.json','signed.json']}),/distinct/);
  const fake={...spec()};Object.defineProperty(fake,'archive',{get(){throw Error('not validation');}});
  assert.throws(()=>tool.globals.reviewSeal.plan(fake),/own fields/);
});
test('a real reopened cut and distinct Ed25519 role attestations replay independently; stale, held, revoked or weak-key policy requests write no receipt',{timeout:420000},t=>{
  if(!['ffmpeg','ffprobe'].every(b=>exec(b,['-version']).status===0))return t.skip('FFmpeg tools unavailable');
  const d=mkdtempSync(join(tmpdir(),'auteur-review-seal-case-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
  const keys=[['author','edit'],['receiving','technical'],['chair','privacy']].map(([id,role])=>{
    const k=generateKeyPairSync('ed25519');return {id,role,k,publicKey:k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64')};
  });
  const a=spec();a.archive=createArchive(d);
  const roster={format:'auteur.review-attestation-policy/1',id:'review-board',caseId:a.caseId,validFrom:'2027-05-01T00:00:00Z',validUntil:'2027-06-01T00:00:00Z',
    maxStatementSeconds:259200,keys:keys.map(({k,...v})=>v),require:[{role:'edit',count:1},{role:'technical',count:1}],vetoRoles:['privacy']};
  function withPolicy(x,name,p){const f=put(d,name,p);return {...x,policy:{file:name,sha256:sha(readFileSync(f))}};}
  const u=withPolicy(a,'trusted.json',roster);
  function attest(x,key,decision,prefix){
    const req=put(d,'ask-'+prefix+'.json',{keyId:key.id,decision,issuedAt:'2027-05-04T09:00:00Z',expiresAt:'2027-05-05T12:00:00Z'});
    const unsigned=join(d,prefix+'-unsigned.json');ok(cli(d,x,['--challenge',req,'--out',unsigned]));
    const statement=readFileSync(unsigned),signed=sign(null,statement,key.k.privateKey);
    assert.ok(verify(null,statement,key.k.publicKey,signed));
    const env=prefix+'.json';
    put(d,env,{format:'auteur.review-attestation-envelope/1',statement:JSON.parse(statement),signature:signed.toString('base64')});
    return env;
  }
  u.attestations=[attest(u,keys[0],'approve-review','editorial'),attest(u,keys[1],'approve-review','technical')];
  const out=join(d,'result.json'),r=JSON.parse(ok(cli(d,u,['--out',out])));
  assert.equal(r.state,'verified-review-policy-threshold');assert.equal(r.technical.pictureFrames,8);assert.equal(r.technical.stereoSamples,16000);
  assert.equal(r.publishingAuthorized,false);assert.equal(r.approval,null);assert.equal(r.gameVerified,null);
  assert.deepEqual(JSON.parse(ok(cli(d,u,['--verify',out]))),r);
  const fail=(x,label,status,matcher)=>{
    const f=join(d,label+'.json'),q=cli(d,x,['--out',f]);assert.equal(q.status,status,q.stderr+q.stdout);
    assert.ok(!existsSync(f));matcher(status===2?JSON.parse(q.stdout):q.stderr);
  };
  fail({...u,asOf:'2027-05-05T12:00:00Z'},'expired',2,x=>assert.equal(x.invalid.length,2));
  const stop=attest(u,keys[2],'hold-review','hold');
  fail({...u,attestations:[...u.attestations,stop]},'veto',2,x=>assert.equal(x.holds[0].role,'privacy'));
  const rr=structuredClone(roster);rr.keys[1].revokedAt='2027-05-04T11:00:00Z';
  const revoked=withPolicy(a,'rolling-roster.json',rr);
  revoked.attestations=[attest(revoked,keys[0],'approve-review','fresh-editorial'),attest(revoked,keys[1],'approve-review','fresh-technical')];
  fail({...revoked,asOf:'2027-05-04T11:00:00Z'},'revocation',2,x=>assert.match(x.invalid[0].why,/revoked/));
  const p=structuredClone(roster);p.keys[0].publicKey=Buffer.concat([Buffer.of(1),Buffer.alloc(31)]).toString('base64');
  fail(withPolicy(a,'weak-policy.json',p),'weak-refused',1,e=>assert.match(e,/small-order/));
  const changed=withPolicy(a,'lookalike.json',{...roster,id:'lookalike'});
  fail({...changed,policy:{...changed.policy,sha256:u.policy.sha256}},'replacement',1,e=>assert.match(e,/independently pinned digest/));
});
test('public disconnected help exposes the distinct attestation gate without loading media, signatures, or the game',{timeout:300000},async t=>{
  const n='offline-review-seal-'+randomUUID();process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-missing');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');t.after(()=>close());
  const goal='Verify the detached signatures on our review archive against the pinned recipient policy and technical role quorum.';
  const h=await call('help',{goal});assert.equal(h._meta.requests,0);assert.match(h.content[0].text,/^Offline production leads/);assert.match(h.content[0].text,/reviewSeal\.plan/);
  const a=await call('help',{scope:'supplied',goal,sources:['review-archive','trusted-review-policy']});
  const q=JSON.parse(a.content[0].text);assert.equal(a._meta.requests,0);assert.equal(q.stages[0].route.method,'reviewSeal.plan');
  assert.deepEqual(q.stages[0].route.missing,['detached-review-statements']);assert.equal(q.gameContacted,false);
  const r=await call('run',{code:'return reviewSeal.plan('+JSON.stringify(spec())+');'});
  assert.equal(r._meta.requests,0);assert.ok(!r.isError,r.content[0].text);assert.match(r.content[0].text,/"filesRead":\s*false/);
});
