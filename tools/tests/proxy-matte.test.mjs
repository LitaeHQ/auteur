import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash,randomUUID } from 'node:crypto';
import { install,matteBits } from '../../mcp/lang/modules/proxy_matte.mjs';
import { exportProxyMatte } from '../export/export-proxy-matte.mjs';
import { sameData } from '../lib/same-data.mjs';

const cli=fileURLToPath(new URL('../export/export-proxy-matte.mjs',import.meta.url));
const p=install({GtaError:Error}).globals.proxyMatte;
const near=(a,b,u=1e-8)=>assert.ok(Math.abs(a-b)<u,a+' != '+b);
const spec=()=>({format:'auteur.proxy-matte/1',size:[64,48],camera:{pos:[0,0,0],rotDeg:[0,0,0],verticalFov:90},samples:2,ranks:4,
  boxes:[
    {name:'Shell',center:[.5/24*2.5-.5,3,0],size:[1,1,1]},
    {name:'Wall',center:[0,6,0],size:[8,1,7]},
    {name:'Hidden',center:[0,8,0],size:[1,1,1]},
  ],
  witnesses:[{pixel:[32,24],name:'Shell',coverage:[.5,.5]},{pixel:[32,24],name:'Wall',coverage:[.5,.5]}]
});
const names=r=>Object.fromEntries(r.pairs.map(x=>[x.name,x.coverage]));

function header(b){
  let i=8;const attrs=new Map();
  function cstr(){
    const j=b.indexOf(0,i);assert.ok(j>=i);
    const s=b.toString('ascii',i,j);i=j+1;return s;
  }
  while(b[i]){
    const n=cstr(),type=cstr(),len=b.readUInt32LE(i);i+=4;
    attrs.set(n,{type,payload:b.subarray(i,i+len)});i+=len;
  }
  return {attrs,next:i+1};
}
function readDepth(b,x,y){
  const {attrs,next}=header(b),c=attrs.get('channels').payload,channels=[];
  for(let i=0;c[i];){
    const j=c.indexOf(0,i);channels.push(c.toString('ascii',i,j));i=j+17;
  }
  const pos=Number(b.readBigUInt64LE(next+8*y))+8;
  return b.readFloatLE(pos+64*4*channels.indexOf('Z')+4*x);
}

test('murmur fixture IDs, occlusion, rank mixing and exact camera-axis depth remain separate from visual truth',()=>{
  assert.equal(matteBits('foo').toString(16),'f6a5c420');
  assert.equal(matteBits('hello').toString(16),'248bfa47');
  assert.equal(matteBits('bar').toString(16),'450e998d');
  const q=spec(),a=p.plan(q);
  assert.equal(a.state,'planned',JSON.stringify(a));
  assert.equal(a.visualVerified,null);
  assert.equal(a.witnesses.every(x=>x.within),true);
  const r=p.pixel(a,[[31,24],[32,24],[33,24],[0,0]]).rows;
  assert.deepEqual(r.map(names),[{Shell:1},{Shell:.5,Wall:.5},{Wall:1},{null:1}]);
  assert.deepEqual(r.map(x=>x.depthM),[2.5,2.5,5.5,null]);
  assert.equal(r.some(x=>x.pairs.some(y=>y.name==='Hidden')),false);
  q.boxes[0].center[1]=7;
  a.manifest.Shell='00000000';
  assert.equal(p.pixel(a,[[31,24]]).rows[0].pairs[0].hexId,matteBits('Shell').toString(16).padStart(8,'0'));
  assert.throws(()=>p.pixel({...a},[[32,24]]),/original successful/);
});

test('rejects near-plane crossings, false witnesses, unresolved coplanar faces and loss of rank coverage',()=>{
  const q=spec();q.boxes[0].center[1]=.05;
  assert.equal(p.plan(q).reason,'proxy-crosses-camera-near-plane');
  const w=spec();w.witnesses[0].coverage=[.6,.6];
  assert.equal(p.plan(w).reason,'pixel-coverage-witness-mismatch');
  const tie=spec();tie.witnesses=[];tie.boxes.push({...tie.boxes[0],name:'Tie'});
  const a=exportProxyMatte(tie);
  assert.equal(a.data,null);assert.equal(a.report.reason,'unresolved-coplanar-subsample');
  const striped=spec();striped.witnesses=[];striped.samples=4;striped.ranks=2;striped.boxes=[];
  for(let j=0;j<3;j++)striped.boxes.push({name:'Stripe'+j,center:[(j+.5)/4/24*2.5,3,0],size:[.014,1,1]});
  const b=exportProxyMatte(striped);
  assert.equal(b.data,null);assert.equal(b.report.reason,'insufficient-cryptomatte-ranks');
  let calls=0;
  Object.defineProperty(q.boxes[0],'size',{enumerable:true,get(){calls++;return [1,1,1];}});
  assert.throws(()=>p.plan(q),/plain own data/);assert.equal(calls,0);
});

