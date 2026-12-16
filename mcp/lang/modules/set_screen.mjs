// Compare authored spatial alternates on the same authored stage and shot rig.
// No game connection, files, release approval, model resolver, or capture authority.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';
import {inspectFirstTake} from './first_take.mjs';
import {install as makeJourney} from './set_journey.mjs';
import {install as makeLayout} from './set_layout.mjs';
import {install as makeProxy} from './proxy_glb.mjs';

const briefFormat='auteur.set-screen-brief/1',format='auteur.set-screen/1';
const limits='Authored boxes and two static proxy samples per shared view; no motion, room visibility beyond rendered boxes, actual appeal, GTA geometry, capture, or build/cleanup permission.';
const tags=['compare authored set variants','shared stage camera','first take','independent placement replay','offline'];
const demo='const a={min:[-.12,-.12,0],max:[.12,.12,.4]};const reference={anchors:{deck:{pos:[0,0,0]}},assets:{stock:{model:"ceramic",source:"model",box:a}},props:{west:{asset:"stock",anchor:"deck",offset:[-3,-2,0]},east:{asset:"stock",anchor:"deck",offset:[-1.6,-2,0]},north:{asset:"stock",anchor:"deck",offset:[-3,-1,0]},seal:{asset:"stock",anchor:"deck",offset:[-1.55,-.9,.2]}}};const survey={sample:"supplied",rows:Object.entries(reference.props).map(([id,q])=>({id,model:"ceramic",box:a,pos:q.offset,yawDeg:0,scale:1}))};const location={reference,brief:{anchor:"deck",fit:["west","east","north"],witness:["seal"]},survey};const layout={anchors:{deck:{pos:[0,0,0]}},assets:{stock:{model:"plinth",source:"model",box:{min:[-.32,-.32,0],max:[.32,.32,.8]}}},props:{stand:{asset:"stock",anchor:"deck",offset:[.3,1.8,0]}}};const b={location,author:{layout,anchor:"deck"},space:{floor:{min:[-4,-3],max:[4,3]},walls:{},fixedKeepOut:{}},travel:{from:[-2,0],to:[2,0],envelope:{widthM:.5,lengthM:.5,heightM:1.75}}};const c=JSON.parse(JSON.stringify(b));c.author.layout.props.stand.offset=[1,1.8,0];const pack=brief=>({brief,placement:setJourney.handoff(setJourney.plan(brief)),roles:{hero:"stand"}});const screen={format:"auteur.set-screen-brief/1",baseline:"amber",cases:{amber:pack(b),blue:pack(c)},rig:{clock:{source:"shared",num:24,den:1},frame:12,views:{wide:{pos:[0,-6,2],target:[0,0,1],fov:48}},order:["wide"],controls:{token:"seal"},checks:{hero:{minPixels:10,minVisiblePermille:300},token:{minPixels:3,minVisiblePermille:300}}}};';
export const api=[
  {name:'setScreen.plan',sig:'setScreen.plan({format,baseline,cases,rig})',tags,
    returns:'{state,commonView,views,variants,frame,sha256,visualConfirmed:null,runtime:"blocked"}',
    summary:'Offline. Replay comparable SetJourney placements, keep one shared room, route brief, datum, shot rig and withheld control. Compare every authored alternative through exactly the same cameras, and expose assembly deltas and first-take inputs. No game requests.',
    example:demo+'return setScreen.plan(screen);'},
  {name:'setScreen.firstTake',sig:'setScreen.firstTake(original,caseId,view?)',tags,
    returns:'auteur.first-take/1 spec',
    summary:'Offline. Get the exact reusable FirstTake spec for one candidate and view. Omit the view only when the comparison found a common passing camera. This is a static authored proxy, not a received frame.',
    example:demo+'const p=setScreen.plan(screen);return setScreen.firstTake(p,"blue");'},
  {name:'setScreen.handoff',sig:'setScreen.handoff(original)',tags,
    returns:'{format:"auteur.set-screen/1",frame,rig,commonView,variants,artifacts,sha256,evidence}',
    summary:'Offline. Retrieve a portable comparison receipt pinning each original placement, modeled route, shot witness, and file. See docs/set-screen.md for independently replayable JSON, PNG and GLB.',
    example:demo+'return setScreen.handoff(setScreen.plan(screen));'},
  {name:'setScreen.check',sig:'setScreen.check(brief,receipt)',tags,
    returns:'{state:"checked"|"blocked",reason?,commonView?,sha256?,visualConfirmed:null,runtime:"blocked"}',
    summary:'Offline. Independently rerun original placements, cameras, route/assembly comparison and encode the bytes again. Rehashing an edited receipt cannot substitute for exact reproduction.',
    example:demo+'const p=setScreen.plan(screen);return setScreen.check(screen,setScreen.handoff(p));'},
];

