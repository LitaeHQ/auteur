// Discrete constraint solver for an authored, static set. Never queries a
// world. Input grid quality limits what optimal and infeasible can mean.
import { install as layoutInstall } from './set_layout.mjs';

const tags=['set layout','scenery','staging','constraints','grid','search','clearance','support','offline'];
const sample='const s={anchors:{deck:{pos:[0,0,0]}},assets:{plinth:{model:"stand",source:"model",box:{min:[-.4,-.4,0],max:[.4,.4,1]}}},props:{hero:{asset:"plinth",anchor:"deck",offset:[0,0,0]},double:{asset:"plinth",anchor:"deck",offset:[0,0,0]}}}; const brief={zones:{row:{anchor:"deck",min:[-2,-1],max:[2,1],points:[[-1,0],[1,0]]}},roles:{hero:["row"],double:["row"]},rules:[{a:"hero",b:"double",frame:"deck",x:[1,3],y:[-.1,.1]}]}; ';
export const api=[
  {name:'layoutSolve.plan',sig:'layoutSolve.plan(layout,{zones,roles,rules=[],maxNodes=4096,turnWeightMPerDeg=0.01})',tags,
    returns:'{ok,state:"optimal"|"candidate"|"infeasible"|"inconclusive",spec,placements,objectiveM,stats,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: find a static arrangement of 1–6 named prop roots within supplied zones. Each zone has anchor, min/max XY, points or stepM, optional floorM/yawDeg. Descendants follow as rigid support stacks. Combine authored X/Y or distance ranges between prop pivots with exact setLayout checks. Searches a finite catalog only, no rebuild or movement. See docs/layout-solve.md.',
    example:sample+'return layoutSolve.plan(s,brief)'},
  {name:'layoutSolve.check',sig:'layoutSolve.check(layout,{zones,roles,rules=[]})',tags,
    returns:'{ok,state:"fits"|"violated",violations,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: recheck the complete supplied layout, stack bounds, zone headings and pivot rules independently after editing. Unlike plan(), check accepts an unlisted in-zone position between grid points. No scene sampling or execution.',
    example:sample+'return layoutSolve.check(s,brief)'},
];

const rad=Math.PI/180, EPS=1e-8, maxCoord=100000;
const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const own=(o,k)=>Object.hasOwn(o,k);
const dict=o=>o&&typeof o==='object'&&!Array.isArray(o);
const finite=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
const norm=d=>(d%360+360)%360;
const turn=(a,b)=>norm(a-b+180)-180;
const spin=([x,y],a)=>[x*Math.cos(a*rad)-y*Math.sin(a*rad),x*Math.sin(a*rad)+y*Math.cos(a*rad)];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const add=(a,b)=>[a[0]+b[0],a[1]+b[1]];
const contained=(p,z)=>p.every((v,i)=>v>=z.min[i]-EPS&&v<=z.max[i]+EPS);
const difference=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
const boxCorners=({min,max})=>[[min[0],min[1]],[max[0],min[1]],[max[0],max[1]],[min[0],max[1]]];

