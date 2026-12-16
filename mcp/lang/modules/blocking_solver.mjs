// Lay out a cast from supplied positions. Unlike a rigid fit, each role can move independently.
const title='blocking.solveMarks';
const example=`const spec={
  origin:[10,20,2],headingDeg:90,clearanceM:.2,
  spots:{left:[-2,0,0],right:[2,0,0],aisle:[0,2,0],wing:[-2,3,0]},
  roles:{
    host:{allowed:["left","right"],prefer:[2,0,0],face:"guest"},
    guest:{allowed:["right"],face:"host"},
    usher:{allowed:["aisle","wing"],turnDeg:25},
  },
  aisles:[{from:[0,-4],to:[0,4],widthM:1}],
  spacing:[{roles:["host","guest"],minM:3.8,maxM:4.2}],
};`;
export const api=[{
  name:title,
  sig:'blocking.solveMarks({origin,headingDeg=0,spots,roles,aisles=[],spacing=[],keepOut=[],clearanceM=0})',
  returns:'{state:"planned"|"blocked",source:"provided",executed:false,feasible,choices,domains,rejected,visualConfirmed:null}',
  required:['state','executed','feasible','choices','visualConfirmed'],
  tags:['blocking','cast','layout','solve marks','aisle','ensemble','relative spacing','assign positions','staging'],
  summary:'Find independent marks for 1–6 named actors among up to 10 supplied stage-local spots. Each role may restrict allowed spots, prefer a position, limit its shift, or face a different role. Preserve clear aisles, world keep-outs and optional pairwise horizontal spacing. Report the exact feasible count and up to three solutions with checked blocking.plan input, lowest total preferred-position shift first. No game calls, cast binding, floor, navigation, gaze or visibility checks. See docs/blocking-solve-marks.md.',
  example:example+'\nreturn blocking.solveMarks(spec)',
}];
export const checks=[{
  name:'the usher bypasses the aisle and the guest keeps the only usable mark',
  code:example+'\nconst r=blocking.solveMarks(spec); return r.feasible===1 && r.choices[0].assignment.host==="left" && r.choices[0].assignment.usher==="wing" && r.executed===false',
}];

const plain = o => o!==null && typeof o==='object' && !Array.isArray(o);
const name = s => /^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(s) && !(s in Object.prototype) && s!=='then';
const finite = (n,l,h) => Number.isFinite(n) && n>=l && n<=h;
const vector = (p,len,m) => Array.isArray(p) && p.length===len && [...p].every(n=>finite(n,-m,m));
const lex = (a,b) => a===b ? 0 : a<b ? -1 : 1;
const horizontal = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);
const dist3 = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const eps=1e-9;

function segmentDistance(p,{from,to,lenSq}) {
  const x=to[0]-from[0], y=to[1]-from[1];
  const t=Math.max(0,Math.min(1,((p[0]-from[0])*x+(p[1]-from[1])*y)/lenSq));
  return Math.hypot(p[0]-from[0]-t*x,p[1]-from[1]-t*y);
}

