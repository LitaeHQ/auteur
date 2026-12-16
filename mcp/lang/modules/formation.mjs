// Author a fictional moving formation and bake an error-bounded reusable
// motion score. No game, entity, native, camera or file operations.
const tags=['formation choreography','convoy','group motion','rotating anchor','choreography','formation morph','motion score'];
const ex=`const p=formation.plan({
  anchor:{origin:[12,20,1],headingDeg:30},
  roles:{lead:{offset:[0,0,0],radiusM:.25},banner:{offset:[1.5,0,0],radiusM:.2}},
  keys:[{atMs:0,offset:[0,0,0],yawDeg:0},{atMs:1600,offset:[2,1,0],yawDeg:90}],
  maxErrorM:.08,
});`;
export const api=[{
  name:'formation.plan',
  sig:'formation.plan({anchor,roles,keys,maxErrorM=0.08,maxKeys=12,clearanceM=0.03,keepOut=[]})',
  returns:'{state:"planned"|"blocked",source,summary,placement?,draft?,failure?,executed:false,visualConfirmed:null}',
  required:['state','summary','source','executed'],
  tags,example:ex+'return p',
  summary:'Offline. Design simultaneous motion from one authored level moving frame plus per-role offsets and optional formation changes. Bake curved pivot paths into shared portable motion-score keys with an analytic between-key deviation bound and conservative radius padding. Keep pure yaw winding, test supplied keep-outs in the actual placement planner and refuse an over-budget approximation. See docs/formation-score.md.',
},{
  name:'formation.at',sig:'formation.at(plan,atMs)',tags,example:ex+'return formation.at(p,800)',
  returns:'{state:"predicted",atMs,ideal,baked,errors,maxErrorM,executed:false,visualConfirmed:null}',
  required:['state','ideal','baked','errors','executed'],
  summary:'Offline. Compare authored curved pivots with the baked motion score at an arbitrary millisecond in this original planned or screened placement. Poses are supplied-model predictions, never game reads or task authorization.',
}];

const meta={source:'authored-formation',executed:false,visualConfirmed:null,worldClearance:null};
const lim='Modeled level yaw formation with authored linear pivot, heading and local offsets; no gait, acceleration, joints, terrain, collision mesh, visibility, game state or execution established.';
const format='auteur.motion-score/1', rad=Math.PI/180, E=1e-8, maxQAngle=175;
const quantizationM=Math.sqrt(3)*.0005+1e-8;
const number=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&number(n,a,b);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const named=s=>typeof s==='string'&&/^[a-z][\w-]{0,23}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const vec=(v,limit)=>Array.isArray(v)&&v.length===3&&[...v].every(n=>number(n,-limit,limit));
const add=(a,b)=>a.map((v,k)=>v+b[k]);
const diff=(a,b)=>a.map((v,k)=>v-b[k]);
const mix=(a,b,u)=>a.map((v,k)=>v+(b[k]-v)*u);
const spin=([x,y,z],yaw)=>{const a=yaw*rad,c=Math.cos(a),s=Math.sin(a);return [x*c-y*s,x*s+y*c,z];};
const rounded=(x)=>+x.toFixed(7);
const wire=(x)=>+x.toFixed(3);
const upBound=(x)=>Math.ceil(x*1e7)/1e7;
const yaw=(d)=>(d%360+540)%360-180;