function rawCrypto(f) {
  return spawnSync('ffmpeg',['-hide_banner','-v','error','-layer','CryptoObject00','-i',f,
    '-frames:v','1','-pix_fmt','gbrapf32le','-f','rawvideo','-'],{timeout:300000});
}
const probe=`
import bpy,json,sys
source,target=sys.argv[-2:]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
bpy.ops.object.camera_add(location=(0,0,0))
sc.camera=bpy.context.object
sc.render.engine="CYCLES"
sc.cycles.samples=1
sc.cycles.use_denoising=False
sc.render.resolution_x=64;sc.render.resolution_y=48;sc.render.resolution_percentage=100
sc.render.image_settings.file_format="OPEN_EXR"
sc.render.image_settings.color_depth="32"
img=bpy.data.images.load(source,check_existing=False)
img.colorspace_settings.name="Non-Color"
sc.use_nodes=True
nodes=sc.node_tree.nodes;nodes.clear()
c=nodes.new("CompositorNodeCryptomatteV2")
c.source="IMAGE";c.image=img;c.layer_name="CryptoObject"
o=nodes.new("CompositorNodeComposite")
sc.node_tree.links.new(c.outputs["Matte"],o.inputs["Image"])
all={}
for label in ["Shell","Wall"]:
    c.matte_id=label
    sc.render.filepath=target[:-4]+"-"+label+".exr"
    bpy.ops.render.render(write_still=True)
    result=bpy.data.images.load(sc.render.filepath,check_existing=False)
    all[label]=[result.pixels[((47-24)*64+x)*4] for x in [31,32,33]]
print("AUTEUR_RESULT "+json.dumps(all))
`;
test('real CLI writes selectable Cryptomatte EXR and external FFmpeg preserves packed hash bits and subpixel coverages',{timeout:300000},t=>{
  const dir=mkdtempSync(join(tmpdir(),'auteur-proxy-id-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const src=join(dir,'pass.json'),out=join(dir,'pass.exr'),blocked=join(dir,'refused.exr');
  const run=o=>spawnSync(process.execPath,[cli,'--spec',src,'--out',o],{encoding:'utf8'});
  const bad=spec();bad.witnesses[1].coverage=[1,1];
  writeFileSync(src,JSON.stringify(bad));
  const stop=run(blocked);assert.equal(stop.status,2,stop.stderr);assert.ok(!existsSync(blocked));
  writeFileSync(src,JSON.stringify(spec()));
  const r=run(out);assert.equal(r.status,0,r.stderr);
  const saved=readFileSync(out),receipt=JSON.parse(r.stdout);
  assert.equal(receipt.sha256,createHash('sha256').update(saved).digest('hex'));
  assert.equal(run(out).status,1);sameData(readFileSync(out),saved);
  const {attrs}=header(saved);
  const key=[...attrs.keys()].find(a=>a.endsWith('/name'));
  assert.equal(attrs.get(key).payload.toString(),'CryptoObject');
  assert.equal(attrs.get(key.replace('/name','/hash')).payload.toString(),'MurmurHash3_32');
  assert.equal(attrs.get(key.replace('/name','/conversion')).payload.toString(),'uint32_to_float32');
  assert.deepEqual(JSON.parse(attrs.get(key.replace('/name','/manifest')).payload.toString()),receipt.manifest);
  near(readDepth(saved,32,24),2.5);near(readDepth(saved,33,24),5.5);near(readDepth(saved,0,0),0);
  const q=rawCrypto(out);
  if(q.error?.code==='ENOENT') return t.diagnostic('FFmpeg not installed; file metadata and proxy coverage tested');
  assert.equal(q.status,0,String(q.stderr));
  const n=64*48*4,idx=(32+24*64)*4;
  assert.equal(q.stdout.length,n*4);
  const ids=[q.stdout.readUInt32LE(idx+2*n),q.stdout.readUInt32LE(idx+n)];
  assert.deepEqual(ids,[matteBits('Shell'),matteBits('Wall')]);
  assert.deepEqual([q.stdout.readFloatLE(idx),q.stdout.readFloatLE(idx+3*n)],[.5,.5]);
  const py=join(dir,'extract_matte.py'),result=join(dir,'selected.exr');
  writeFileSync(py,probe);
  const b=spawnSync('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',py,'--',out,result],
    {encoding:'utf8',timeout:300000,env:{...process.env,HOME:dir}});
  if(b.error?.code==='ENOENT')return t.diagnostic('Blender not installed; FFmpeg independently decoded the recorded matte data');
  assert.equal(b.status,0,b.stdout+'\n'+b.stderr);
  const line=b.stdout.split('\n').find(x=>x.startsWith('AUTEUR_RESULT '));
  assert.ok(line,b.stdout);assert.deepEqual(JSON.parse(line.slice('AUTEUR_RESULT '.length)),{Shell:[1,.5,0],Wall:[0,.5,1]});
});

test('real disconnected MCP returns proxy ID coverage for a box edge without gaming requests',{timeout:300000},async t=>{
  const id='auteur-proxy-matte-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  assert.match((await client.call('help',{goal:'proxyMatte.plan'})).content[0].text,/occlusion-aware camera pass/);
  const r=await client.call('run',{code:'const p=proxyMatte.plan('+JSON.stringify(spec())+');const a=proxyMatte.pixel(p,[[32,24]]);'+
    'return [p.state,a.rows[0].pairs.map(x=>[x.name,x.coverage]),a.rows[0].depthM,a.visualVerified];'});
  const txt=r.content.find(x=>x.type==='text').text;
  assert.equal(!!r.isError,false,txt);assert.equal(r._meta.requests,0);
  assert.match(txt,/=> \["planned",\[\["Shell",0\.5\],\["Wall",0\.5\]\],2\.5,null\]/);
});
