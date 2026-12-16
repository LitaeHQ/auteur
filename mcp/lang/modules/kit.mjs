// Plan a fictional assembly by matching authored upright socket frames.
// No engine, existing entity, native, materials, game or file operations.
const tags=['snap sockets','modular kit','scenery assembly','connectors','port frames','modular props','close a loop','set layout'];
const ex=`const box={min:[-.1,-1,0],max:[.1,1,1.5]};
const wall={model:"screen_model",source:"model",box,sockets:{
  left:{offset:[0,-1,.75],yawDeg:180,profile:"wall"},
  right:{offset:[0,1,.75],yawDeg:0,profile:"wall"},
}};
return kit.plan({anchor:{pos:[0,0,1]},root:"a",assets:{wall},
  roles:{a:[{asset:"wall"}],b:[{asset:"wall"}]},links:[
    {ends:[["a","right"],["b","left"]],gapM:.04},
  ]});`;
export const api=[{
  name:'kit.plan',
  sig:'kit.plan({anchor,root,assets,roles,links,inventory={},keepOut={},clearanceM=0,toleranceM=0.02,toleranceDeg=2,profileTolM=0.015,maxChecks=512})',
  returns:'{state:"planned"|"partial"|"blocked"|"unresolved",selection?,spec?,joints?,search,rejections,executed:false,visualConfirmed:null}',
  required:['state','search','rejections','executed'],
  tags,example:ex,
  summary:'Offline. Derive a reusable scenery layout from authored upright sockets, rather than specifying every position. Pick part variants within stock, match profile and scaled size, independently close all non-tree links, and check actual supplied solids with setLayout.plan. Exact model pivots and scales feed a separate export. No physical fastening, live support, ownership, or spawn authorization. See docs/socket-kits.md.',
}];