const evidence={source:'supplied-model',runtime:'blocked',executed:false,visualConfirmed:null,worldClearance:null,humanReview:null,limits};
const own=(o,k)=>Object.hasOwn(o,k),obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,27}$/i.test(x)&&!(x in Object.prototype)&&x!=='prototype'&&x!=='then';
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const vec=(x,k,a,b)=>Array.isArray(x)&&x.length===k&&x.every(y=>finite(y,a,b));
const clone=x=>JSON.parse(JSON.stringify(x));
const stable=x=>Array.isArray(x)?x.map(stable):obj(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const sha=b=>createHash('sha256').update(b).digest('hex');
const fingerprint=x=>sha(JSON.stringify(stable(x)));
const same=(a,b)=>fingerprint(a)===fingerprint(b);
const json=x=>Buffer.from(JSON.stringify(stable(x),null,2)+'\n');
const map=(x,f)=>Object.fromEntries(Object.entries(x).map(([k,v])=>[k,f(k,v)]));
const block=(reason,x={})=>({...evidence,state:'blocked',reason,...x});
const degree=Math.PI/180, E=1e-8;
const norm=d=>(d%360+360)%360;
const near=(x,y)=>Math.abs(x-y)<=E;
const distance=(a,b)=>Math.hypot(...a.map((v,k)=>v-b[k]));
const rotate=([x,y,z],yaw)=>[x*Math.cos(yaw*degree)-y*Math.sin(yaw*degree),x*Math.sin(yaw*degree)+y*Math.cos(yaw*degree),z];
const digits=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
function copy(input,need){
  let nodes=85000, chars=440000;
  function one(x,depth){
    need(--nodes>=0&&depth<=24,'bounded acyclic input required');
    if(x===null||typeof x==='boolean'||Number.isFinite(x))return x;
    if(typeof x==='string'){need(x.length<=180&&(chars-=x.length)>=0,'text budget exceeded');return x;}
    need(typeof x==='object'&&!isProxy(x),'expected only inert JSON');
    const arr=Array.isArray(x), proto=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need(arr||proto===null||(!isProxy(proto)&&Object.getPrototypeOf(proto)===null),'expected a plain record');
    if(arr)need(keys.pop()==='length'&&keys.length===x.length&&x.length<=256,'bounded dense array required');
    const out=arr?[]:Object.create(null);
    for(const [i,k] of keys.entries()){
      const d=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string'&&k.length<=64&&(chars-=k.length)>=0&&(!arr||k===String(i))&&
        d.enumerable&&own(d,'value'),'expected own data, not getters');
      out[k]=one(d.value,depth+1);
    }
    return out;
  }
  return stable(one(input,0));
}