export function install({globals,GtaError}) {
  const receipts=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('formation: '+why);};
  const fields=(x,ks,label)=>need(object(x)&&Object.keys(x).every(k=>ks.includes(k)),'unexpected '+label+' fields');

  function plan(input) {
    fields(input,['anchor','roles','keys','maxErrorM','maxKeys','clearanceM','keepOut'],'score');
    const {anchor,roles,keys,maxErrorM=.08,maxKeys=12,clearanceM=.03,keepOut=[]}=structuredClone(input);
    fields(anchor,['origin','headingDeg'],'stage anchor');
    const {origin,headingDeg=0}=anchor;
    need(vec(origin,1000000)&&number(headingDeg,-360,360),'stage anchor needs XYZ and heading ±360°');
    need(number(maxErrorM,.005,.5)&&int(maxKeys,2,12),'maxErrorM 0.005..0.5 and maxKeys 2..12 required');
    need(object(roles),'roles must be a named map');
    const ids=Object.keys(roles).sort();
    need(int(ids.length,1,4)&&ids.every(named),'use one to four named moving roles');
    const radii=ids.map(id=>{
      const o=roles[id];
      fields(o,['offset','yawDeg','radiusM'],id+' role');
      need(vec(o.offset,20)&&number(o.yawDeg===undefined?0:o.yawDeg,-720,720)&&number(o.radiusM,.01,10),
        id+' needs local XYZ, optional explicit unwrapped yaw and radiusM 0.01..10');
      return o.radiusM;
    });
    let relative=ids.map(id=>({offset:roles[id].offset,yawDeg:roles[id].yawDeg??0})),last=-50,oldHeading=0;
    need(Array.isArray(keys)&&int(keys.length,2,8),'use two to eight authored keys');
    const authored=[...keys].map((k,i)=>{
      fields(k,['atMs','offset','yawDeg','shape'],'key '+i);
      const {atMs,offset,shape}=k, heading=k.yawDeg===undefined?oldHeading:k.yawDeg;
      need(int(atMs,0,30000)&&(i===0?atMs===0:atMs>=last+50)&&vec(offset,100)&&number(heading,-1440,1440),
        'key times start at zero and advance by at least 50 ms; offsets within ±100 m; yaw within ±1440°');
      if(shape!==undefined) {
        need(object(shape)&&Object.keys(shape).every(id=>ids.includes(id)),'shape overrides must name existing roles');
        relative=relative.map((r,j)=>{
          if(!Object.hasOwn(shape,ids[j])) return r;
          const q=shape[ids[j]];
          fields(q,['offset','yawDeg'],ids[j]+' shape');
          const o=q.offset===undefined?r.offset:q.offset,y=q.yawDeg===undefined?r.yawDeg:q.yawDeg;
          need(vec(o,20)&&number(y,-720,720),'shape needs local offsets within ±20 m and yaw within ±720°');
          return {offset:o,yawDeg:y};
        });
      }
      last=atMs;oldHeading=heading;
      return {atMs,offset,heading,relative};
    });

    const local=(a,b,atMs)=>{
      const u=(atMs-a.atMs)/(b.atMs-a.atMs);
      const pivot=mix(a.offset,b.offset,u), ph=a.heading+(b.heading-a.heading)*u;
      return a.relative.map((r,i)=>{
        const q=b.relative[i], relative=mix(r.offset,q.offset,u), angle=r.yawDeg+(q.yawDeg-r.yawDeg)*u;
        return [...add(pivot,spin(relative,ph)),0,0,yaw(ph+angle)];
      });
    };
    const limitsFor=(a,b)=>{
      const w=(b.heading-a.heading)*rad;
      return a.relative.map((r,i)=>{
        const q=b.relative[i], M=w*w*Math.max(Math.hypot(...r.offset.slice(0,2)),Math.hypot(...q.offset.slice(0,2)))+
          2*Math.abs(w)*Math.hypot(...diff(q.offset,r.offset).slice(0,2));
        return {M,D:Math.abs(b.heading-a.heading+q.yawDeg-r.yawDeg)};
      });
    };
    const summary={durationMs:last,authoredKeys:authored.length,maximumKeys:maxKeys,maxAllowedErrorM:maxErrorM,
      neededKeys:1,segments:[]};
    const baked=[], perRoleBound=ids.map(()=>0);
    for(let i=1;i<authored.length;i++) {
      const a=authored[i-1],b=authored[i],d=b.atMs-a.atMs,L=limitsFor(a,b);
      let accepted=null;
      // |f''| bounds a vector-valued interpolation error by |f''| Δu²/8.
      // Generated millisecond values are precisely the rounded values used
      // by the score, so evaluate Δu for the actual stored time boundaries.
      const idealN=Math.max(1,...L.map(({M,D})=>Math.max(
        Math.ceil(Math.sqrt(M/(8*(maxErrorM-quantizationM)))),
        Math.ceil(D/maxQAngle))));
      for(let N=idealN;N<=Math.min(d,2048);N++) {
        const times=Array.from({length:N+1},(_,j)=>wire(a.atMs+j*d/N));
        const maxStep=Math.max(...times.slice(1).map((t,j)=>t-times[j]));
        const minStep=Math.min(...times.slice(1).map((t,j)=>t-times[j]));
        const u=maxStep/d;
        const bounds=L.map(({M})=>M*u*u/8+quantizationM);
        if(minStep>=1-E&&bounds.every(x=>x<=maxErrorM)&&L.every(({D})=>D*u+.001<maxQAngle)) {
          accepted={bounds,times,N};break;
        }
      }
      if(!accepted) return {...meta,state:'blocked',summary,failure:{phase:'key_precision',segment:i-1,
        reason:'cannot honor formation bounds with representable score times'},limits:lim};
      summary.neededKeys+=accepted.N;
      summary.segments.push({fromMs:a.atMs,toMs:b.atMs,keys:accepted.N+1,
        maxErrorM:upBound(Math.max(...accepted.bounds))});
      for(let j=0;j<ids.length;j++) perRoleBound[j]=Math.max(perRoleBound[j],accepted.bounds[j]);
      if(summary.neededKeys<=maxKeys) for(let j=(i===1?0:1);j<accepted.times.length;j++) {
        const ms=accepted.times[j];
        baked.push({atMs:ms,values:local(a,b,ms).map(row=>row.map(wire))});
      }
    }
    const bounds=Object.fromEntries(ids.map((id,i)=>[id,upBound(perRoleBound[i])]));
    summary.boundsM=bounds;
    if(summary.neededKeys>maxKeys) return {...meta,state:'blocked',summary,
      failure:{phase:'key_budget',reason:'equal subdivisions preserving every authored beat exceed maxKeys'},limits:lim};

    const padded=ids.map((id,i)=>({id,radiusM:Math.ceil((radii[i]+bounds[id])*1000)/1000}));
    if(padded.some(r=>r.radiusM>10)) return {...meta,state:'blocked',summary,
      failure:{phase:'padded_radius',reason:'role bounds with curve padding exceed score radius limits'},limits:lim};
    summary.padM=Object.fromEntries(padded.map((r,i)=>[r.id,rounded(r.radiusM-radii[i])]));
    need(typeof globals.motionScore?.place==='function','motionScore placement unavailable');
    const draft={format,roles:padded,keys:baked};
    const placement=globals.motionScore.place(draft,{anchor:{origin,headingDeg},clearanceM,keepOut});
    const result={...meta,state:placement.state==='modeled'?'planned':'blocked',summary,placement,
      ...(placement.state==='modeled'?{draft,anchor:{origin:[...origin],headingDeg}}:
        {failure:{phase:'clearance',reason:'padded curve bounds fail supplied clearance',contact:placement.firstConflict}}),
      limits:lim};
    receipts.set(result,{authored,last,ids,origin,headingDeg,placement,local,bounds});
    return result;
  }

  function at(receipt,atMs) {
    const p=receipts.get(receipt);
    need(p,'use an original formation.plan that reached score placement');
    need(number(atMs,0,p.last),'sample must lie inside the authored score');
    const i=p.authored.findIndex((k,j)=>j>0&&k.atMs>=atMs);
    const ideal=Object.fromEntries(p.local(p.authored[i-1],p.authored[i],atMs).map((pose,j)=>[
      p.ids[j],{pos:add(p.origin,spin(pose.slice(0,3),p.headingDeg)).map(rounded),rotDeg:[0,0,rounded(yaw(pose[5]+p.headingDeg))]},
    ]));
    const b=globals.motionScore.at(p.placement,atMs),errors=Object.fromEntries(p.ids.map(id=>
      [id,rounded(Math.hypot(...diff(ideal[id].pos,b.poses[id].pos)))]));
    return {...meta,state:'predicted',atMs,ideal,baked:b.poses,errors,maxErrorM:{...p.bounds},limits:lim};
  }
  return {globals:{formation:{plan,at}}};
}
