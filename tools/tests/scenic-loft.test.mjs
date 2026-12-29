import assert from 'node:assert/strict';
import test from 'node:test';
import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {api,install} from '../../mcp/lang/modules/scenic_loft.mjs';

const I=install({GtaError:Error}), U=I.globals.scenicLoft;
const exec=promisify(execFile), sha=b=>createHash('sha256').update(b).digest('hex');
const cli=fileURLToPath(new URL('../export/export-scenic-loft.mjs',import.meta.url));
const rect=(x,y)=>[[-x,-y],[x,-y],[x,y],[-x,y]];
const g=(id,fromMm,toMm,minUvMm,maxUvMm,expect)=>({id,fromMm,toMm,minUvMm,maxUvMm,expect});
function brief(){
  const spec={name:'ChicaneGallery',axis:'y',minSkinMm:200,stations:[
    {atMm:-1200,outerMm:[[-1050,-750],[800,-750],[1250,-180],[1100,650],[-700,850],[-1100,350]],coreMm:rect(640,480)},
    {atMm:0,outerMm:rect(1100,950),coreMm:[[0,-460],[560,0],[0,460],[-560,0]]},
    {atMm:1800,outerMm:[[-1000,-450],[-400,-900],[750,-820],[1120,300],[560,900],[-950,800]],coreMm:[[-610,-240],[-300,-530],[520,-420],[610,390],[-440,480]]},
    {atMm:2601,outerMm:rect(1150,900),coreMm:rect(640,480)},
  ]};
  const witnesses=[g('small',-1200,2601,[-150,-150],[150,150],'clear'),
    g('wide_whole',-1200,2601,[-340,-290],[340,290],'blocked'),
    g('wide_entry',-1200,-1130,[-340,-290],[340,290],'clear'),
    g('wide_exit',2531,2601,[-340,-290],[340,290],'clear'),
    g('grazing',-1,1,[0,0],[280,230],'blocked'),
  ];
  return {spec,witnesses};
}
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const area2=p=>p.reduce((r,[x,y],i)=>{const [u,v]=p[(i+1)%p.length];return r+x*v-y*u;},0n);
function independentHull(points){
  // Independent gift wrapping finds extreme vertices of the full N×M
  // weighted profile sums, never using the mesh's angular-merge algorithm.
  const uniq=[...new Map(points.map(v=>[v.join('/'),v])).values()];
  const first=uniq.reduce((p,q)=>p[0]<q[0]||p[0]===q[0]&&p[1]<q[1]?p:q);
  const d2=(a,b)=>(a[0]-b[0])**2n+(a[1]-b[1])**2n;
  const out=[];let current=first;
  do{
    out.push(current);let next=uniq.find(p=>p!==current);
    for(const p of uniq){
      const o=cross(current,next,p);
      if(o<0n||o===0n&&d2(current,p)>d2(current,next))next=p;
    }
    current=next;
    assert.ok(out.length<=uniq.length);
  }while(current!==first);
  return out;
}
const mixed=(a,b,p,q)=>independentHull(a.flatMap(x=>b.map(y=>[BigInt(x[0])*p+BigInt(y[0])*q,BigInt(x[1])*p+BigInt(y[1])*q])));
function material12(spec){
  let ans=0n;
  const full=(a)=>area2(a.outerMm.map(r=>r.map(BigInt)))-(a.coreMm?area2(a.coreMm.map(r=>r.map(BigInt))):0n);
  for(let i=1;i<spec.stations.length;i++){
    const a=spec.stations[i-1],b=spec.stations[i];
    const mid=area2(mixed(a.outerMm,b.outerMm,1n,1n))-(a.coreMm?area2(mixed(a.coreMm,b.coreMm,1n,1n)):0n);
    ans+=BigInt(b.atMm-a.atMm)*(full(a)+mid+full(b));
  }
  return ans;
}
function objView(bytes){
  const vertices=[],faces=[];
  for(const row of bytes.toString().trim().split('\n')){
    if(row.startsWith('v '))vertices.push(row.slice(2).split(' ').map(m=>BigInt(Math.round(Number(m)*1000))));
    if(row.startsWith('f '))faces.push(row.slice(2).split(' ').map(m=>Number(m)-1));
  }
  const lines=new Map();let total=0n;
  for(const f of faces){
    for(let i=1;i<f.length-1;i++){
      const a=vertices[f[0]],b=vertices[f[i]],c=vertices[f[i+1]];
      total+=a.reduce((r,x,k)=>r+x*(b[(k+1)%3]*c[(k+2)%3]-b[(k+2)%3]*c[(k+1)%3]),0n);
    }
    for(let i=0;i<f.length;i++){
      const [a,b]=[f[i],f[(i+1)%f.length]],k=Math.min(a,b)+':'+Math.max(a,b);
      const uses=lines.get(k)??[];uses.push(a<b?1:-1);lines.set(k,uses);
    }
  }
  for(const e of lines.values())assert.deepEqual(e.sort(),[-1,1]);
  return {total,vertices:vertices.length,faces:faces.length,edges:lines.size};
}

