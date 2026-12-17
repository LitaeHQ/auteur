// An exact spatial partition for editable fictional scenic pieces, not physical fabrication.
import {createHash} from 'node:crypto';
import {isProxy} from 'node:util/types';

const tags=['virtual scenic mosaic','convex spatial partition','weighted power cells','matched seams','sculptural panels','art reveal','editable OBJ','offline'];
const sample='const s={name:"gem",stock:{minMm:[-1000,-1000,-1000],maxMm:[1000,1000,1000]},gapPpm:100000,sites:[{id:"left",atMm:[-500,-500,-500]},{id:"right",atMm:[500,500,500]}]};const w=[{a:"left",b:"right",expect:"shared_face",minAreaMm2:1000}];';
export const api=[
  {name:'mosaicCast.plan',sig:'mosaicCast.plan(spec,{witnesses?}?)',tags,
    returns:'{state,reason?,pieces?,seams?,volumes?,manifest?,executed:false,visualConfirmed:null}',
    summary:'Offline: split an authored beveled 3D block into exact weighted convex parts with matched positive-area seams. Export an editable dry-fitted OBJ and an optional separated visual reveal variant. No real fabrication or game. See docs/mosaic-cast.md.',
    example:sample+'const p=mosaicCast.plan(s,{witnesses:w});return {state:p.state,volumes:p.volumes,seams:p.seams,manifest:p.manifest};'},
  {name:'mosaicCast.seam',sig:'mosaicCast.seam(original,[a,b])',tags,
    returns:'{state,between,areaSquaredMm4?,polygonMm?,gapSquaredMm2?,executed:false,visualConfirmed:null}',
    summary:'Read an exact shared polygon between named dry assembly pieces, and the separated native OBJ clearance if available. Edge/point contact alone is not a seam.',
    example:sample+'return mosaicCast.seam(mosaicCast.plan(s),["left","right"]);'},
  {name:'mosaicCast.page',sig:'mosaicCast.page(original,{asset="fit",offset=0,length=4608}?)',tags,
    returns:'{state,asset,offset,next,total,sha256,base64,executed:false,visualConfirmed:null}',
    summary:'Page exact editable multi-object OBJ bytes for fit or reveal. Each part is a separate closed object, not game geometry.',
    example:sample+'return mosaicCast.page(mosaicCast.plan(s),{asset:"reveal",length:128});'},
  {name:'mosaicCast.check',sig:'mosaicCast.check(spec,manifest,{witnesses?}?)',tags,
    returns:'{state,reason?,pieces?,seams?,manifest?,executed:false,visualConfirmed:null}',
    summary:'Rebuild exact assembly and compare independently provided source and OBJ pins, optionally requiring new seam witnesses. No appearance or physical-interface claim.',
    example:sample+'const p=mosaicCast.plan(s);const ok=mosaicCast.check(s,p.manifest,{witnesses:w});return {state:ok.state,witnesses:ok.witnesses};'},
];
const E={source:'authored_weighted_convex_partition',executed:false,visualConfirmed:null,worldClearance:null};
const M=100_000, ppm=1_000_000n, wire=1_000_000_000n, metreWire=1_000_000_000_000n;
const B=BigInt,abs=a=>a<0n?-a:a;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const lint=(x,lo,hi)=>Number.isInteger(x)&&x>=lo&&x<=hi;
const clean=x=>x===0?0:x;
const sha=b=>createHash('sha256').update(b).digest('hex');
const canon=x=>Array.isArray(x)?'['+x.map(canon).join(',')+']':x!==null&&typeof x==='object'?'{' + Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}':JSON.stringify(x);
function gcd(a,b){a=abs(a);b=abs(b);while(b)[a,b]=[b,a%b];return a;}
function fraction(n,d=1n){const k=gcd(n,d);return {n:n/k,d:d/k};}
const q0=fraction(0n);
const add=(a,b)=>{if(!a.n)return b;if(!b.n)return a;const g=gcd(a.d,b.d);return fraction(a.n*(b.d/g)+b.n*(a.d/g),a.d*(b.d/g));};
const diff=(a,b)=>add(a,{n:-b.n,d:b.d});
const equal=(a,b)=>a.n===b.n&&a.d===b.d;
const serial=a=>({num:a.n.toString(),den:a.d.toString()});
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0n);
const minus=(a,b)=>a.map((v,i)=>v-b[i]);
const cross=(a,b)=>a.map((_,k)=>a[(k+1)%3]*b[(k+2)%3]-a[(k+2)%3]*b[(k+1)%3]);
const det=(a,b,c)=>dot(a,cross(b,c));
const order=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
const sign=x=>x<0n?-1:x>0n?1:0;
function point(n,d=1n) {
  if(d<0n){n=n.map(a=>-a);d=-d;}
  const k=n.reduce((g,a)=>gcd(g,a),d);
  const a=n.map(x=>x/k),w=d/k;
  return {n:a,w,key:a.concat(w).join('/')};
}
const coordinate=(a,b)=>minus(a.n.map(x=>x*b.w),b.n.map(x=>x*a.w));
const val=(p,h)=>dot(p.n,h.n)-p.w*h.d;
const volume=f=>f.reduce((r,g)=>{
  const a=g.ring[0];
  return g.ring.slice(1,-1).reduce((s,b,i)=>{
    const c=g.ring[i+2];
    return add(s,fraction(det(a.n,b.n,c.n),6n*a.w*b.w*c.w));
  },r);
},q0);

