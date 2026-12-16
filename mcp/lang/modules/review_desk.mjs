// Plan a recipient-side editorial package acceptance; no filesystem or game access.
import { isProxy } from 'node:util/types';

const tags=['editorial review','delivery acceptance','receiver','relink','OpenTimelineIO','checksum','BagIt','verification'];
export const api=[{
  name:'reviewDesk.plan',tags,sig:'reviewDesk.plan({format,archiveSha256,packageKey?,requireSubtitles?,requireCameraHandoff?,requireOtio?})',
  returns:'{state:"planned",expectedArchive,checks,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Require an independently obtained Review Press archive digest and set the recipient’s actual reopen bar. The local Review Desk CLI verifies the entire bag, re-decodes picture and PCM independently, validates editorial links and optionally uses official OpenTimelineIO. This MCP call only plans the check. See docs/review-desk.md.',
  example:'return reviewDesk.plan({format:"auteur.review-desk/1",archiveSha256:"a".repeat(64),requireSubtitles:true});',
}];

const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function install({GtaError}) {
  const hidden=new WeakMap();
  const need=(x,msg)=>{if(!x)throw new GtaError('reviewDesk: '+msg);};
  function plan(x){
    need(x&&typeof x==='object'&&!Array.isArray(x)&&!isProxy(x),'expected own data fields');
    const p=Object.getPrototypeOf(x),xs=Reflect.ownKeys(x),d={};
    need(p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'expected a plain configuration');
    for(const k of xs){
      need(typeof k==='string'&&['format','archiveSha256','packageKey','requireSubtitles','requireCameraHandoff','requireOtio'].includes(k),
        'unknown acceptance option');
      const q=Object.getOwnPropertyDescriptor(x,k);
      need(q?.enumerable&&Object.hasOwn(q,'value'),'computed acceptance fields are refused');d[k]=q.value;
    }
    const {format,archiveSha256,packageKey,requireSubtitles=false,requireCameraHandoff=false,requireOtio=false}=d;
    need(format==='auteur.review-desk/1'&&hash(archiveSha256)&&(!Object.hasOwn(d,'packageKey')||hash(packageKey))&&
      [requireSubtitles,requireCameraHandoff,requireOtio].every(v=>typeof v==='boolean'),
      'need an out-of-band lowercase SHA-256, optional review package key and boolean gates');
    const expectedArchive={sha256:archiveSha256,...(packageKey?{packageKey}:{})};
    const checks={allArchiveBytes:true,sourceOwnerFrames:true,losslessMovie:true,preparedFrames:true,pcmAndHoldSilence:true,
      closedEditableTimeline:true,subtitles:requireSubtitles?'required':'if-present',
      cameraHandoff:requireCameraHandoff?'required':'if-present',openTimelineIO:requireOtio?'required':'not-requested'};
    const r={state:'planned',expectedArchive,checks,filesRead:false,verified:null,gameVerified:null};
    hidden.set(r,{archiveSha256,packageKey,requireSubtitles,requireCameraHandoff,requireOtio});
    return r;
  }
  function local(r){
    const p=hidden.get(r);need(p,'use the original acceptance receipt');return {...p};
  }
  return {globals:{reviewDesk:{plan}},local};
}