test('variable native profile counts loft into a single through-core while exact end gauges do not certify its interior',()=>{
  const {spec,witnesses}=brief(),p=U.plan(spec,{witnesses});
  assert.equal(p.state,'authored',JSON.stringify(p));
  assert.equal(p.witnessVerdict,'agrees');assert.equal(p.witnesses.length,5);
  assert.deepEqual(p.axes,{u:'z',v:'x',depth:'y'});
  assert.equal(p.witnesses.find(w=>w.id==='grazing').witness.relation,'touch');
  assert.equal(p.witnesses.find(w=>w.id==='wide_whole').witness.relation,'outside');
  assert.equal(p.witnesses.find(w=>w.id==='wide_whole').witness.atMm,0);
  assert.equal(p.witnesses.find(w=>w.id==='wide_entry').measured,'clear');
  assert.equal(p.witnesses.find(w=>w.id==='wide_exit').measured,'clear');
  assert.equal(p.executed,false);assert.equal(p.visualConfirmed,null);assert.equal(p.worldClearance,null);
  assert.deepEqual(p.mesh.vertices,37);
  const normalized=structuredClone(spec);
  for(const s of normalized.stations){
    s.outerMm.push(s.outerMm.shift());s.outerMm.reverse();s.coreMm.reverse();
  }
  assert.deepEqual(U.plan(normalized).manifest,p.manifest);
});

test('native OBJ mass agrees with an independent all-pairs convex hull prismatoid integral and exact cross-plane sections',()=>{
  const {spec,witnesses}=brief(),p=U.plan(spec,{witnesses}),o=objView(I.scenicLoftObj(p));
  const total12=material12(spec);
  assert.equal(o.total*2n,total12);
  assert.equal(BigInt(p.volumeMm3.num)*12n,total12*BigInt(p.volumeMm3.den));
  assert.deepEqual([o.vertices,o.faces,o.edges],[p.mesh.vertices,p.mesh.faces,p.mesh.edges]);
  let slices=0;
  for(let i=1;i<spec.stations.length;i++){
    const l=spec.stations[i-1],r=spec.stations[i],len=BigInt(r.atMm-l.atMm);
    for(const f of [.07,.19,.31,.51,.73,.96]){
      const z=l.atMm+Math.floor(Number(len)*f), n=BigInt(z-l.atMm);
      const actual=U.slice(p,z),outer=mixed(l.outerMm,r.outerMm,len-n,n),core=mixed(l.coreMm,r.coreMm,len-n,n);
      for(const [a,expected] of [[actual.outer,outer],[actual.core,core]]){
        const d=BigInt(a.den);
        assert.deepEqual(a.uvNumerators.map(pt=>pt.map(x=>(BigInt(x)*len).toString()).join('/')).sort(),
          expected.map(pt=>pt.map(x=>(x*d).toString()).join('/')).sort());
      }
      const m=actual.materialAreaMm2;
      assert.equal(BigInt(m.num)*2n*len*len,(area2(outer)-area2(core))*BigInt(m.den));
      slices++;
    }
  }
  assert.equal(slices,18);assert.ok(U.slice(p,2137).core.den!=='1');
});