export function install({globals,GtaError}) {
  const need=(ok,why)=>{ if (!ok) throw new GtaError(title+': '+why); };
  const fields=(o,keys,where)=>need(plain(o) && Object.keys(o).every(k=>keys.includes(k)),'unexpected '+where+' fields');
  const list=(a,max,where)=>{need(Array.isArray(a) && a.length<=max,'at most '+max+' '+where); return [...a];};

  function solveMarks(input) {
    fields(input,['origin','headingDeg','spots','roles','aisles','spacing','keepOut','clearanceM'],'layout');
    const {origin,headingDeg=0,spots,roles,aisles=[],spacing=[],keepOut=[],clearanceM=0}=input;
    need(vector(origin,3,100000) && finite(headingDeg,-360,360),'expected world origin XYZ and heading ±360°');
    need(finite(clearanceM,0,2),'clearanceM must be between 0 and 2');
    need(plain(roles) && plain(spots),'roles and spots must be named maps');
    const actors=Object.keys(roles).sort(lex), marks=Object.keys(spots).sort(lex);
    need(actors.length>=1 && actors.length<=6 && actors.every(name),'need one to six named roles');
    need(marks.length>=1 && marks.length<=10 && marks.every(name),'need one to ten named spots');
    for(const k of marks) need(vector(spots[k],3,50),'invalid local XYZ spot '+k);
    const radians=headingDeg*Math.PI/180, cos=Math.cos(radians), sin=Math.sin(radians);
    const world=([r,f,u])=>[origin[0]+r*cos-f*sin,origin[1]+r*sin+f*cos,origin[2]+u];
    const scene=Object.fromEntries(marks.map((k,i)=>[k,{local:[...spots[k]],world:world(spots[k]),i}]));
    const separation=marks.map(k=>marks.map(other=>horizontal(scene[k].world,scene[other].world)));
    const paths=list(aisles,8,'aisles').map((x,i)=>{
      fields(x,['from','to','widthM'],'aisle '+(i+1));
      need(vector(x.from,2,50) && vector(x.to,2,50) && finite(x.widthM,.2,10),
        'aisle needs local [right,forward] endpoints and a 0.2–10 m width');
      const length=horizontal(x.from,x.to);
      need(finite(length,.25,150),'aisle endpoints must be at least 0.25 m apart');
      return {from:[...x.from],to:[...x.to],widthM:x.widthM,lenSq:length*length};
    });
    const disks=list(keepOut,20,'keep-outs').map((o,i)=>{
      fields(o,['pos','radiusM'],'keep-out '+(i+1));
      need(vector(o.pos,3,100000) && finite(o.radiusM,.05,30),'keep-out needs world XYZ and a 0.05–30 m radius');
      return {pos:[...o.pos],radiusM:o.radiusM};
    });
    const constraint=new Map();
    for(const c of list(spacing,15,'spacing rules')) {
      fields(c,['roles','minM','maxM'],'spacing rule');
      need(Array.isArray(c.roles) && c.roles.length===2 && [...c.roles].every(k=>actors.includes(k)) && c.roles[0]!==c.roles[1],
        'spacing needs two distinct known roles');
      const min=c.minM===undefined ? 0 : c.minM, max=c.maxM===undefined ? 150 : c.maxM;
      need((c.minM!==undefined || c.maxM!==undefined) && finite(min,0,150) && finite(max,min,150),
        'spacing needs minM or maxM in 0–150 m, in increasing order');
      const key=[...c.roles].sort(lex).join(':');
      need(!constraint.has(key),'duplicate spacing for '+key);
      constraint.set(key,[min,max]);
    }

    const normalized={}, domains={};
    for(const role of actors) {
      const o=roles[role];
      fields(o,['allowed','prefer','maxShiftM','radiusM','face','turnDeg'],'role '+role);
      const {allowed=marks,prefer,maxShiftM,radiusM=.35,face,turnDeg}=o;
      need(Array.isArray(allowed) && allowed.length>=1 && allowed.length<=marks.length &&
        [...allowed].every(k=>marks.includes(k)) && new Set(allowed).size===allowed.length,
        role+' needs distinct known allowed spots');
      need(prefer===undefined || vector(prefer,3,50),role+' preference needs local XYZ');
      need(maxShiftM===undefined || prefer!==undefined && finite(maxShiftM,0,175),role+' maxShiftM needs a preference and 0–175 m');
      need(finite(radiusM,.05,2),role+' needs radiusM 0.05–2');
      need(face===undefined || actors.includes(face) && face!==role && turnDeg===undefined,
        role+' may face a different known role or use turnDeg, not both');
      need(turnDeg===undefined || finite(turnDeg,-180,180),role+' turnDeg must be ±180°');
      const eligible=[], excluded=[];
      for(const k of [...allowed].sort(lex)) {
        const {local,world,i}=scene[k], issues=[];
        const shift=prefer===undefined ? 0 : dist3(local,prefer);
        if(maxShiftM!==undefined && shift>maxShiftM+eps) issues.push('maxShiftM');
        paths.forEach((p,i)=>{
          if(segmentDistance(local,p)<p.widthM/2+radiusM+clearanceM-eps) issues.push('aisle '+(i+1));
        });
        disks.forEach((p,i)=>{
          if(horizontal(world,p.pos)<radiusM+p.radiusM+clearanceM-eps) issues.push('keepOut '+(i+1));
        });
        if(issues.length) excluded.push({spot:k,issues});
        else eligible.push({spot:k,shift,i});
      }
      normalized[role]={radiusM,face,turnDeg,eligible};
      domains[role]={eligible:eligible.map(x=>x.spot),excluded};
    }

    // Most constrained role first. At most 10P6 full assignments; no heuristic truncation.
    const order=[...actors].sort((a,b)=>normalized[a].eligible.length-normalized[b].eligible.length || lex(a,b));
    const pairs=Object.fromEntries(order.map((role,i)=>[role,order.slice(0,i).map(other=>({
      gap: normalized[role].radiusM+normalized[other].radiusM+clearanceM,
      range: constraint.get([role,other].sort(lex).join(':')),
    }))]));
    const selected={}, best=[], rejected={usedSpot:0,gap:0,spacing:0};
    let feasible=0, explored=0;
    const rank=(a,b)=>a.shiftMm-b.shiftMm || lex(a.key,b.key);
    function search(i,total) {
      if(i===order.length) {
        feasible++;
        const shiftMm=Math.round(total*1000), key=actors.map(k=>selected[k].spot).join(':');
        if(best.length===3 && rank({shiftMm,key},best[2])>=0) return;
        const assignment=Object.fromEntries(actors.map(k=>[k,selected[k].spot]));
        best.push({shiftMm,key,assignment});
        best.sort(rank);
        if(best.length>3) best.pop();
        return;
      }
      const role=order[i], a=normalized[role];
      for(const m of a.eligible) {
        explored++;
        let failure;
        for(let j=0;j<i;j++) {
          const n=selected[order[j]], {gap,range}=pairs[role][j];
          if (m.i===n.i) { failure='usedSpot'; break; }
          const d=separation[m.i][n.i];
          if (d<gap-eps) { failure='gap'; break; }
          if (range && (d<range[0]-eps || d>range[1]+eps)) { failure='spacing'; break; }
        }
        if(failure) { rejected[failure]++; continue; }
        selected[role]=m;
        search(i+1,total+m.shift);
      }
    }
    search(0,0);
    const choices=best.map(({assignment,shiftMm})=>{
      const marks=Object.fromEntries(actors.map(k=>{
        const {face,turnDeg,radiusM}=normalized[k];
        return [k,{offset:[...scene[assignment[k]].local],radiusM,
          ...(face===undefined?(turnDeg===undefined?{}:{turnDeg}):{face})}];
      }));
      const spec={origin:[...origin],headingDeg,clearanceM,keepOut:disks.map(x=>({pos:[...x.pos],radiusM:x.radiusM})),marks};
      const check=globals.blocking.plan(spec);
      need(check.ok,'independent blocking plan did not accept the solved marks');
      return {assignment,preferredShiftM:shiftMm/1000,minGapM:check.minGapM,spec};
    });
    return {state:feasible?'planned':'blocked',source:'provided',executed:false,visualConfirmed:null,
      feasible,explored,choices,domains,rejected,
      ...(feasible?{}:{reason:'No joint assignment satisfies the supplied mark constraints.'}),
      limits:['Only supplied horizontal footprints and marks were checked; no floor, path, camera, gaze, cast identity or placement was verified.',
        'Assignments rank by summed 3D shift from supplied preferences (rounded to 1 mm), then by spot names in role-name order.'],
    };
  }
  return {into:{blocking:{solveMarks}}};
}
