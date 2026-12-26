#!/usr/bin/env node
// Replay an explicit offline review and archive only its own verified bytes.
import { readFileSync,statSync,writeFileSync,mkdtempSync,linkSync,rmSync } from 'node:fs';
import { dirname,join,resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { firstTakeArchiveDraft } from '../../mcp/lang/modules/first_take.mjs';
import { packDeliveryBag } from './pack-delivery-bag.mjs';

const check=(x,msg)=>{if(!x)throw new Error('archive first take: '+msg);};
const sha=b=>createHash('sha256').update(b).digest('hex');
const json=x=>Buffer.from(JSON.stringify(x,null,2)+'\n');
const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
export function archiveFirstTake(input,{choice=null,expectAttempt}={}){
  check(digest(expectAttempt),'require the reviewed attempt SHA-256');
  const r=firstTakeArchiveDraft(input,{choice,expectAttempt});
  if(!r.ready)return {data:null,report:r.report};
  const source=new Map(),entries=[];
  function append(id,role,file,b,dependsOn=[]){
    source.set(file,b);entries.push({id,role,file,sha256:sha(b),dependsOn});
  }
  check(sha(r.baseline)===r.report.baseline.artifact.sha256&&sha(r.selected)===r.report.accepted.artifact.sha256,
    'rendered bytes do not match the reviewed receipt');
  append('initial','source-media','initial-proxy.png',r.baseline);
  if(r.distinct)append('selected','source-media','selected-proxy.png',r.selected);
  append('review','production-notes','first-take-review.json',json(r.report),r.distinct?['initial','selected']:['initial']);
  const packed=packDeliveryBag({format:'auteur.delivery-bag/1',title:r.report.title,
    revision:'proxy-'+r.report.accepted.attemptSha256.slice(0,20),intent:'draft',
    requiredRoles:['source-media','production-notes'],entries},s=>source.get(s));
  check(packed.data&&packed.report.integrityVerified,'cannot bind the named artifact payload');
  return {data:packed.data,report:{...r.report,state:'archived-proxy-review-draft',packageSha256:packed.report.sha256,
    packageBytes:packed.data.length,archiveIntegrityVerified:true,
    promoted:false}};
}
function checkedWrite(out,bytes){
  // Use same-filesystem staging and an exclusive final link, never clobbering
  // a pre-existing archive or leaving a partially written final pathname.
  const temp=mkdtempSync(join(dirname(out),'.auteur-first-take-'));
  try{
    const f=join(temp,'package.tar');writeFileSync(f,bytes,{flag:'wx',mode:0o644});linkSync(f,out);
  }finally{rmSync(temp,{recursive:true,force:true});}
}
function main(raw){
  const flags=Object.create(null),keys=['--spec','--choose','--expect','--out'];
  check(raw.length<=keys.length*2&&raw.length%2===0,'expected flag–value pairs');
  for(let i=0;i<raw.length;i+=2){
    check(keys.includes(raw[i])&&!Object.hasOwn(flags,raw[i])&&typeof raw[i+1]==='string'&&!raw[i+1].startsWith('--'),'invalid or duplicated argument');
    flags[raw[i]]=raw[i+1];
  }
  check(flags['--spec']&&Boolean(flags['--expect'])===Boolean(flags['--out']),
    'usage: node tools/post/archive-first-take.mjs --spec take.json [--choose view] [--expect attempt_sha256 --out review.tar]');
  const f=resolve(flags['--spec']),st=statSync(f);
  check(st.isFile()&&st.size>0&&st.size<=256*1024,'need a bounded JSON specification');
  const input=JSON.parse(readFileSync(f,'utf8')),choice=flags['--choose']??null;
  if(!flags['--out']){
    const r=firstTakeArchiveDraft(input,{choice});process.exitCode=r.ready?0:2;
    process.stdout.write(JSON.stringify(r.report,null,2)+'\n');return;
  }
  const out=resolve(flags['--out']);check(/\.tar$/i.test(out),'output must be a new .tar');
  const r=archiveFirstTake(input,{choice,expectAttempt:flags['--expect']});
  if(r.data){
    checkedWrite(out,r.data);r.report.localScratchCleaned=true;
  }else process.exitCode=2;
  process.stdout.write(JSON.stringify(r.report,null,2)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}
  catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