test('36 shifted, rotated and differently sampled profile pairs independently conserve exact watertight mass',()=>{
  const ring=(n,r,rot,x,y)=>Array.from({length:n},(_,i)=>{
    const a=rot+i*2*Math.PI/n;
    return [Math.round(x+r*Math.cos(a)),Math.round(y+r*.87*Math.sin(a))];
  });
  for(let i=0;i<36;i++){
    const spec={name:'case'+i,axis:'xyz'[i%3],minSkinMm:70,stations:[
      {atMm:-800,outerMm:ring(3+i%8,650+(i*3%90),i*.111,31,-43),coreMm:ring(3+i%6,168,i*.157,-16,3)},
      {atMm:1101+i,outerMm:ring(4+(i*5%7),765,i*.173,-43,12),coreMm:ring(3+i%5,205,i*.171,28,30)},
    ]};
    const p=U.plan(spec);
    assert.equal(p.state,'authored',JSON.stringify({i,p}));
    assert.equal(objView(I.scenicLoftObj(p)).total*2n,material12(spec),String(i));
  }
});

test('false through designation, thin diagonal skin, damaged exact receipt and non-convex profile all refuse',()=>{
  const {spec,witnesses}=brief(),p=U.plan(spec,{witnesses});
  const bad=witnesses.map(w=>w.id==='wide_whole'?{...w,expect:'clear'}:w);
  const boxPassAtEnd=U.check(spec,p.manifest,{witnesses:bad});
  assert.equal(boxPassAtEnd.state,'blocked');assert.equal(boxPassAtEnd.reason,'gauge_disagrees');
  assert.equal(boxPassAtEnd.manifest,undefined);assert.throws(()=>U.page(boxPassAtEnd),/accepted|original/);
  const x=structuredClone(spec);x.stations[1].coreMm[1][0]=945;
  assert.equal(U.plan(x).reason,'thin_or_crossed_skin');assert.equal(U.plan(x).atMm,0);
  const badProfile=structuredClone(spec);badProfile.stations[1].coreMm.splice(2,0,[0,0]);
  assert.throws(()=>U.plan(badProfile),/strict convex perimeter/);
  const broken={...p.manifest,objSha256:'0'.repeat(64)};
  assert.equal(U.check(spec,broken).reason,'manifest_mismatch');
  const wider=structuredClone(spec);wider.stations[1].outerMm=rect(1110,951);
  assert.equal(U.check(wider,p.manifest).sourceMatches,false);
});

test('solid bivariate loft remains an exact simple solid, no unsupported hollow gauges or digest drift',()=>{
  const spec={name:'fold',axis:'x',stations:[
    {atMm:0,outerMm:rect(500,500)},
    {atMm:1001,outerMm:[[0,-1000],[1000,0],[0,1000],[-1000,0]]},
  ]};
  const p=U.plan(spec), s=U.slice(p,321);
  assert.equal(p.state,'authored');assert.equal(p.mesh.hollow,false);assert.equal(s.core,null);
  assert.equal(objView(I.scenicLoftObj(p)).total*2n,material12(spec));
  assert.throws(()=>U.plan(spec,{witnesses:[g('not_hollow',0,1,[0,0],[50,50],'clear')]}),/hollow core/);
  assert.throws(()=>U.slice(p,-1),/in-range/);
  const parts=[];let at=0;
  while(at!==null){const x=U.page(p,{offset:at,length:73});parts.push(Buffer.from(x.base64,'base64'));at=x.next;}
  assert.equal(sha(Buffer.concat(parts)),p.manifest.objSha256);
});

test('real CLI writes native mesh and exact manifest, refuses overwrites and altered bytes',async()=>{
  const tmp=await mkdtemp(join(tmpdir(),'scenic-loft-cli-'));
  try{
    const b=brief(),path=join(tmp,'brief.json'),dest=join(tmp,'assembly');
    await writeFile(path,JSON.stringify(b));
    const a=JSON.parse((await exec(process.execPath,[cli,'plan',path,dest])).stdout);
    assert.equal(a.state,'exported');assert.equal(sha(await readFile(join(dest,'loft.obj'))),a.manifest.objSha256);
    assert.equal(JSON.parse((await exec(process.execPath,[cli,'check',path,dest])).stdout).artifactsChecked,1);
    await assert.rejects(exec(process.execPath,[cli,'plan',path,dest]),/already exists/);
    await writeFile(join(dest,'loft.obj'),'# no through-core\n');
    await assert.rejects(exec(process.execPath,[cli,'check',path,dest]),/OBJ bytes do not match exact replay/);
  }finally{await rm(tmp,{recursive:true,force:true});}
});

