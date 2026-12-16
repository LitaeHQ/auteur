// Register supplied stage marks and move compatible authoring inputs as one
// rigid level unit. No landmark acquisition, scene binding, or game I/O.
const tags=['stage transfer','landmark registration','stage match','rigid set','rebase','port scene','reblock','camera'];
const ex=`const marks={
   apron:{from:[0,0,1],to:[30,20,3]}, wing:{from:[4,0,1],to:[30,24,3]},
   rear:{from:[0,3,1],to:[27,20,3]}, check:{from:[4,3,1],to:[27,24,3],check:true},
};
const p=stageMatch.plan({marks});`;
export const api=[{
  name:'stageMatch.plan',
  sig:'stageMatch.plan({marks,maxFitM=0.1,maxCheckM=0.15,minSpanM=0.75,minWidthM=0.3,minSeparationM=0.12,maxOutliers=0})',
  returns:'{state:"matched"|"blocked"|"ambiguous",transform?,fit?,checks?,hypotheses,source,executed:false,visualConfirmed:null}',
  required:['state','hypotheses','executed'],
  tags,example:ex+'return p',
  summary:'Offline. Fit one rigid level yaw, XY shift and Z offset to 3–8 paired world marks, and check 1–3 reserved paired marks never used in fitting. Requires spread and handedness; no reflection, rescale or tilt. Optional one disputed fit mark may be omitted only with four supported marks, independent check success and unique exclusion. No acquisition or identity proof. See docs/stage-match.md.',
},{
  name:'stageMatch.transfer', sig:'stageMatch.transfer(match,{layout?,motion?,route?,views?})',
  returns:'{state:"planned"|"blocked"|"unresolved",sections,executed:false,visualConfirmed:null}',
  required:['state','sections','executed'],
  tags,example:ex+'return stageMatch.transfer(p,{views:{wide:{pos:[0,-6,3],target:[0,0,2],fov:48}}})',
  summary:'Offline. Apply one original match to a related layout, prop motion, cast route and/or camera views. Rerun each destination section’s geometry checks, replacing world keep-outs with explicit destination inputs. Local route obstacles must be explicitly carried or replaced. Output is a report; call stageMatch.draft to recover separate reusable pieces only if all requested sections are planned.',
},{
  name:'stageMatch.draft', sig:'stageMatch.draft(transfer,section)',tags,
  returns:'{state:"planned",section,spec,executed:false,visualConfirmed:null}',
  required:['state','section','spec','executed'],
  example:ex+'const r=stageMatch.transfer(p,{views:{wide:{pos:[0,-6,3],target:[0,0,2],fov:48}}}); return stageMatch.draft(r,"views")',
  summary:'Offline. Recover one destination layout, motion, route or views draft from an original successful transfer in this script. The spec is not authorized, bound, dispatched, or live-tested.',
}];

const eps=1e-8, maxCoord=100000, rad=Math.PI/180;
const offline={source:'supplied-correspondence',executed:false,visualConfirmed:null,worldClearance:null};
const limits='Rigid yaw and translation of supplied coordinates only. No scale, tilt, actual landmark identity, terrain, availability, cross-section collision, permissions, movement or real output was established.';
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const named=s=>typeof s==='string'&&/^[a-z][\w-]{0,31}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&num(n,a,b);
const xyz=(v,limit=maxCoord)=>Array.isArray(v)&&v.length===3&&[...v].every(n=>num(n,-limit,limit));
const difference=(a,b)=>a.map((v,i)=>v-b[i]);
const norm=(a)=>Math.hypot(...a);
const ground=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const round=n=>+n.toFixed(7);
const yaw=d=>(d%360+540)%360-180;
const edge=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const center=(ps)=>ps[0].map((_,k)=>ps.reduce((s,p)=>s+(p[k]-ps[0][k]),0)/ps.length+ps[0][k]);