export function install({GtaError}){
  const journey=makeJourney({GtaError}).globals.setJourney, layout=makeLayout({GtaError}).globals.setLayout;
  const proxy=makeProxy({GtaError}), pr=proxy.globals.proxyGlb, receipts=new WeakMap();
  const need=(x,why)=>{if(!x)throw new GtaError('setScreen: '+why);};
  const fields=(x,ks,label)=>need(obj(x)&&Object.keys(x).every(k=>ks.includes(k)),'unexpected '+label+' fields');
  function keys(x,min,max,label){
    const l=obj(x)?Object.keys(x):[];
    need(obj(x)&&int(l.length,min,max)&&l.every(id)&&new Set(l.map(k=>k.toLowerCase())).size===l.length,
      'need '+min+'–'+max+' distinct '+label+' names');
    return l;
  }
  function context(raw){
    const b=copy(raw,need);
    fields(b,['format','baseline','cases','rig'],'screen brief');
    need(b.format===briefFormat,'expected '+briefFormat);
    const cases=keys(b.cases,2,4,'case');
    need(cases.includes(b.baseline),'baseline must name a candidate');
    const g=b.rig;
    fields(g,['clock','frame','views','order','controls','occluders','checks','size'],'rig');
    fields(g.clock,['source','num','den'],'clock');
    const c=g.clock;
    const gcd=(a,b)=>b?gcd(b,a%b):a;
    need(id(c.source)&&int(c.num,1,120000)&&int(c.den,1,2000)&&gcd(c.num,c.den)===1&&finite(c.num/c.den,6,120)&&
      int(g.frame,0,Math.floor(600*c.num/c.den)-1),'use a reduced exact edit rate and two in-range authored hold frames');
    const views=keys(g.views,1,3,'view');
    need(Array.isArray(g.order)&&g.order.length===views.length&&new Set(g.order).size===views.length&&
      g.order.every(k=>views.includes(k)),'order must list each exact shared view once');
    for(const [k,v] of Object.entries(g.views)){
      fields(v,['pos','target','fov','rollDeg'],k+' local view');
      need(vec(v.pos,3,-500,500)&&vec(v.target,3,-500,500)&&Math.hypot(v.pos[0]-v.target[0],v.pos[1]-v.target[1])>1e-7&&
        finite(v.fov,10,120)&&finite(v.rollDeg??0,-180,180),'invalid local camera '+k);
    }
    const ctr=keys(g.controls,1,2,'withheld control'), occ=keys(g.occluders??{},0,3,'common occluder');
    const rows=[...Object.values(g.controls),...Object.values(g.occluders??{})];
    need(rows.every(k=>typeof k==='string'&&k.length<=64)&&new Set(rows).size===rows.length,
      'use distinct supplied row IDs for controls and optional opaque context');
    const size=g.size??[128,80];
    need(Array.isArray(size)&&size.length===2&&int(size[0],96,160)&&int(size[1],64,96),'invalid shared proxy display size');
    const checks=keys(g.checks,2,4,'required check');
    const targets=checks.filter(k=>!ctr.includes(k)), named=[...targets,...ctr,...occ];
    need(ctr.every(k=>checks.includes(k))&&targets.length>=1&&new Set(named.map(k=>k.toLowerCase())).size===named.length&&
      named.every(k=>!views.some(v=>k.toLowerCase()===v.toLowerCase())),'targets, controls, context and camera names cannot alias');
    for(const [k,s] of Object.entries(g.checks)){
      fields(s,['minPixels','minVisiblePermille','safe'],k+' test');
      need(int(s.minPixels,1,size[0]*size[1])&&int(s.minVisiblePermille,1,1000)&&
        (s.safe===undefined||vec(s.safe,4,0,1)&&s.safe[0]<s.safe[2]&&s.safe[1]<s.safe[3]),'invalid check threshold '+k);
    }
    for(const [caseId,x] of Object.entries(b.cases)){
      fields(x,['brief','placement','roles'],'candidate '+caseId);
      fields(x.roles,targets,caseId+' role bindings');
      need(Object.keys(x.roles).length===targets.length&&new Set(Object.values(x.roles)).size===targets.length&&
        targets.every(k=>typeof x.roles[k]==='string')&&obj(x.brief)&&obj(x.placement),
        'pin each distinct target to exactly one authored role in '+caseId);
    }
    return {b,g,c,ctr,occ,targets,size,cases};
  }

  function build(raw){
    const t=context(raw), {b,g,c,ctr,occ,targets,cases,size}=t, briefSha256=fingerprint(b);
    const all={}, attempts={}, files=new Map();
    const A=b.cases[b.baseline], common={location:A.brief.location,site:A.brief.space,travel:A.brief.travel};
    need(obj(common.location)&&obj(common.site)&&obj(common.travel),'baseline needs an original journey brief');
    const lock=fingerprint(common), hd=A.placement.frame;
    const err=(reason,extra)=>block(reason,{briefSha256,...extra});
    for(const k of cases){
      const x=b.cases[k], {brief,placement}=x;
      if(!obj(brief.location)||!obj(brief.space)||!obj(brief.travel)||
        lock!==fingerprint({location:brief.location,site:brief.space,travel:brief.travel}))
        return {result:err('sharedStageChanged',{case:k})};
      const review=journey.check(brief,placement);
      if(review.state!=='checked')return {result:err('placementNotReproduced',{case:k,detail:review.reason??review.state})};
      const h=placement.frame;
      if(!same(h,hd))return {result:err('worldFrameChanged',{case:k})};
      // A checked SetJourney route alone does not make a first-take draft.
      // Reconstruct every authored box from its own placement and preserve
      // the original bind independently of any report from a renderer.
      const source=layout.plan(placement.layout), m=source.marks;
      if(!source.ok)return {result:err('assemblyNotReproduced',{case:k})};
      for(const q of targets)if(!own(m,x.roles[q]))return {result:err('targetMissing',{case:k,target:q})};
      const names=map(m,(key)=>targets.find(q=>x.roles[q]===key)??key);
      if(!Object.values(names).every(id)||new Set(Object.values(names).map(x=>x.toLowerCase())).size!==Object.keys(names).length||
        Object.values(names).some(q=>[...ctr,...occ,...g.order].some(k=>k.toLowerCase()===q.toLowerCase())))
        return {result:err('proxyRoleAlias',{case:k})};
      if(Object.keys(names).length+ctr.length+occ.length>12)return {result:err('opaqueProxyBoxLimit',{case:k,limit:12})};
      all[k]={x,source,names};
    }

    const local=pos=>rotate(pos.map((v,j)=>v-hd.pos[j]),-hd.yawDeg);
    const world=pos=>rotate(pos,hd.yawDeg).map((v,j)=>v+hd.pos[j]);
    const gxy=common.location.survey.rows;
    const witnessIds=A.placement.scope.matchedRows.slice(common.location.brief.fit.length);
    const shared={};
    for(const [name,rowId] of Object.entries({...g.controls,...g.occluders})){
      const row=gxy.find(v=>v.id===rowId), control=ctr.includes(name);
      if(!row||control&&!witnessIds.includes(rowId))return {result:err('controlNotWithheldOrContextMissing',{role:name,row:rowId})};
      const min=row.box.min.map(v=>v*row.scale),max=row.box.max.map(v=>v*row.scale),pos=local(row.pos);
      shared[name]={pos,min,max,rotDeg:[0,0,norm(row.yawDeg-hd.yawDeg)],colour:control?'#65c7ad':'#858e98'};
    }
    const rig={clock:c,frames:[g.frame,g.frame+1],checks:g.checks,size,order:g.order,
      localViews:g.views,worldViews:map(g.views,(_,v)=>({...v,pos:world(v.pos),target:world(v.target)})),
      controlRows:g.controls,explicitOccluders:g.occluders??{},unrenderedSurveyRows:gxy.map(x=>x.id).filter(k=>![...Object.values(g.controls),...Object.values(g.occluders??{})].includes(k)),
      support:'local metre axes relative to frame; Y-up only inside exported glTF'};
    const rolesByCase={};
    for(const k of cases){
      const {x,source,names}=all[k], boxes={...shared}, marks={};
      for(const [orig,m] of Object.entries(source.marks)){
        const name=names[orig], pos=local(m.pos), yaw=norm(m.headingDeg-hd.yawDeg);
        const box={pos,min:m.box.min,max:m.box.max,rotDeg:[0,0,yaw],
          colour:targets.includes(name)?'#e5935a':'#8796b7'};
        if(!vec(pos,3,-100000,100000)||!vec(box.min,3,-100,100)||!vec(box.max,3,-100,100))
          return {result:err('proxyBoxOutsideSupportedRange',{case:k,role:name})};
        boxes[name]=box;
        marks[name]={originalRole:orig,pos,yaw,min:box.min,max:box.max,scale:m.scale,
          stock:m.model??m.label??m.asset,source:m.source,support:m.on===undefined?null:names[m.on]};
      }
      rolesByCase[k]=marks;
      const controls=Object.keys(shared).map(name=>shared[name]);
      if(controls.some(box=>!vec(box.pos,3,-100000,100000)||!vec(box.min,3,-100,100)||!vec(box.max,3,-100,100)))
        return {result:err('sharedBoxOutsideSupportedRange')};
      const spec={format:'auteur.first-take/1',title:'Set variant '+k,clock:c,size,scene:{boxes,frames:rig.frames.map(frame=>({frame}))},
        views:g.views,initial:g.order[0],repairs:g.order.slice(1),
        checks:Object.entries(g.checks).map(([name,v])=>({id:name,role:name,type:targets.includes(name)?'target':'control',from:g.frame,to:g.frame+2,...v}))};
      const internal=inspectFirstTake(spec,need);
      const results=Object.fromEntries(g.order.map(name=>{
        const a=name===spec.initial?internal.baseline:internal.alternative(name).attempt;
        return [name,{pass:a.pass,attemptSha256:a.attemptSha256,pngSha256:a.artifact.sha256,
          checked:a.rows.length,failed:a.rows.filter(v=>!v.pass).map(({check,role,type,frame,reason})=>({check,role,type,frame,reason}))}];
      }));
      attempts[k]={spec,results};
    }

    const commonView=g.order.find(v=>cases.every(k=>attempts[k].results[v].pass))??null;
    const variants=map(all,(k,v)=>{
      const h=v.x.placement, w=h.route.worldPath,
        routeM=w.slice(1).reduce((s,z,i)=>s+distance(w[i],z),0),
        baseline=rolesByCase[b.baseline], current=rolesByCase[k];
      const added=Object.keys(current).filter(name=>!own(baseline,name)), removed=Object.keys(baseline).filter(name=>!own(current,name));
      const changed=Object.keys(current).filter(name=>own(baseline,name)).flatMap(name=>{
        const {originalRole, ...a}=baseline[name], {originalRole:role,...b}=current[name];
        const changes=Object.keys(a).filter(f=>f==='pos'?distance(a.pos,b.pos)>E:f==='yaw'?Math.min(norm(a.yaw-b.yaw),norm(b.yaw-a.yaw))>E:
          (['min','max'].includes(f)?distance(a[f],b[f])>E:f==='scale'?!near(a.scale,b.scale):a[f]!==b[f]));
        return changes.length?[{role:name,changes}]:[];
      });
      return {placementSha256:h.sha256,assembly:'reproduced',repair:h.repair.id,roleBindings:v.x.roles,
        delta:{added,removed,changed},route:{modeled:'reproduced',sha256:fingerprint(h.route),lengthM:routeM,open:h.route.draft.open,
          sameAsBaseline:same(h.route,A.placement.route)},prefab:h.exports.prefab.state,views:attempts[k].results,
        cameraInputScope:'all authored scenery, plus specified supplied survey boxes only'};
    });

    for(const [k,v] of Object.entries(attempts)){
      const {spec}=v, owner=b.cases[k];
      files.set(k+'.brief.json',json(owner.brief));files.set(k+'.placement.json',json(owner.placement));
      for(const name of g.order){
        // Rebase just the selected view as an initial, unrepairable shot.
        // Re-render this exact spec: its receipt must stand on its own
        // rather than inherit the comparison-view attempt checksum.
        const cameraSpec={...spec,initial:name,repairs:[]};
        const one=inspectFirstTake(cameraSpec,need).baseline;
        need(one.artifact.sha256===v.results[name].pngSha256&&one.pass===v.results[name].pass,
          'standalone FirstTake did not reproduce shared camera pixels/checks');
        v.results[name].standaloneAttemptSha256=one.attemptSha256;
        files.set(k+'.'+name+'.take.json',json(cameraSpec));files.set(k+'.'+name+'.proxy.png',one.bytes);
      }
      const assets={}, props=[];
      for(const [name,x] of Object.entries(spec.scene.boxes)){
        const {pos,rotDeg,...box}=x, asset='box'+(props.length+1);
        assets[asset]=box;props.push({id:name,asset,keys:[{atS:0,pos,rotDeg}]});
      }
      const scene={format:'auteur.proxy-scene/1',name:'Set variant '+k,assets,props,
        cameras:g.order.map(name=>{
          const {fov,...key}=g.views[name];
          return {id:name,fov,aspect:size[0]/size[1],keys:[{atS:0,...key}]};
        })};
      const encoded=pr.plan(scene);
      files.set(k+'.editable.glb',proxy.binary(encoded));
    }
    const frame={...hd,axes:'right-handed XYZ local metres',toWorld:'rotate local XY by yawDeg then add pos'};
    const p={format,briefSha256,stageSha256:lock,baseline:b.baseline,frame,rig,commonView,
      status:commonView===null?'no-common-view':'shared-view',variants,evidence,
      artifacts:[...files].map(([name,bytes])=>({name,bytes:bytes.length,sha256:sha(bytes)}))};
    const payload={...p,sha256:fingerprint(p)};
    const result={...evidence,state:p.status,commonView,sha256:payload.sha256,frame,variants:Object.entries(variants)
      .map(([caseId,v])=>({case:caseId,repair:v.repair,route:v.route,delta:v.delta,views:g.order.map(name=>({name,pass:v.views[name].pass,
        firstFailed:v.views[name].failed[0]??null}))}))};
    return {result,payload,files};
  }
  function plan(b){
    const x=build(b);
    if(x.payload)receipts.set(x.result,x);
    return x.result;
  }
  const lookup=p=>{const x=receipts.get(p);need(!!x,'use the original setScreen.plan in this invocation');return x;};
  function handoff(p){return clone(lookup(p).payload);}
  function firstTake(p,caseId,view){
    const x=lookup(p), k=view??x.payload.commonView;
    const why='select a valid explicit case/view; omitted view requires a common passing camera';
    need(id(caseId)&&id(k),why);
    const file=caseId+'.'+k+'.take.json';
    need(x.files.has(file),why);
    return JSON.parse(x.files.get(file).toString('utf8'));
  }
  function check(brief,raw){
    const h=copy(raw,need);
    need(obj(h)&&h.format===format&&digits(h.sha256),'unsupported comparison receipt or checksum');
    const {sha256,...payload}=h;
    if(fingerprint(payload)!==sha256)return block('receiptChanged');
    const fresh=build(brief);
    if(!fresh.payload)return {...fresh.result,sourceReplay:false};
    if(fresh.payload.sha256!==sha256)return block('comparisonDoesNotReplay',{actualSha256:fresh.payload.sha256});
    return {...evidence,state:'checked',sha256,commonView:h.commonView,sourceReplay:true};
  }
  function bytes(p){return new Map([...lookup(p).files].map(([name,data])=>[name,Buffer.from(data)]));}
  return {globals:{setScreen:{plan,firstTake,handoff,check}},bytes};
}