export function install({GtaError}) {
  const setLayout=layoutInstall({GtaError}).globals.setLayout;
  const need=(valid,message)=>{if(!valid) throw new GtaError('layoutSolve: '+message);};
  function fields(o,opts,what) {
    need(dict(o)&&Object.keys(o).every(k=>opts.includes(k)),what+' has unknown fields or is not an object');
  }
  function num(v,min,max,what) {
    need(finite(v,min,max),what+' must be '+min+'..'+max);
    return v;
  }
  function xy(v,what) {
    need(Array.isArray(v)&&v.length===2,what+' needs a pair');
    return [...v].map(n=>num(n,-500,500,what));
  }
  function range(v,min,max,what) {
    need(Array.isArray(v)&&v.length===2,what+' requires [min,max]');
    const a=[...v].map(n=>num(n,min,max,what));
    need(a[1]>=a[0],what+' maximum precedes minimum');
    return a;
  }
  const inRange=(v,r)=>v>=r[0]-EPS&&v<=r[1]+EPS;
  function named(o,max,what) {
    need(dict(o),what+' needs a named map');
    const pairs=Object.entries(o),keys=pairs.map(([k])=>k.toLowerCase());
    need(pairs.length>=1&&pairs.length<=max&&new Set(keys).size===keys.length,
      what+' needs 1–'+max+' distinct names (case-insensitive)');
    need(pairs.every(([k])=>/^[A-Za-z][\w-]{0,31}$/.test(k)&&!(k in Object.prototype)&&k!=='then'),
      'invalid '+what+' name');
    return pairs;
  }
  function local(world,frame) {
    return spin(sub(world,frame.pos),-frame.yawDeg);
  }
  function parse(layout,brief) {
    fields(brief,['zones','roles','rules','maxNodes','turnWeightMPerDeg'],'brief');
    const {zones,roles,rules=[],maxNodes=4096,turnWeightMPerDeg=.01}=brief;
    need(Number.isInteger(maxNodes)&&maxNodes>=1&&maxNodes<=8192,'maxNodes must be an integer 1–8192');
    num(turnWeightMPerDeg,0,1,'turnWeightMPerDeg');
    const baseline=setLayout.plan(layout);
    const zonePairs=named(zones,12,'zones').map(([name,z])=>{
      fields(z,['anchor','min','max','points','stepM','floorM','yawDeg'],name);
      need(typeof z.anchor==='string'&&own(baseline.anchors,z.anchor),'unknown anchor for '+name);
      const frame=baseline.anchors[z.anchor], min=xy(z.min,name+' min'),max=xy(z.max,name+' max');
      need(min.every((v,i)=>max[i]-v>=.001),'increasing zone bounds for '+name);
      const floorM=num(z.floorM===undefined?0:z.floorM,-100,100,name+' floorM');
      const angles=z.yawDeg===undefined?[0]:z.yawDeg;
      need(Array.isArray(angles)&&angles.length>=1&&angles.length<=8,name+' needs 1–8 yawDeg choices');
      const heading=[...angles].map(d=>norm(frame.yawDeg+num(d,-360,360,name+' yawDeg')));
      need(new Set(heading).size===heading.length,'duplicate normalized headings for '+name);
      let points=[];
      need((z.points===undefined)!==(z.stepM===undefined),'choose points or stepM for '+name);
      if (z.points!==undefined) {
        need(Array.isArray(z.points)&&z.points.length>=1&&z.points.length<=96,name+' needs 1–96 points');
        points=[...z.points].map(p=>xy(p,name+' point'));
        need(points.every(p=>contained(p,{min,max})),'point outside '+name);
      } else {
        const step=num(z.stepM,.01,100,name+' stepM');
        const counts=min.map((v,i)=>Math.floor((max[i]-v+EPS)/step)+1);
        need(counts[0]*counts[1]<=96,'grid has more than 96 points in '+name);
        for(let i=0;i<counts[0];i++) for(let j=0;j<counts[1];j++)
          points.push([min[0]+i*step,min[1]+j*step]);
      }
      need(new Set(points.map(p=>p.join(','))).size===points.length,'duplicate positions for '+name);
      return [name,{name,min,max,points,floorM,heading,frame}];
    });
    const parsedZones=Object.fromEntries(zonePairs);
    const pairs=named(roles,6,'roles').map(([r,names])=>{
      need(own(baseline.marks,r)&&baseline.marks[r].on===undefined,'role must be a named support root: '+r);
      need(Array.isArray(names)&&names.length>=1&&names.length<=12&&new Set(names).size===names.length&&
        [...names].every(n=>typeof n==='string'&&own(parsedZones,n)),'role '+r+' needs distinct declared zones');
      return [r,[...names].map(n=>parsedZones[n])];
    });
    const rootOf={};
    for (const [name,first] of Object.entries(baseline.marks)) {
      let r=name,m=first;
      while(m.on!==undefined){r=m.on;m=baseline.marks[r];}
      rootOf[name]=r;
    }
    const rootGroups=Object.fromEntries(pairs.map(([r,z])=>[r,Object.keys(rootOf).filter(n=>rootOf[n]===r)]));
    need(Array.isArray(rules)&&rules.length<=24,'rules needs 0–24 entries');
    const parsedRules=[...rules].map((r,index)=>{
      fields(r,['a','b','frame','x','y','distanceM'],'rule '+index);
      need(typeof r.a==='string'&&typeof r.b==='string'&&r.a!==r.b&&
        own(baseline.marks,r.a)&&own(baseline.marks,r.b),'rule '+index+' needs two distinct prop names');
      need(r.x!==undefined||r.y!==undefined||r.distanceM!==undefined,'empty rule '+index);
      need((r.x===undefined&&r.y===undefined)?r.frame===undefined:
        typeof r.frame==='string'&&own(baseline.anchors,r.frame),'X or Y needs a named frame, distance alone does not');
      return {...r,index,
        x:r.x===undefined?null:range(r.x,-2000,2000,'x'),
        y:r.y===undefined?null:range(r.y,-2000,2000,'y'),
        distanceM:r.distanceM===undefined?null:range(r.distanceM,0,2000,'distanceM')};
    });
    return {layout,baseline,roles:pairs,rootGroups,rootOf,rules:parsedRules,maxNodes,turnWeightMPerDeg};
  }

  function stackInZone(marks,root,members,z) {
    const m=marks[root];
    if (!z.heading.some(h=>Math.abs(turn(h,m.headingDeg))<=EPS)) return false;
    if (Math.abs((m.pos[2]+m.box.min[2])-(z.frame.pos[2]+z.floorM))>EPS) return false;
    return members.every(n=>{
      const p=marks[n];
      return boxCorners(p.box).every(c=>contained(local(add(p.pos,spin(c,p.headingDeg)),z.frame),z));
    });
  }

  function ruleErrors(marks,anchors,rules) {
    const out=[];
    for (const {a,b,index,frame,x,y,distanceM} of rules) {
      if (!own(marks,a)||!own(marks,b)) continue;
      const d=sub(marks[a].pos,marks[b].pos);
      const distance=Math.hypot(...d);
      const q=frame===undefined?null:spin(d,-anchors[frame].yawDeg);
      const checks=[[x,q?.[0],'x'],[y,q?.[1],'y'],[distanceM,distance,'distanceM']];
      for(const [req,value,axis] of checks)
        if(req&&!inRange(value,req))out.push({kind:'rule',index,a,b,axis,value,required:req});
    }
    return out;
  }

  function check(layout,brief) {
    const s=parse(layout,brief), {baseline}=s, issues=[];
    if(!baseline.ok)issues.push({kind:'layout',conflictCount:baseline.conflictCount,first:baseline.conflicts[0]});
    const zones={};
    for (const [r,choices] of s.roles) {
      const winners=choices.filter(z=>stackInZone(baseline.marks,r,s.rootGroups[r],z)).map(z=>z.name);
      if (!winners.length) issues.push({kind:'zone',role:r});
      zones[r]=winners;
    }
    issues.push(...ruleErrors(baseline.marks,baseline.anchors,s.rules));
    return {...evidence,ok:!issues.length,state:issues.length?'violated':'fits',zones,violations:issues};
  }

  function place(s,root,members,z,point,heading) {
    const {baseline,layout}=s, first=baseline.marks[root];
    const xyPos=add(z.frame.pos,spin(point,z.frame.yawDeg));
    const pos=[...xyPos,z.frame.pos[2]+z.floorM-first.box.min[2]], rotate=turn(heading,first.headingDeg);
    const edits={},marks={};
    for (const n of members) {
      const m=baseline.marks[n], prop=layout.props[n],frame=baseline.anchors[prop.anchor];
      const next=[...add(pos,spin(sub(m.pos,first.pos),rotate)),pos[2]+m.pos[2]-first.pos[2]];
      const xyOffset=local(next,frame);
      const offset=[...xyOffset,n===root?next[2]-frame.pos[2]:0];
      if (![...next,...offset].every(d=>Math.abs(d)<=maxCoord)) return null;
      const yawDeg=norm(m.headingDeg+rotate-frame.yawDeg);
      edits[n]={...prop,offset,yawDeg};
      marks[n]={pos:next,headingDeg:norm(m.headingDeg+rotate),box:m.box};
    }
    if(!stackInZone(marks,root,members,z)) return null;
    return {edits,marks,zone:z.name,point,heading,objective:difference(pos,first.pos)+s.turnWeightMPerDeg*Math.abs(rotate)};
  }

  function plan(layout,brief) {
    const s=parse(layout,brief), {baseline,maxNodes}=s;
    const search={catalog:{},expanded:0,prunedByScore:0,prunedByGeometry:0,prunedByRule:0,exhaustive:true};
    const fail=(state,first)=>({...evidence,ok:false,state,spec:null,placements:null,objectiveM:null,first,stats:search});
    const domains=[];
    let total=0;
    for (const [root,zones] of s.roles) {
      total+=zones.reduce((sum,z)=>sum+z.points.length*z.heading.length,0);
      need(total<=384,'catalog exceeds 384 role/point/heading choices');
      const candidates=[];
      for (const z of zones) for (const p of z.points) for (const h of z.heading) {
        const o=place(s,root,s.rootGroups[root],z,p,h);
        if(o)candidates.push(o);
      }
      search.catalog[root]=candidates.length;
      candidates.sort((a,b)=>a.objective-b.objective);
      domains.push({root,candidates});
    }
    const empty=domains.find(d=>!d.candidates.length);
    if(empty)return fail('infeasible',{kind:'zone',role:empty.root});
    const fixed=Object.fromEntries(Object.entries(layout.props).filter(([n])=>!own(s.rootGroups,s.rootOf[n])));
    const fixedPlan=Object.keys(fixed).length?setLayout.plan({...layout,props:fixed}):{ok:true,marks:{}};
    if (!fixedPlan.ok) return fail('infeasible',{kind:'fixedLayout',first:fixedPlan.conflicts[0]});
    const fixedIssues=ruleErrors(fixedPlan.marks,baseline.anchors,s.rules);
    if (fixedIssues.length) return fail('infeasible',fixedIssues[0]);
    domains.sort((a,b)=>a.candidates.length-b.candidates.length);
    const lower=[0];
    for(let i=domains.length-1;i>=0;i--)
      lower[i]=domains[i].candidates[0].objective+(lower[i+1]??0);
    let best=null, first=null;
    const solo=new WeakMap(), pair=new WeakMap();
    function solidIssue(c,chosen) {
      // The exact setLayout checks consist of support inside a rigid stack,
      // obstacles/props against fixed geometry, and cross-stack clearance.
      // Keep singleton and pair decisions as bounded ephemeral search caches.
      if(!solo.has(c)) {
        const check=setLayout.plan({...layout,props:{...fixed,...c.edits}});
        solo.set(c,check.ok?null:check.conflicts[0]);
      }
      const issue=solo.get(c);
      if(issue) return issue;
      if(!pair.has(c))pair.set(c,new WeakMap());
      const cached=pair.get(c);
      for(const row of chosen) {
        if(!cached.has(row)) {
          const check=setLayout.plan({...layout,keepOut:{},props:{...row.edits,...c.edits}});
          cached.set(row,check.ok?null:check.conflicts[0]);
        }
        const problem=cached.get(row);
        if(problem)return problem;
      }
      return null;
    }
    function searchNext(idx,props,marks,choices,chosen,objectiveM) {
      if(idx===domains.length){
        best={spec:{...layout,props},placements:choices,objectiveM};
        return;
      }
      const {root,candidates}=domains[idx];
      for(const c of candidates) {
        const cost=objectiveM+c.objective;
        if(best&&cost+(lower[idx+1]??0)>=best.objectiveM) {search.prunedByScore++;continue;}
        if(search.expanded===maxNodes){search.exhaustive=false;return;}
        search.expanded++;
        const nextMarks={...marks,...c.marks};
        const issues=ruleErrors(nextMarks,baseline.anchors,s.rules);
        if(issues.length){search.prunedByRule++;first??=issues[0];continue;}
        const problem=solidIssue(c,chosen);
        if(problem){
          search.prunedByGeometry++;
          first??={kind:'layout',role:root,zone:c.zone,first:problem};
          continue;
        }
        searchNext(idx+1,{...props,...c.edits},nextMarks,{...choices,[root]:{zone:c.zone,point:[...c.point],headingDeg:c.heading}},[...chosen,c],cost);
        if(!search.exhaustive) return;
      }
    }
    searchNext(0,fixed,fixedPlan.marks,{},[],0);
    if(!best) return fail(search.exhaustive?'infeasible':'inconclusive',first);
    const [frame]=Object.keys(baseline.anchors);
    const {pos,yawDeg}=baseline.anchors[frame];
    const worldKeepOut=Object.fromEntries(Object.entries(layout.keepOut??{}).filter(([,q])=>q.anchor===undefined));
    best.spec=setLayout.rebase(best.spec,{anchor:frame,at:pos,yawDeg,worldKeepOut}).spec;
    const fit=check(best.spec,brief);
    if(!fit.ok) return fail('inconclusive',{kind:'recheck',violations:fit.violations});
    return {...evidence,ok:true,state:search.exhaustive?'optimal':'candidate',...best,stats:search};
  }

  return {globals:{layoutSolve:{plan,check}}};
}