function span(rows,key) {
  let diameter=0,width=0,strongest=null;
  for(let i=0;i<rows.length;i++) for(let j=i+1;j<rows.length;j++) {
    diameter=Math.max(diameter,ground(rows[i][key],rows[j][key]));
    for(let k=j+1;k<rows.length;k++) {
      const trio=[rows[i],rows[j],rows[k]], [a,b,c]=trio.map(r=>r[key]), area=edge(a,b,c);
      const longest=Math.max(ground(a,b),ground(a,c),ground(b,c));
      const height=longest>eps?Math.abs(area)/longest:0;
      if(height>width) {width=height;strongest=trio;}
    }
  }
  return {diameter,width,strongest};
}

function project(p,f) {
  const [x,y,z]=difference(p,f.from);
  return [f.to[0]+x*f.c-y*f.s,f.to[1]+x*f.s+y*f.c,f.to[2]+z];
}

function calculate(rows) {
  const from=center(rows.map(r=>r.from)), to=center(rows.map(r=>r.to));
  let dot=0,cross=0;
  for(const r of rows) {
    const [x,y]=difference(r.from,from),[X,Y]=difference(r.to,to);
    dot+=x*X+y*Y;cross+=x*Y-y*X;
  }
  const len=Math.hypot(dot,cross);
  if(len<=eps) return null;
  return {from,to,c:dot/len,s:cross/len,turn:Math.atan2(cross,dot)/rad};
}