test('Blender independently imports native loft and rays distinguish a real clear bore from the diagonal constriction',{timeout:300000},async t=>{
  const tmp=await mkdtemp(join(tmpdir(),'scenic-loft-blender-'));
  try{
    const b=brief(),path=join(tmp,'brief.json'),dest=join(tmp,'assembly'),script=join(tmp,'inspect.py');
    await writeFile(path,JSON.stringify(b));await exec(process.execPath,[cli,'plan',path,dest]);
    const exact=Number(material12(b.spec))/12e9;
    await writeFile(script,[
      'import bpy,bmesh,sys',
      'from mathutils import Vector',
      'from mathutils.bvhtree import BVHTree',
      'bpy.ops.wm.read_factory_settings(use_empty=True)',
      'bpy.ops.wm.obj_import(filepath=sys.argv[-1],forward_axis="Y",up_axis="Z")',
      'assert len(bpy.context.scene.objects)==1',
      'o=bpy.context.scene.objects[0];bm=bmesh.new();bm.from_mesh(o.data);bm.transform(o.matrix_world)',
      'assert all(e.is_manifold and e.is_contiguous for e in bm.edges)',
      'assert abs(bm.calc_volume(signed=True)-'+exact+')<0.00002,bm.calc_volume(signed=True)',
      'tree=BVHTree.FromBMesh(bm)',
      'def ray(a,d): return tree.ray_cast(Vector(a),Vector(d),10)[3]',
      'assert ray((0,-2,0),(0,1,0)) is None',
      'assert ray((0,3.2,0),(0,-1,0)) is None',
      'expected=.8+1.2*((640/560+480/460)-(340/560+290/460))/((640/560+480/460)-1)',
      'rays=[(ray((.29,-2,.34),(0,1,0)),expected),(ray((0,-2,.78),(0,1,0)),.8),(ray((0,0,2),(0,0,-1)),.9),(ray((0,0,0),(0,0,1)),.56)]',
      'for measured,truth in rays: assert abs(measured-truth)<.00004,(measured,truth)',
      'print("SCENIC_LOFT_NATIVE",len(bm.verts),len(bm.faces),round(bm.calc_volume(signed=True),6),6)',
    ].join('\n'));
    let r;
    try{ r=await exec('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',script,'--',join(dest,'loft.obj')],{timeout:300000,env:{...process.env,HOME:tmp}}); }
    catch(e){if(e.code==='ENOENT'){t.skip('Blender absent; mesh framing and volume separately checked');return;}throw e;}
    const match=/SCENIC_LOFT_NATIVE (\d+) (\d+) ([0-9.]+) 6/.exec(r.stdout);
    assert.ok(match,r.stdout);assert.ok(Math.abs(Number(match[3])-exact)<.00002);
  }finally{await rm(tmp,{recursive:true,force:true});}
});

test('fresh public MCP discovers, authors, slices, rejects unsafe asserted passage and replays with zero add-on requests',{timeout:300000},async()=>{
  const nonce='scenic-loft-offline-'+randomUUID(),{spec,witnesses}=brief();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const a of api)assert.ok((await call('help',{goal:a.name})).content[0].text.includes(a.sig));
    const run='const s='+JSON.stringify(spec)+';const witnesses='+JSON.stringify(witnesses)+';const p=scenicLoft.plan(s,{witnesses});const manifest=p.manifest;const q=scenicLoft.page(p,{length:128});const x=scenicLoft.slice(p,2137);const ok=scenicLoft.check(s,manifest,{witnesses});const wrong=witnesses.map(w=>w.id==="wide_whole"?{...w,expect:"clear"}:w);const no=scenicLoft.check(s,manifest,{witnesses:wrong});return {state:p.state,axis:x.axes.depth,rational:x.core.den!=="1",page:q.next,check:ok.state,refusal:no.reason,live:p.visualConfirmed};';
    const r=await call('run',{code:run});
    assert.equal(r._meta.requests,0,JSON.stringify(r));assert.equal(r.isError??false,false,JSON.stringify(r));
    const t=r.content.find(v=>v.type==='text').text;
    assert.deepEqual(JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n('))),{state:'authored',axis:'y',rational:true,page:128,check:'reproduced',refusal:'gauge_disagrees',live:null});
    for(const a of api){
      const e=await call('run',{code:a.example});assert.equal(e._meta.requests,0);assert.equal(e.isError??false,false,JSON.stringify(e));
    }
  }finally{close();}
});