const eps=1e-8, rad=Math.PI/180, originId='kit_origin';
const meta={source:'supplied-connectors',executed:false,visualConfirmed:null,worldClearance:null};
const limits='Authored upright socket/solid model only, not a physical attachment, a game model lookup, dynamic clearance, strength, or visible fit. Any later build needs separate authorization and evidence.';
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const n=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const i=(x,a,b)=>Number.isInteger(x)&&n(x,a,b);
const vec=(x,lim=100000)=>Array.isArray(x)&&x.length===3&&[...x].every(v=>n(v,-lim,lim));
const name=x=>typeof x==='string'&&/^[a-z][\w-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const add=(a,b)=>a.map((v,k)=>v+b[k]);
const diff=(a,b)=>a.map((v,k)=>v-b[k]);
const scale=(v,s)=>v.map(x=>s*x);
const norm=Math.hypot;
const yaw=t=>(t%360+540)%360-180;
const spin=([x,y,z],a)=>{const c=Math.cos(a*rad),s=Math.sin(a*rad);return [x*c-y*s,x*s+y*c,z];};
const rounded=n=>+n.toFixed(7);

export function install({globals,GtaError}) {
  const need=(ok,why)=>{if(!ok) throw new GtaError('kit: '+why);};
  const fields=(x,ks,label)=>need(obj(x)&&Object.keys(x).every(k=>ks.includes(k)),'unexpected '+label+' fields');
  function keys(x,min,max,where) {
    need(obj(x),where+' must be a named map');
    const names=Object.keys(x).sort();
    need(i(names.length,min,max)&&names.every(name)&&new Set(names.map(s=>s.toLowerCase())).size===names.length,
      where+' needs '+min+'..'+max+' distinct names');
    return names;
  }
  function plan(input) {
    fields(input,['anchor','root','assets','roles','links','inventory','keepOut','clearanceM','toleranceM','toleranceDeg','profileTolM','maxChecks'],'assembly');
    const {anchor,root,assets,roles,links,inventory={},keepOut={},clearanceM=0,
      toleranceM=.02,toleranceDeg=2,profileTolM=.015,maxChecks=512}=structuredClone(input);
    fields(anchor,['pos','yawDeg'],'anchor');
    need(vec(anchor.pos)&&n(anchor.yawDeg===undefined?0:anchor.yawDeg,-360,360),'anchor needs world XYZ and optional yaw in ±360°');
    const anchorHeading=anchor.yawDeg??0, anchorPos=anchor.pos;
    const assetIDs=keys(assets,1,12,'assets'), roleIDs=keys(roles,2,8,'roles');
    need(roleIDs.includes(root),'root must be a supplied role');
    need(n(clearanceM,0,10)&&n(toleranceM,.001,.25)&&n(toleranceDeg,.05,12)&&n(profileTolM,0,.1)&&i(maxChecks,1,2048),
      'invalid geometry tolerances or search budget');
    const invIds=keys(inventory,0,12,'inventory');
    need(invIds.every(id=>assetIDs.includes(id)&&i(inventory[id],0,8)),'inventory must count known assets from 0..8');
    need(typeof globals.setLayout?.plan==='function','setLayout geometry planner unavailable');

    const A=new Map();
    for(const id of assetIDs) {
      const a=assets[id];
      fields(a,['model','source','label','box','sockets'],id+' asset');
      const {sockets,...solid}=a;
      const ports=new Map(keys(sockets,1,6,id+' sockets').map(p=>{
        const q=sockets[p];
        fields(q,['offset','yawDeg','profile','sizeM'],id+' '+p+' socket');
        need(vec(q.offset,50)&&n(q.yawDeg,-360,360)&&name(q.profile),id+' '+p+' socket needs offset, yawDeg and profile');
        need(q.sizeM===undefined||Array.isArray(q.sizeM)&&q.sizeM.length===2&&[...q.sizeM].every(x=>n(x,.005,30)),
          id+' '+p+' socket sizeM must be bounded [width,height]');
        return [p,q];
      }));
      A.set(id,{solid,ports});
    }
    const choices=new Map(roleIDs.map(id=>{
      const c=roles[id];
      need(Array.isArray(c)&&i(c.length,1,6),id+' needs 1..6 alternative parts');
      const unique=new Set();
      const resolved=[...c].map((p,index)=>{
        fields(p,['asset','scale','cost'],id+' option');
        const {asset,scale=1,cost=0}=p;
        need(A.has(asset)&&n(scale,.01,1.99)&&i(cost,0,10000),id+' option needs known asset, scale 0.01..1.99 and integer cost');
        const stamp=asset+'@'+scale;
        need(!unique.has(stamp),id+' repeats an asset/scale option');
        unique.add(stamp);
        return {asset,scale,cost,index};
      });
      return [id,resolved.sort((a,b)=>a.cost-b.cost||a.index-b.index)];
    }));
    need(Array.isArray(links)&&i(links.length,roleIDs.length-1,12),'supply 1..12 links and enough to connect all roles');
    const neighbors=new Map(roleIDs.map(r=>[r,[]])), portsUsed=new Set();
    const joins=[...links].map((o,index)=>{
      fields(o,['ends','gapM'],'link');
      const {ends,gapM=0}=o;
      need(Array.isArray(ends)&&ends.length===2&&[...ends].every(edge=>Array.isArray(edge)&&edge.length===2&&
        choices.has(edge[0])&&name(edge[1]))&&ends[0][0]!==ends[1][0]&&n(gapM,0,10),
        'each link needs two distinct roles with socket names and optional positive separation');
      for(const [role,p] of ends) {
        const u=role+'/'+p;
        need(!portsUsed.has(u),'a role socket may be used only once: '+u);
        portsUsed.add(u);
        need(choices.get(role).some(x=>A.get(x.asset).ports.has(p)),role+' has no variant with socket '+p);
      }
      const e={ends,gapM,index};
      neighbors.get(ends[0][0]).push(e);neighbors.get(ends[1][0]).push(e);
      return e;
    });

    // Fix a deterministic construction tree. Extra links never change a
    // resolved wave of positions: they independently disprove closure.
    const tree=new Map([[root,null]]), order=[root];
    const end=(e,id)=>e.ends[e.ends[0][0]===id?0:1];
    const other=(e,id)=>e.ends[e.ends[0][0]===id?1:0];
    for(let k=0;k<order.length;k++) for(const e of neighbors.get(order[k])) {
      const t=other(e,order[k])[0];
      if(!tree.has(t)){tree.set(t,e);order.push(t);}
    }
    need(order.length===roleIDs.length,'every role needs a connected path to the root');
    const orderOf=new Map(order.map((r,j)=>[r,j]));
    const allAssets=Object.fromEntries(assetIDs.map(a=>[a,A.get(a).solid]));
    const shape=()=>({anchors:{[originId]:{pos:anchorPos,yawDeg:anchorHeading}},keepOut,clearanceM});

    // Validate all asset/keep-out schema independently of which variants win.
    // The sample pose here does not screen any candidate or contribute a vote.
    globals.setLayout.plan({...shape(),assets:allAssets,
      props:{[root]:{asset:choices.get(root)[0].asset,anchor:originId,offset:[0,0,0]}}});

    const used=new Map(),placed=new Map(),spare=Array(order.length+1).fill(0);
    for(let j=order.length-1;j>=0;j--) spare[j]=spare[j+1]+choices.get(order[j])[0].cost;
    const report={checks:0,geometryChecks:0,costPruned:0,exhaustive:true,limit:maxChecks};
    const rejections={stock:0,missingSocket:0,profile:0,closure:0,geometry:0};
    let best=null,first=null;
    const reject=(kind,detail)=>{rejections[kind]++; first??={kind,...detail};};
    function port(choice,socket) {
      return A.get(choice.asset).ports.get(socket);
    }
    function mate(a,A1,b,B1,e) {
      if(!A1||!B1) {reject('missingSocket',{link:e.index,ends:e.ends});return false;}
      const u=A1.sizeM,v=B1.sizeM;
      const gap=u&&v?Math.max(...u.map((x,k)=>Math.abs(x*a.scale-v[k]*b.scale))):null;
      if(A1.profile!==B1.profile||!!u!==!!v||gap!==null&&gap>profileTolM+eps) {
        reject('profile',{link:e.index,ends:e.ends,types:[A1.profile,B1.profile],scaledSizeErrorM:gap===null?null:rounded(gap)});
        return false;
      }
      return true;
    }
    const frame=(chosen,p)=>{
      return {at:add(chosen.at,spin(scale(p.offset,chosen.choice.scale),chosen.yaw)),yaw:yaw(chosen.yaw+p.yawDeg)};
    };
    const toward=(a,g)=>add(a.at,spin([0,g,0],a.yaw));
    function attach(id,part) {
      const via=tree.get(id);
      if(!via) return {at:[0,0,0],yaw:0,choice:part};
      const [,portB]=end(via,id), [parent,portA]=other(via,id), previous=placed.get(parent);
      const Ap=port(previous.choice,portA),Bp=port(part,portB);
      if(!mate(previous.choice,Ap,part,Bp,via)) return null;
      const A0=frame(previous,Ap), heading=yaw(A0.yaw+180-Bp.yawDeg);
      return {at:diff(toward(A0,via.gapM),spin(scale(Bp.offset,part.scale),heading)),yaw:heading,choice:part};
    }
    function measure(e) {
      const [[ra,pa],[rb,pb]]=e.ends, a=placed.get(ra),b=placed.get(rb);
      const as=port(a.choice,pa),bs=port(b.choice,pb);
      if(!mate(a.choice,as,b.choice,bs,e)) return null;
      const u=frame(a,as),v=frame(b,bs);
      const length=Math.max(norm(...diff(v.at,toward(u,e.gapM))),norm(...diff(u.at,toward(v,e.gapM))));
      const turn=Math.abs(yaw(v.yaw-u.yaw-180));
      if(length>toleranceM+eps||turn>toleranceDeg+eps) {
        reject('closure',{link:e.index,ends:e.ends,errorM:rounded(length),errorDeg:rounded(turn)});
        return null;
      }
      const world=p=>add(anchorPos,spin(p,anchorHeading)).map(rounded);
      return {link:e.index,ends:e.ends,gapM:e.gapM,positionErrorM:rounded(length),angleErrorDeg:rounded(turn),
        check:tree.get(ra)===e||tree.get(rb)===e?'tree':'loop',profile:as.profile,
        scaledSizeErrorM:as.sizeM?rounded(Math.max(...as.sizeM.map((x,k)=>Math.abs(x*a.choice.scale-bs.sizeM[k]*b.choice.scale)))):null,
        from:world(u.at),to:world(v.at)};
    }
    const closed=[];
    function build() {
      const unique=[...new Set([...placed.values()].map(q=>q.choice.asset))].sort();
      return {...shape(),assets:Object.fromEntries(unique.map(a=>[a,A.get(a).solid])),
        props:Object.fromEntries([...placed].map(([r,q])=>[r,{asset:q.choice.asset,anchor:originId,offset:q.at,
          yawDeg:q.yaw,scale:q.choice.scale}]))};
    }
    function run(j,cost) {
      if(j===order.length) {
        best={selection:Object.fromEntries([...placed].map(([r,q])=>[r,{...q.choice}])),cost,spec:build(),
          joints:[...closed].sort((a,b)=>a.link-b.link)};
        return;
      }
      const id=order[j];
      for(const option of choices.get(id)) {
        const worth=cost+option.cost;
        if(best&&worth+spare[j+1]>=best.cost) {report.costPruned++;continue;}
        const count=used.get(option.asset)??0;
        if(Object.hasOwn(inventory,option.asset)&&count>=inventory[option.asset]) {
          reject('stock',{role:id,asset:option.asset,limit:inventory[option.asset]});continue;
        }
        if(report.checks>=maxChecks) {report.exhaustive=false;return;}
        report.checks++;
        const pose=attach(id,option);
        if(!pose) continue;
        placed.set(id,pose);
        const before=closed.length;
        let loops=true;
        for(const e of neighbors.get(id)) if(orderOf.get(other(e,id)[0])<j) {
          const m=measure(e);
          if(!m){loops=false;break;}
          closed.push(m);
        }
        if(loops) {
          report.geometryChecks++;
          const g=globals.setLayout.plan(build());
          if(g.ok) {
            used.set(option.asset,count+1);
            run(j+1,worth);
            used.set(option.asset,count);
          } else reject('geometry',{role:id,asset:option.asset,conflict:g.conflicts[0]});
        }
        closed.length=before;
        placed.delete(id);
        if(!report.exhaustive) return;
      }
    }
    run(0,0);
    need(!best||best.joints.length===joins.length,'internal link closure count mismatch');
    return {...meta,state:best?(report.exhaustive?'planned':'partial'):(report.exhaustive?'blocked':'unresolved'),
      search:report,rejections,firstRejection:first,...(best??{}),limits};
  }
  return {globals:{kit:{plan}}};
}