export function install({globals,GtaError}) {
  const matches=new WeakMap(),packets=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('stageMatch: '+why);};
  const fields=(x,ks,label)=>need(object(x)&&Object.keys(x).every(k=>ks.includes(k)),'unexpected '+label+' fields');
  function plan(input) {
    fields(input,['marks','maxFitM','maxCheckM','minSpanM','minWidthM','minSeparationM','maxOutliers'],'match');
    const {marks,maxFitM=.1,maxCheckM=.15,minSpanM=.75,minWidthM=.3,minSeparationM=.12,maxOutliers=0}=input;
    need(object(marks)&&int(Object.keys(marks).length,4,11)&&Object.keys(marks).every(named),'supply 4..11 named paired marks');
    need(num(maxFitM,.005,1)&&num(maxCheckM,.005,1)&&num(minSpanM,.2,30)&&num(minWidthM,.05,30)&&
      num(minSeparationM,.05,2)&&int(maxOutliers,0,1),'match tolerances or outlier option out of bounds');
    const marksRead=Object.keys(marks).sort().map(id=>{
      const r=marks[id];
      fields(r,['from','to','check'],id+' mark');
      need(xyz(r.from)&&xyz(r.to)&&(r.check===undefined||typeof r.check==='boolean'),
        id+' mark needs bounded from/to coordinates and optional check:true');
      return {id,from:[...r.from],to:[...r.to],check:r.check===true};
    });
    const fitting=marksRead.filter(r=>!r.check), checks=marksRead.filter(r=>r.check);
    need(int(fitting.length,maxOutliers?5:3,8)&&int(checks.length,1,3),
      'need 3..8 fit marks (at least five to omit one), and 1..3 reserved check marks');
    const hypotheses=[];
    const details=(f,rows)=>rows.map(r=>{
      const predicted=project(r.from,f), residual=difference(predicted,r.to);
      return {id:r.id,errorM:norm(residual),xyM:Math.hypot(...residual.slice(0,2)),zM:Math.abs(residual[2])};
    });
    function fit(rows,excluded) {
      const trial={excluded:excluded?.id??null};
      const fail=(reason,summary={})=>{hypotheses.push({...trial,state:'blocked',reason,...summary});return null;};
      const all=[...rows,...checks];
      for(const [i,a] of all.entries()) for(const b of all.slice(i+1)) {
        if(ground(a.from,b.from)<minSeparationM-eps||ground(a.to,b.to)<minSeparationM-eps)
          return fail('marks_not_horizontally_separated',{pair:[a.id,b.id]});
      }
      const A=span(rows,'from'),B=span(rows,'to');
      const geometry={fromSpanM:round(A.diameter),toSpanM:round(B.diameter),
        fromWidthM:round(A.width),toWidthM:round(B.width)};
      if(Math.min(A.diameter,B.diameter)<minSpanM-eps||Math.min(A.width,B.width)<minWidthM-eps)
        return fail('fit_marks_lack_spread',geometry);
      const t=A.strongest;
      if(edge(...t.map(r=>r.from))*edge(...t.map(r=>r.to))<=0)
        return fail('paired_marks_reverse_handedness',{marks:t.map(r=>r.id),...geometry});
      const f=calculate(rows);
      if(!f) return fail('fit_turn_is_indeterminate',geometry);
      const fitErrors=details(f,rows), checkErrors=details(f,checks);
      const fitWorst=fitErrors.reduce((a,b)=>a.errorM>=b.errorM?a:b), checkWorst=checkErrors.reduce((a,b)=>a.errorM>=b.errorM?a:b);
      const worstFit={id:fitWorst.id,m:round(fitWorst.errorM)},worstCheck={id:checkWorst.id,m:round(checkWorst.errorM)};
      const summary={worstFit,worstCheck};
      if(fitWorst.errorM>maxFitM+eps) return fail('fit_residual',summary);
      if(checkWorst.errorM>maxCheckM+eps) return fail('held_out_residual',summary);
      const omit=excluded?details(f,[excluded])[0]:null;
      if(omit&&omit.errorM<=2*maxFitM+eps) return fail('omitted_mark_not_clearly_disputed',{...summary,omittedM:round(omit.errorM)});
      hypotheses.push({...trial,state:'supported',...summary,...(omit?{omittedM:round(omit.errorM)}:{})});
      return {f,fitErrors,checkErrors,geometry,excluded:trial.excluded,omit};
    }
    let chosen=fit(fitting,null);
    if(!chosen&&maxOutliers) {
      const alternatives=fitting.map((omitted,i)=>fit(fitting.filter((_,k)=>k!==i),omitted)).filter(Boolean);
      if(alternatives.length>1) return {...offline,state:'ambiguous',reason:'multiple_supported_exclusions',hypotheses,limits};
      chosen=alternatives[0];
    }
    if(!chosen) return {...offline,state:'blocked',reason:hypotheses[0].reason,hypotheses,limits};
    const {f,fitErrors,checkErrors,geometry,excluded,omit}=chosen;
    const describe=r=>({id:r.id,errorM:round(r.errorM),xyM:round(r.xyM),zM:round(r.zM)});
    const result={...offline,state:'matched',transform:{fromCentre:f.from.map(round),toCentre:f.to.map(round),yawDeg:round(f.turn),
      zOffsetM:round(f.to[2]-f.from[2])},fit:fitErrors.map(describe),checks:checkErrors.map(describe),geometry,
      disputed:omit?describe(omit):null,hypotheses,limits};
    matches.set(result,{...f,excluded});
    return result;
  }

  function transfer(m,input) {
    const f=matches.get(m);
    need(f,'use an original matched stageMatch.plan result from this script');
    fields(input,['layout','motion','route','views'],'transfer');
    need(Object.keys(input).length>0,'supply at least one section to move');
    const {layout,motion,route,views}=structuredClone(input);
    const sections={}, specs={};
    const move=(pos,label)=>{
      need(xyz(pos),label+' needs a bounded XYZ position');
      const result=project(pos,f);
      need(xyz(result),label+' moved outside bounded coordinates');
      return result;
    };
    const newYaw=(d=0)=>{need(num(d,-3600,3600),'original yaw outside bounds'); return yaw(d+f.turn);};

    if(layout!==undefined) {
      fields(layout,['spec','anchor','worldKeepOut'],'layout');
      const {spec,anchor,worldKeepOut}=layout;
      need(named(anchor)&&object(worldKeepOut),'layout requires a named reference anchor and explicit destination worldKeepOut map');
      const old=globals.setLayout.plan(spec);
      need(Object.hasOwn(old.anchors,anchor),'layout reference anchor is absent');
      const a=old.anchors[anchor], r=globals.setLayout.rebase(spec,{anchor,at:move(a.pos,'layout reference anchor'),
        yawDeg:newYaw(a.yawDeg),worldKeepOut});
      specs.layout=r.spec;
      sections.layout={state:r.plan.state,marks:Object.keys(r.plan.marks).length,conflicts:r.plan.conflictCount,
        firstConflict:r.plan.conflicts[0]??null,anchor};
    }
    if(motion!==undefined) {
      fields(motion,['spec','worldKeepOut'],'motion');
      const {spec,worldKeepOut}=motion;
      need(object(spec)&&Array.isArray(worldKeepOut),'motion requires its score and explicit destination worldKeepOut array');
      globals.stage.motionPlan(spec); // validate original shape before rotating it
      const next={...spec,origin:move(spec.origin,'motion origin'),headingDeg:newYaw(spec.headingDeg),keepOut:worldKeepOut};
      const r=globals.stage.motionPlan(next);
      specs.motion=next;
      sections.motion={state:r.state,durationS:r.duration,conflicts:r.conflicts.length,firstConflict:r.conflicts[0]??null};
    }
    if(route!==undefined) {
      fields(route,['spec','obstacles'],'route');
      const {spec,obstacles}=route;
      need(object(spec)&&(obstacles==='carry'||Array.isArray(obstacles)),
        'route requires its spec and obstacles:"carry" or explicit destination-local rectangle array');
      const next={...spec,origin:move(spec.origin,'route origin'),headingDeg:newYaw(spec.headingDeg),
        obstacles:obstacles==='carry'?(spec.obstacles??[]):obstacles};
      const r=globals.blocking.routeCast(next);
      specs.route=next;
      sections.route={state:r.state,finishTick:r.finishTick,reason:r.reason,
        searchComplete:r.search.complete,obstacles:obstacles==='carry'?'carried-local':'destination-local'};
    }
    if(views!==undefined) {
      need(object(views)&&int(Object.keys(views).length,1,6)&&Object.keys(views).every(named),'supply 1..6 named camera views');
      specs.views=Object.fromEntries(Object.keys(views).sort().map(id=>{
        const v=views[id];
        fields(v,['pos','target','rotDeg','rollDeg','fov'],id+' view');
        const {pos,target,rotDeg,rollDeg,fov}=v;
        need(num(fov,10,130),'view needs vertical FOV in 10..130°');
        const next={pos:move(pos,id+' camera position'),fov};
        if(target!==undefined) {
          need(rotDeg===undefined&&(rollDeg===undefined||num(rollDeg,-180,180)),
            'a target permits only its optional rollDeg, not rotDeg');
          const q=move(target,id+' target'),[x,y]=difference(q,next.pos);
          need(Math.hypot(x,y)>eps,'a vertical or coincident target needs an explicit camera rotation');
          return [id,{...next,target:q,...(rollDeg===undefined?{}:{rollDeg})}];
        }
        need(rollDeg===undefined&&xyz(rotDeg,360),'orientation needs explicit pitch, roll, yaw in rotDeg');
        return [id,{...next,rotDeg:[rotDeg[0],rotDeg[1],newYaw(rotDeg[2])]}];
      }));
      sections.views={state:'planned',count:Object.keys(specs.views).length,geometry:'poses only; no camera path or obstruction check'};
    }
    const statuses=Object.values(sections).map(x=>x.state);
    const state=statuses.includes('blocked')?'blocked':statuses.includes('unresolved')?'unresolved':'planned';
    const out={...offline,state,sections,limits};
    if(state==='planned') packets.set(out,specs);
    return out;
  }

  function draft(r,section) {
    const found=packets.get(r);
    need(found,'use the original fully planned stageMatch.transfer from this script');
    need(typeof section==='string'&&Object.hasOwn(found,section),'section was not present in the transfer');
    return {...offline,state:'planned',section,spec:structuredClone(found[section]),limits};
  }
  return {globals:{stageMatch:{plan,transfer,draft}}};
}
