// Plan a cut authored on repeated delivery sample addresses, not renamed
// native ordinals. The actual row-owner and media checking is local CLI only.
import {isProxy} from 'node:util/types';
import {install as makePulldown} from './pulldown_desk.mjs';
import {install as makeCut} from './witnessed_cut.mjs';
import {witnessDigest} from './take_witness.mjs';

export const api=[{
  name:'cadenceReview.plan',
  sig:'cadenceReview.plan({format,title,revision,pulldown,pulldownProofSha256,from,to,witness:{title,track,controls,windows},sound,requireOtio?})',
  returns:'{state,reason?,source?,native?,windows?,wavWindow?,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Keep the exact repeated delivery sample addresses of a local 3:2 review, map complete native ownership separately, and plan a witnessed cut with original PCM. Reject between-grid boundaries instead of rounding. The local exporter replays Pulldown Desk, Take Witness and Review Desk.',
  example:'return cadenceReview.plan({format:"auteur.cadence-review/1",title:"Night arrival",revision:"review-1",pulldown:originalPulldownBrief,pulldownProofSha256:trustedProofFileSHA,from:0,to:50,witness:authoredWitnessWithDeliverySampleWindows,sound:{file:"studio.wav",sha256:trustedWavSHA,firstSample:0}});',
  tags:['native cadence review','after pulldown','3:2 restored source','delivery sample addresses','exact witnessed cut','offline'],
}];
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const placeholder='0'.repeat(64),media='restored.mov';
const limits='Authored zero-based delivery-sample addresses and separately observed native decoded pixels. No rounding, retiming, physical sync, camera, entity, game or release claim.';

export function install({GtaError}){
  const desk=makePulldown({GtaError}),cut=makeCut({GtaError}),saved=new WeakMap();
  const need=(x,why)=>{if(!x)throw new GtaError('cadenceReview: '+why);};
  function own(o,k){
    const d=Object.getOwnPropertyDescriptor(o,k);
    need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own fields required');return d.value;
  }
  function record(o,names){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'plain own data object required');
    const p=Object.getPrototypeOf(o),ks=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.every(k=>typeof k==='string'&&names.includes(k)),'unexpected input fields');
    return Object.fromEntries(ks.map(k=>[k,own(o,k)]));
  }
  function list(o,min,max){
    need(Array.isArray(o)&&!isProxy(o)&&int(o.length,min,max)&&Reflect.ownKeys(o).length===o.length+1,'bounded dense witness list required');
    return Array.from({length:o.length},(_,i)=>own(o,i));
  }
  function plan(input){
    const x=record(input,['format','title','revision','pulldown','pulldownProofSha256','from','to','witness','sound','requireOtio']);
    need(x.format==='auteur.cadence-review/1'&&hex(x.pulldownProofSha256),'provide original pulldown recipe and independently expected proof file SHA-256');
    const p=desk.globals.pulldownDesk.plan(x.pulldown), cfg=desk.local(p);
    const max=p.clock.source.frames,n=p.clock.sourceCycleFrames,d=p.clock.pictureCycleFrames;
    const source=[x.from,x.to];
    const w=record(x.witness,['title','track','controls','windows']);
    const ws=list(w.windows,4,8).map(v=>record(v,['id','from','to','target','inside','relativeTo','delta']));
    const independent={filesRead:false,verified:null,mediaVerified:null,capturedSync:null,physicalCleanup:null,gameVerified:null,promoted:false};
    const blocked=(reason,next,detail)=>({state:'blocked',reason,next,...detail,...independent,limits});
    function native(range){return range.map(k=>k*d/n);}
    function valid([a,b]){return int(a,0,max-1)&&int(b,a+1,max);}
    function aligned(range){return range.every(k=>(k*d)%n===0);}
    need(valid(source),'cut must name a bounded half-open range on the declared original delivery sample clock');
    if(!aligned(source))return blocked('source_boundary_splits_native_clock','Choose coincident sample boundaries; do not round, drop or duplicate picture.',{source:{rate:p.clock.source.rate,range:source}});
    const nativeRange=native(source),mapping=ws.map(q=>{
      const s=[q.from,q.to];need(valid(s),'witness '+String(q.id)+' requires a bounded original delivery sample range');
      return {id:q.id,source:s,native:aligned(s)?native(s):null};
    });
    const overlap=mapping.find(k=>!k.native);
    if(overlap)return blocked('witness_boundary_splits_native_clock','Preserve witness timing; re-author the requested boundaries on the source before planning.',{window:overlap.id,source:{rate:p.clock.source.rate,range:overlap.source}});
    const windows=ws.map((q,i)=>({...q,from:mapping[i].native[0],to:mapping[i].native[1]})), example={format:'auteur.take-witness/1',title:w.title,
      clip:{file:media,sha256:placeholder,size:p.raster},track:w.track,controls:w.controls,windows};
    const outCut=cut.globals.witnessedCut.plan({format:'auteur.witnessed-cut/1',title:x.title,revision:x.revision,
      witness:example,witnessSha256:placeholder,from:nativeRange[0],to:nativeRange[1],rate:p.clock.picture.rate,
      encoding:'full-rgb',transfer:cfg.source.transfer,sound:x.sound,requireOtio:x.requireOtio??false});
    if(outCut.state==='blocked')return blocked(outCut.reason,outCut.next,{source:{rate:p.clock.source.rate,range:source},native:{rate:p.clock.picture.rate,range:nativeRange}});
    const touched=p.runs.filter(r=>r.picture[0]<nativeRange[1]&&r.picture[1]>nativeRange[0]);
    const covered=touched.map(r=>({id:r.id,referenceFrames:cfg.witnesses.filter(z=>z.frame>=Math.max(r.picture[0],nativeRange[0])&&z.frame<Math.min(r.picture[1],nativeRange[1])).map(z=>z.frame)}));
    const unpinned=covered.filter(r=>!r.referenceFrames.length);
    if(unpinned.length)return blocked('retained_run_lacks_withheld_rgb_anchor','Provide at least one independent held-out recovered-frame RGB digest inside each retained run and trim; do not move or fabricate the witness.',{runs:unpinned.map(r=>r.id)});
    const m={format:x.format,title:x.title,revision:x.revision,pulldown:structuredClone(x.pulldown),pulldownProofSha256:x.pulldownProofSha256,
      from:x.from,to:x.to,witness:structuredClone(w),sound:structuredClone(x.sound),requireOtio:x.requireOtio??false};
    const r={state:'planned',inputSha256:witnessDigest(m),expectedPulldownProofSha256:x.pulldownProofSha256,
      source:{rate:p.clock.source.rate,range:source,unit:p.clock.source.unit},native:{rate:p.clock.picture.rate,range:nativeRange},
      windows:mapping,runs:covered,sampleWindow:outCut.sampleWindow,wavWindow:outCut.wavWindow,
      next:'Re-run exact source recovery, recheck every source-unit owner and native RGB witness, then construct the verified local linked review.',...independent,limits};
    const out=structuredClone(r);saved.set(out,{m,r,example:structuredClone(example)});return out;
  }
  function local(out){const x=saved.get(out);need(x,'use original cadenceReview plan');return structuredClone(x);}
  return {globals:{cadenceReview:{plan}},local};
}