export function install({GtaError}){
  const keep=new WeakMap();
  const must=(v,s)=>{if(!v)throw new GtaError('mosaicCast: '+s);};
  const no=(reason,rest={})=>({...E,state:'blocked',reason,...rest});
  function record(v,allowed,kind){
    must(v!==null&&typeof v==='object'&&!isProxy(v)&&!Array.isArray(v),kind+' must be a plain record');
    for(const k of Object.keys(v))must(allowed.includes(k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(v,k),'value'),kind+' has unsupported or computed field '+k);
  }
  function list(v,lo,hi,kind){
    must(Array.isArray(v)&&!isProxy(v)&&v.length>=lo&&v.length<=hi,kind+' requires '+lo+'..'+hi+' rows');
    return Array.from({length:v.length},(_,i)=>{const a=Object.getOwnPropertyDescriptor(v,String(i));must(a&&Object.hasOwn(a,'value'),kind+' must be dense');return a.value;});
  }
  function vector(v,lo,hi,kind){const a=list(v,3,3,kind);must(a.every(x=>lint(x,lo,hi)),kind+' needs bounded integer values');return a.map(clean);}
  function read(spec,opts){
    record(spec,['name','stock','sites','gapPpm','minPieceMl'],'spec');
    record(opts,['witnesses'],'options');
    const stock=spec.stock;record(stock,['minMm','maxMm','bevels'],'stock');
    const gapPpm=spec.gapPpm??0, minPieceMl=spec.minPieceMl??1;
    must(id(spec.name)&&lint(gapPpm,0,250000)&&lint(minPieceMl,0,1e12),'name, bounded gapPpm and minPieceMl required');
    const minMm=vector(stock.minMm,-M,M,'stock minMm'),maxMm=vector(stock.maxMm,-M,M,'stock maxMm');
    must(minMm.every((m,i)=>m<maxMm[i]),'stock must have positive extents');
    const bevels=list(stock.bevels??[],0,8,'stock bevels').map(v=>{
      record(v,['id','normal','limitMm'],'bevel');
      const n=vector(v.normal,-1000,1000,'bevel normal');
      must(id(v.id)&&n.some(Boolean)&&lint(v.limitMm,-1e9,1e9),'bevel needs nonzero normal and authored dot limit');
      const r=n.reduce((a,x)=>gcd(a,B(x)),B(v.limitMm)),k=Number(r);
      return {id:v.id,normal:n.map(x=>x/k),limitMm:clean(v.limitMm/k)};
    }).sort(order);
    must(new Set(bevels.map(v=>v.id)).size===bevels.length,'bevel ids must be unique');
    const sites=list(spec.sites,2,12,'sites').map(s=>{
      record(s,['id','atMm','weightMm2'],'site');const p=vector(s.atMm,-M,M,'site atMm'),weightMm2=s.weightMm2??0;
      must(id(s.id)&&lint(weightMm2,-3e10,3e10),'site needs an id and bounded signed weight');
      must(p.every((x,k)=>x>minMm[k]&&x<maxMm[k])&&bevels.every(v=>dot(v.normal.map(B),p.map(B))<B(v.limitMm)),'site must be strictly inside authored stock');
      return {id:s.id,atMm:p,weightMm2:clean(weightMm2)};
    }).sort(order);
    const ids=new Set(sites.map(s=>s.id));
    must(ids.size===sites.length&&new Set(sites.map(v=>v.atMm.join('/'))).size===sites.length,'site ids and coordinates must be unique');
    const witnesses=list(opts.witnesses??[],0,24,'witnesses').map(w=>{
      record(w,['a','b','expect','minAreaMm2'],'witness');
      const minAreaMm2=w.minAreaMm2??0;
      must(ids.has(w.a)&&ids.has(w.b)&&w.a!==w.b&&['shared_face','not_neighbors'].includes(w.expect),'witness must name two different pieces and expected interface');
      must(lint(minAreaMm2,0,1e12)&&(w.expect==='shared_face'||minAreaMm2===0),'area threshold only applies to a shared face');
      const [a,b]=[w.a,w.b].sort();
      return {a,b,expect:w.expect,minAreaMm2:clean(minAreaMm2)};
    }).sort((a,b)=>order({id:a.a+'/'+a.b},{id:b.a+'/'+b.b}));
    must(new Set(witnesses.map(w=>w.a+'/'+w.b)).size===witnesses.length,'only one seam witness per pair');
    return {shape:{name:spec.name,stock:{minMm,maxMm,bevels},sites,gapPpm:clean(gapPpm),minPieceMl:clean(minPieceMl)},witnesses};
  }
  function normal(n,d,tag,kind){
    const k=n.reduce((g,a)=>gcd(g,a),d);
    return {n:n.map(a=>a/k),d:d/k,tag,kind};
  }
  function initial(shape) {
    const {minMm,maxMm,bevels}=shape.stock,faces=[];
    for(let k=0;k<3;k++)for(const d of [-1,1]){
      const u=(k+1)%3,v=(k+2)%3,n=[0n,0n,0n];n[k]=B(d);
      const at=d<0?minMm[k]:maxMm[k];
      const cc=[[0,0],[1,0],[1,1],[0,1]].map(([i,j])=>{
        const p=[0,0,0];p[k]=at;p[u]=(i?maxMm:minMm)[u];p[v]=(j?maxMm:minMm)[v];return point(p.map(B));
      });
      faces.push({...normal(n,B(at*d),'box-'+'xyz'[k]+(d<0?'-low':'-high'),'outer'),ring:d<0?cc.reverse():cc});
    }
    let r=faces;
    for(const b of bevels)r=clip(r,normal(b.normal.map(B),B(b.limitMm),b.id,'bevel'));
    return r;
  }
  function hull(v,h){
    const k=h.n.reduce((r,x,i)=>abs(x)>abs(h.n[r])?i:r,0),u=(k+1)%3,w=(k+2)%3;
    const cmp=(a,b,l)=>sign(a.n[l]*b.w-b.n[l]*a.w);
    const a=[...new Map(v.map(p=>[p.key,p])).values()].sort((a,b)=>cmp(a,b,u)||cmp(a,b,w));
    if(a.length<3)return [];
    const chain=seq=>{const out=[];for(const p of seq){
      while(out.length>=2&&cross(coordinate(out.at(-1),out.at(-2)),coordinate(p,out.at(-2)))[k]<=0n)out.pop();
      out.push(p);
    }return out.slice(0,-1);};
    const ans=[...chain(a),...chain([...a].reverse())];
    return h.n[k]<0n?ans.reverse():ans;
  }
  function simple(r){
    const a=r.filter((p,i)=>p.key!==r[(i+r.length-1)%r.length].key);
    return a.filter((p,i)=>cross(coordinate(p,a[(i+a.length-1)%a.length]),coordinate(a[(i+1)%a.length],p)).some(x=>x!==0n));
  }
  function clip(faces,h){
    const verts=[...new Map(faces.flatMap(f=>f.ring.map(p=>[p.key,p]))).values()];
    if(!verts.some(p=>val(p,h)>0n))return faces;
    if(!verts.some(p=>val(p,h)<0n))return [];
    const result=[];
    for(const f of faces){
      const ps=[];
      for(let i=0;i<f.ring.length;i++){
        const a=f.ring[i],b=f.ring[(i+1)%f.ring.length],x=val(a,h),y=val(b,h);
        if(x<=0n)ps.push(a);
        if(x*y<0n)ps.push(point(b.n.map((n,k)=>x*n-y*a.n[k]),x*b.w-y*a.w));
      }
      const ring=simple(ps);if(ring.length>=3)result.push({...f,ring});
    }
    const cap=hull(result.flatMap(f=>f.ring.filter(p=>val(p,h)===0n)),h);
    if(cap.length>=3)result.push({...h,ring:cap});
    return result;
  }

  function plane(a,b,gapPpm){
    const p=a.atMm.map(B),r=b.atMm.map(B),delta=minus(r,p);
    const n=delta.map(x=>2n*x);
    const d=dot(r,r)-dot(p,p)+B(a.weightMm2)-B(b.weightMm2);
    return gapPpm?normal(n.map(x=>x*ppm),d*ppm-B(gapPpm)*dot(delta,delta),b.id,'seam'):normal(n,d,b.id,'seam');
  }
  function cell(stock,site,sites,gapPpm){
    let f=stock;
    for(const s of sites)if(s.id!==site.id){
      f=clip(f,plane(site,s,gapPpm));if(!f.length)break;
    }
    return f;
  }
  function rounded(p){
    return p.n.map(a=>{const k=(2n*abs(a)*wire+p.w)/(2n*p.w);return a<0n?-k:k;});
  }
  function rendered(k){
    const absK=abs(k),lead=absK/metreWire,tail=(absK%metreWire).toString().padStart(12,'0').replace(/0+$/,'');
    return (k<0n?'-':'')+lead.toString()+(tail?'.'+tail:'');
  }
  function piece(id,faces){
    const ix=new Map(),vertices=[],wireVerts=[],polys=[],edges=new Map();
    const seen=new Set(),fans=[];
    const vertex=p=>{
      if(!ix.has(p.key)){
        ix.set(p.key,vertices.length);vertices.push(p);wireVerts.push(rounded(p));fans.push(new Map());
      }
      return ix.get(p.key);
    };
    for(const f of faces){
      const p=f.ring.map(vertex);
      if(new Set(p).size!==p.length)return {reason:'unclosed_mesh'};
      polys.push(p);
      for(let i=0;i<p.length;i++){
        const a=p[i],b=p[(i+1)%p.length],pr=p[(i+p.length-1)%p.length],k=Math.min(a,b)+','+Math.max(a,b);
        const e=edges.get(k)??{n:0,s:0};e.n++;e.s+=a<b?1:-1;edges.set(k,e);fans[a].set(pr,b);
      }
    }
    for(const e of edges.values())if(e.n!==2||e.s!==0)return {reason:'unclosed_mesh'};
    for(const fan of fans){
      const x=fan.keys().next().value;let n=x,i=0;
      do{n=fan.get(n);i++;}while(n!==undefined&&n!==x&&i<=fan.size);
      if(n!==x||i!==fan.size)return {reason:'unclosed_mesh'};
    }
    for(const p of wireVerts){const k=p.join('/');if(seen.has(k))return {reason:'obj_precision_collapse'};seen.add(k);}
    let wireVolume6=0n;
    for(const [j,p] of polys.entries())for(let i=1;i<p.length-1;i++){
      const a=wireVerts[p[0]],b=wireVerts[p[i]],c=wireVerts[p[i+1]];
      if(dot(cross(minus(b,a),minus(c,a)),faces[j].n)<=0n)return {reason:'obj_precision_collapse'};
      wireVolume6+=det(a,b,c);
    }
    const vol=volume(faces);
    if(vol.n<=0n||wireVolume6<=0n)return {reason:'empty_piece'};
    return {id,faces,vertices,wireVerts,polys,vol,stats:{vertices:vertices.length,faces:faces.length,edges:edges.size}};
  }
  function mesh(pieces){
    const lines=['# Auteur authored fitted mosaic; metres; +Z up','s off'];let offset=1;
    for(const m of pieces){
      lines.push('o '+m.id);
      for(const v of m.wireVerts)lines.push('v '+v.map(rendered).join(' '));
      for(const f of m.polys)lines.push('f '+f.map(x=>x+offset).join(' '));
      offset+=m.wireVerts.length;
    }
    return Buffer.from(lines.join('\n')+'\n','utf8');
  }
  function surfaceAreaSquared(f){
    const k=f.n.reduce((r,x,i)=>abs(x)>abs(f.n[r])?i:r,0),u=(k+1)%3,w=(k+2)%3;
    const a=f.ring.reduce((r,p,i)=>{
      const q=f.ring[(i+1)%f.ring.length];
      return add(r,fraction(p.n[u]*q.n[w]-p.n[w]*q.n[u],p.w*q.w));
    },q0);
    return fraction(a.n**2n*dot(f.n,f.n),4n*a.d**2n*f.n[k]**2n);
  }
  const seamFace=(a,b)=>a.faces.find(f=>f.kind==='seam'&&f.tag===b.id);
  function opposed(a,b){
    if(a.ring.length!==b.ring.length)return false;
    const i=b.ring.findIndex(v=>v.key===a.ring[0].key),n=b.ring.length;
    return i>=0&&a.ring.every((p,j)=>p.key===b.ring[(i+n-j)%n].key);
  }
  function gapWire(a,b,n){
    const hi=a.wireVerts.reduce((r,p)=>{const k=dot(p,n);return r===null||k>r?k:r;},null);
    const lo=b.wireVerts.reduce((r,p)=>{const k=dot(p,n);return r===null||k<r?k:r;},null);
    return lo-hi;
  }
  function publicSeam(s,polygon=false){
    return {between:s.between,areaSquaredMm4:serial(s.area),...(s.gap?{gapSquaredMm2:serial(s.gap),objGapSquaredMm2:serial(s.objGap)}:{}),
      ...(polygon?{polygonMm:s.face.ring.map(p=>({den:p.w.toString(),xyzNumerators:p.n.map(String)}))}:{})};
  }

  function plan(spec,opts={}){
    const {shape,witnesses}=read(spec,opts),stock=initial(shape);
    if(!stock.length)return no('empty_stock');
    const gross=volume(stock);
    if(gross.n<=0n)return no('empty_stock');
    const baseline=[],reveal=[];
    for(const site of shape.sites){
      for(const [gap,dest,stage] of [[0,baseline,'fit'],...(shape.gapPpm?[[shape.gapPpm,reveal,'reveal']]:[])]){
        const faces=cell(stock,site,shape.sites,gap);
        if(!faces.length)return no('empty_piece',{piece:site.id,stage});
        const p=piece(site.id,faces);
        if(p.reason)return no(p.reason,{piece:site.id,stage});
        if(p.vol.n<B(shape.minPieceMl)*1000n*p.vol.d)return no('minimum_piece_volume',{piece:site.id,stage,volumeMm3:serial(p.vol)});
        dest.push(p);
      }
    }
    const amassed=baseline.reduce((r,v)=>add(r,v.vol),q0);
    if(!equal(amassed,gross))return no('material_volume_mismatch');
    const seams=[];
    for(let i=0;i<baseline.length;i++)for(let j=i+1;j<baseline.length;j++){
      const a=baseline[i],b=baseline[j],l=seamFace(a,b),r=seamFace(b,a);
      if(Boolean(l)!==Boolean(r)||l&&!opposed(l,r))return no('unpaired_shared_face',{between:[a.id,b.id]});
      let g=null,objGap=null;
      if(reveal.length){
        const aa=reveal[i],bb=reveal[j],n=minus(shape.sites[j].atMm.map(B),shape.sites[i].atMm.map(B)),d2=dot(n,n);
        const v=gapWire(aa,bb,n);
        if(v<=0n)return no('obj_clearance_lost',{between:[a.id,b.id]});
        if(l&&(!seamFace(aa,bb)||!seamFace(bb,aa)))return no('reveal_erases_shared_face',{between:[a.id,b.id]});
        g=fraction(B(shape.gapPpm)**2n*d2,ppm**2n);objGap=fraction(v**2n,wire**2n*d2);
      }
      if(l)seams.push({between:[a.id,b.id],area:surfaceAreaSquared(l),face:l,gap:g,objGap});
    }
    const checked=witnesses.map(w=>{
      const s=seams.find(x=>x.between[0]===w.a&&x.between[1]===w.b);
      const measured=s?'shared_face':'not_neighbors';
      return {...w,measured,agrees:w.expect===measured&&(!s||s.area.n>=B(w.minAreaMm2)**2n*s.area.d),...(s?{areaSquaredMm4:serial(s.area)}:{})};
    });
    if(checked.some(w=>!w.agrees))return no('witness_disagrees',{witnesses:checked});
    const vReveal=reveal.length?reveal.reduce((r,v)=>add(r,v.vol),q0):null;
    const removed=vReveal?diff(gross,vReveal):null;
    if(removed&&removed.n<=0n)return no('nonpositive_reveal_material_loss');
    const assets=new Map([['fit',mesh(baseline)],...(reveal.length?[['reveal',mesh(reveal)]]:[])]);
    const manifest={format:'auteur.mosaic-cast/1',sourceSha256:sha(canon(shape)),assets:[...assets.entries()].map(([id,b])=>({id,sha256:sha(b),bytes:b.length}))};
    const p={...E,state:'authored',witnessVerdict:checked.length?'agrees':'not_supplied',
      volumes:{stockMm3:serial(gross),fitMm3:serial(amassed),revealMm3:vReveal?serial(vReveal):null,removedMm3:removed?serial(removed):null},
      pieces:baseline.map((a,i)=>({id:a.id,fit:{...a.stats,volumeMm3:serial(a.vol)},reveal:reveal.length?{...reveal[i].stats,volumeMm3:serial(reveal[i].vol)}:null})),
      seams:seams.map(s=>publicSeam(s)),witnesses:checked,manifest};
    keep.set(p,{assets,seams,ids:new Set(shape.sites.map(s=>s.id))});
    return p;
  }
  function seam(p,pair){
    const a=keep.get(p),rr=list(pair,2,2,'piece pair').sort();
    must(a&&a.ids.has(rr[0])&&a.ids.has(rr[1])&&rr[0]!==rr[1],'expected accepted original and two named pieces');
    const r=a.seams.find(v=>v.between[0]===rr[0]&&v.between[1]===rr[1]);
    return r?{...E,state:'shared_face',...publicSeam(r,true)}:{...E,state:'not_neighbors',between:rr};
  }
  function page(p,opts={}){
    record(opts,['asset','offset','length'],'byte options');
    const {asset='fit',offset=0,length=4608}=opts,a=keep.get(p)?.assets.get(asset);
    must(a&&lint(offset,0,a.length)&&lint(length,1,4608),'expected accepted original, available asset and valid byte window');
    const b=a.subarray(offset,offset+length);
    return {...E,state:'page',asset,offset,next:offset+b.length<a.length?offset+b.length:null,total:a.length,sha256:sha(a),base64:b.toString('base64')};
  }
  function check(spec,m,opts={}){
    record(m,['format','sourceSha256','assets'],'manifest');
    const valid=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
    must(m.format==='auteur.mosaic-cast/1'&&valid(m.sourceSha256),'invalid manifest source pin');
    const assets=list(m.assets,1,2,'manifest assets').map(a=>{
      record(a,['id','sha256','bytes'],'manifest asset');
      must(['fit','reveal'].includes(a.id)&&valid(a.sha256)&&lint(a.bytes,1,4_000_000),'invalid manifest asset');
      return {id:a.id,sha256:a.sha256,bytes:a.bytes};
    });
    const checkPins={format:m.format,sourceSha256:m.sourceSha256,assets};
    const r=plan(spec,opts);
    if(r.state!=='authored')return r;
    if(canon(r.manifest)!==canon(checkPins))return no('manifest_mismatch',{sourceMatches:r.manifest.sourceSha256===m.sourceSha256});
    return {...r,state:'reproduced'};
  }
  return {globals:{mosaicCast:{plan,seam,page,check}},mosaicCastObj:(p,id)=>{
    const v=keep.get(p)?.assets.get(id);return v?Buffer.from(v):null;
  }};
}
