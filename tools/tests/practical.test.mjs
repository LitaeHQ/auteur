// Real practical, capture comparison and intent modules. Synthetic pipe replies and
// PNGs exercise the control flow; no renderer, live light, Windows or game is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateSync } from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { hex, modelKey } from '../../mcp/natives.mjs';
import { Engine } from '../../mcp/lang/engine.mjs';
import { MODULES } from '../../mcp/lang/modules.mjs';
import { install as practical } from '../../mcp/lang/modules/practical.mjs';
import { install as capture } from '../../mcp/lang/modules/capture.mjs';
import { install as intent } from '../../mcp/lang/modules/correct.mjs';
import { RUNNING } from './fake-bridge.mjs';

const width = 24, height = 12, grey = [100,100,100], pink = [240,36,151];
const MODEL = 'mint_light_hangingbulb_01b', ID = 'obj:17', HANDLE = '0x1:0xF';
const spec = {at:[5,9,3],camera:12,colour:[255,0,128],target:[0,0,.4,1],control:[.6,0,1,1],storyMode:true};
const reply = (value,state='verified')=>({ok:true,state,value});
function png(left,right) {
  function chunk(type,body) {
    const b = Buffer.alloc(body.length+12);
    b.writeUInt32BE(body.length); b.write(type,4); body.copy(b,8);
    b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);
    return b;
  }
  const header = Buffer.alloc(13), rows=[];
  header.writeUInt32BE(width); header.writeUInt32BE(height,4); header[8]=8; header[9]=2;
  for (let y=0;y<height;y++) {
    rows.push(0);
    for (let x=0;x<width;x++) rows.push(...(x<width/2?left:right));
  }
  const b = Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from(rows))),chunk('IEND',Buffer.alloc(0))]);
  return {data:b.toString('base64'),bytes:b.length,width,height,sourceWidth:width,sourceHeight:height,mimeType:'image/png'};
}

function fixture(options={}) {
  const calls = [], writes = [], images = [];
  let lamp, name, now=1000, i=0, ledgerRead=false, rgb=[0,0,0];
  const camera = {exists:true,rendering:true,camId:12,pos:[5,1,3],rot:[0,0,0],fov:50,leaseOwner:'fixed',leaseHeld:true};
  const s = { h:{protocol:4,pid:5,instance:'non-live-fixture',game_build:222,simulator:false},images };
  const E = {bridge:{hello:{...s.h}}};
  const globals = {game:{
    clock: async (...a)=>{assert.deepEqual(a,[]);return {hours:options.hours ?? 23, minutes:0};},
    weather: async (...a)=>{
      assert.deepEqual(a,[]);
      const hash=ledgerRead && options.weatherChangedBeforeStage ? 2 : 1;
      return {state:'verified',hash,nextHash:hash,transitioning:false};
    },
  }};
  const settings = c => ({lights:{asked:c,sent:c.map(n=>Math.round(n/255*1000)/1000),confirmed:null},
    collision:{asked:false, read:false,confirmed:!options.collisionUnknown}});
  const req = async (op,q) => {
    calls.push(op);
    if (op==='camera.status') return reply(structuredClone(camera));
    if (op==='ledger.list') {
      ledgerRead=true;
      if (options.cameraChangedBeforeStage) camera.fov=52;
      if (options.leaseChangedBeforeStage) camera.leaseOwner='different';
      return {entities:options.reused?[{handle:HANDLE,id:ID}]:[]};
    }
    if (op==='assembly.build') {
      assert.deepEqual(q.root,{name:'lamp',kind:'object',model:MODEL,lights:[0,0,0],collision:false,frozen:true});
      assert.deepEqual(q.parts,[]);
      writes.push(['off',...q.root.lights]); name=q.name;
      lamp={exists:true,handle:HANDLE,id:ID,kind:'object',model:hex(modelKey(MODEL)),owner:'auteur',source:'assembly',pos:[...q.at],attached:false,
        tags:['assembly:asm7','assemblyName:'+name,'assemblyRoot','part:lamp']};
      if (options.lostBuild) throw Error('unreturned fixture');
      if (options.falseReceipt) return reply({assembly:'asm7',name,root:HANDLE,ofParts:1,parts:[]},'partial');
      return reply({assembly:'asm7',name,root:HANDLE,ofParts:1,parts:[{
        handle:HANDLE,id:ID,model:MODEL,exists:true,made:true,kind:'object',name:'lamp',settings:settings(q.root.lights)
      }]},'partial'); // unavailable emitter and freeze getter are expected.
    }
    if (op==='entity.inspectMany') {
      assert.deepEqual(q.entities,[HANDLE]);
      return reply({entities:[structuredClone(lamp)]});
    }
    if (op==='assembly.part') {
      assert.equal(q.assembly,'asm7'); assert.equal(q.part,'lamp');
      writes.push(['set',...q.lights]); rgb=q.lights;
      if (options.lostOff && !rgb.some(Boolean)) throw Error('unreturned off command');
      return reply({assembly:'asm7',part:'lamp',handle:HANDLE,settings:settings(options.wrongSent?[0,0,0]:rgb)},'partial');
    }
    if (op==='entity.delete') {
      assert.deepEqual(q,{entity:HANDLE,force:false,ownedOnly:true});
      writes.push(['delete']);
      if (options.keep) return {state:'failed',ok:false};
      lamp={exists:false,handle:HANDLE,id:ID};
      return reply({deleted:true});
    }
    throw Error('unexpected operation '+op);
  };
  const currentWindow = {hwnd:'0x1',exists:true,visible:true,cloaked:false,minimized:false,width,height};
  const cap = {
    built:()=>true,status:()=>({built:!options.noHelper,running:false}),clockMs:()=>now,
    async call(op,q) {
      if (op==='ping') return {graphicsCapture:true,clockMs:now};
      if (op==='windows') {
        assert.equal(q.pid,s.h.pid);
        if (options.windowUnavailable) throw Error('helper window lookup failed');
        return {window:{...currentWindow,minimized:!!options.minimized},overlays:[],display:{hdr:false}};
      }
      assert.equal(op,'still'); assert.equal(q.overlay,false);
      i++;
      const on=rgb.some(Boolean) || (options.driftRestore && i===3);
      if (options.identityChanged && i===1) lamp.tags=['assembly:other'];
      if (options.sessionChanged && i===1) E.bridge.hello.instance='new';
      if (options.cameraChanged && i===1) camera.fov=52;
      if (options.lostCapture && i===2) throw Error('no fresh frame');
      const r = {...png(on&&!options.noGain?pink:grey,on&&options.controlDrift?pink:grey),
        frame:{clockMs:options.stale && i===2?now-7:now+5,index:i,ageMs:1},
        window:{...currentWindow,hwnd:options.windowChanged ? '0x2' : currentWindow.hwnd},
        overlay:{requested:false,included:false},hdr:{display:false,toneMapped:false}};
      now+=12;
      return r;
    },
  };
  const ctx = {E,s,req,globals,sleep:async()=>{},GtaError:Error};
  globals.capture = capture(ctx,cap).globals.capture;
  globals.intent = intent(ctx).globals.intent;
  return {E,s,globals,calls,writes,images,...practical(ctx).globals.practical};
}

test('offline plan is normalized, fail-closed and does not execute setup', () => {
  const f = fixture();
  const p = f.plan({...spec,colour:[130,30,80]});
  assert.equal(p.state,'planned');
  assert.deepEqual(p.emitterRgb,[255,0,128]);
  assert.deepEqual(p.sequence,['off','colour','off']);
  assert.throws(()=>f.plan({...spec,colour:[2,2,2]}),/RGB/);
  assert.throws(()=>f.plan({...spec,target:spec.control}),/rectangles/);
  assert.throws(()=>f.plan({...spec,aim:[0,0,0]}),/expected/);
  assert.deepEqual(f.calls,[]);
});

test('one temporary fixture, fixed camera, original PNG trio, independent control and exact cleanup', async () => {
  const f = fixture();
  const r = await f.take(spec);
  assert.equal(r.ok,true,r.reason);
  assert.equal(r.state,'measured');
  assert.equal(r.visualConfirmed,null); // Synthetic fixture is not proof of render or an emitter getter.
  assert.deepEqual(r.measurement,{state:'measured',score:1,isolatedGain:true,backToBaseline:true});
  assert.deepEqual(r.cleanup,{ok:true,state:'verified-absent'});
  assert.deepEqual(r.frames.map(x=>x.phase),['off','colour','off']);
  assert.equal(f.images.length,3);
  assert.deepEqual(f.writes,[['off',0,0,0],['set',255,0,128],['set',0,0,0],['delete']]);
  assert.equal(f.globals.intent.journals().length,0);
});

test('a broad change, no response, failed off return, drifted camera or stale capture cannot pass', async () => {
  for (const options of [{controlDrift:true},{noGain:true},{driftRestore:true},{cameraChanged:true},{lostCapture:true},{stale:true},
    {lostOff:true},{windowChanged:true},{wrongSent:true},{collisionUnknown:true}]) {
    const f = fixture(options);
    const r = await f.take(spec);
    assert.equal(r.ok,false,JSON.stringify(options));
    assert.equal(r.state,'partial');
    assert.equal(r.cleanup.ok,true);
    assert.deepEqual(f.writes.at(-1),['delete']);
    assert.ok(r.reason);
    if (options.lostOff) assert.deepEqual(r.frames.map(x=>x.phase),['off','colour']);
    if (options.windowChanged) {
      assert.deepEqual(r.frames,[]);
      assert.deepEqual(f.writes,[['off',0,0,0],['delete']]);
    }
  }
});

test('preflight refuses unavailable evidence or drift before the first write', async () => {
  for (const options of [{hours:12},{noHelper:true},{simulator:true},{minimized:true},{windowUnavailable:true},
    {cameraChangedBeforeStage:true},{leaseChangedBeforeStage:true},{weatherChangedBeforeStage:true}]) {
    const f = fixture(options);
    if (options.simulator) f.s.h.simulator = f.E.bridge.hello.simulator = true;
    const r = await f.take(spec);
    assert.equal(r.state,'blocked');
    assert.equal(r.cleanup.state,'not-needed');
    assert.deepEqual(f.writes,[]);
    assert.deepEqual(f.images,[]);
  }
  const f = fixture();
  await assert.rejects(f.take({...spec,storyMode:undefined}),/Story Mode/);
  assert.deepEqual(f.calls,[]);
});

test('lost, recycled or foreign identity is never guessed for cleanup or edits', async () => {
  for (const options of [{lostBuild:true},{falseReceipt:true},{reused:true},{identityChanged:true},{sessionChanged:true}]) {
    const f = fixture(options);
    const r = await f.take(spec);
    assert.equal(r.ok,false);
    assert.equal(r.cleanup.ok,false);
    assert.deepEqual(f.writes,[['off',0,0,0]]);
    assert.equal(!!r.cleanup.undo,!!(options.identityChanged || options.sessionChanged));
  }
});

test('failed cleanup suppresses success and a scoped undo retries only the identified fixture', async () => {
  const options = {keep:true};
  const f = fixture(options);
  const r = await f.take(spec);
  assert.equal(r.ok,false);
  assert.equal(r.measurement.isolatedGain,true);
  assert.equal(r.cleanup.state,'unconfirmed');
  assert.match(r.cleanup.undo,/^undo:/);
  options.keep=false;
  const u = await f.globals.intent.undo(r.cleanup.undo);
  assert.equal(u.ok,true);
  assert.deepEqual(f.writes.slice(-2),[['delete'],['delete']]);
});

test('normal Engine call refuses camera drift during the ledger read before placing anything', async t => {
  const h={protocol:4,pid:5,instance:'practical-engine-fixture',game_build:222,simulator:false,player:'0xAA:0xA'};
  const e=new Engine();
  e.hello=async()=>h;
  const ops=[], mutations=[];
  const camera={exists:true,rendering:true,camId:12,pos:[5,1,3],rot:[0,0,0],fov:50,leaseOwner:'fixed',leaseHeld:true};
  const cells=[
    ['GET_CLOCK_HOURS','0x17'],['GET_CLOCK_MINUTES','0x0'],
    ['GET_PREV_WEATHER_TYPE_HASH_NAME','0x1'],['GET_NEXT_WEATHER_TYPE_HASH_NAME','0x1'],
  ];
  e.natives.list=cells.map(([name],i)=>({name,id:hex(i+1),params:[],cells:0,ret:'int',ns:'fixture'}));
  e.natives.find=name=>e.natives.list.find(n=>n.name===name);
  e.learned={ran:()=>{},isStopped:()=>null,endings:()=>null};
  e.bridge={...RUNNING,hello:h,notices:[],noticesTold:0,connect:async()=>{},
    async request(op,args) {
      ops.push(op);
      if (op==='camera.status') return reply(structuredClone(camera));
      if (op==='batch') return {results:args.steps.map(step=>{
        const i=e.natives.list.findIndex(n=>n.id===step.id);
        assert.equal(step.op,'call');
        assert.ok(i>=0,'only the scripted clock and weather getters');
        return {ok:true,result:{cells:[cells[i][1]]}};
      })};
      if (op==='ledger.list') {
        camera.fov=52; // External activity during preflight, not a practical.* write.
        return {entities:[]};
      }
      // Whether the weather is held is read with it; a write would bring a value.
      if (op==='field' && !Object.keys(args).some(k => /^(set|value|to|write)$/.test(k))) throw Error('this build has no such field');
      mutations.push(op);
      throw Error('unexpected write '+op);
    },
  };
  // Only the helper is replaced: the normal VM, practical tool, native result
  // decoding, weather and camera protocols execute against scripted replies.
  const cap=MODULES.find(m=>m.name==='capture');
  const install=cap.install;
  t.mock.method(cap,'install',ctx=>{
    const out=install(ctx);
    out.globals.capture.status=async()=>({built:true});
    out.globals.capture.windows=async()=>({window:{hwnd:'0x1',exists:true,visible:true,minimized:false,cloaked:false,width,height}});
    return out;
  });
  const result=await e.run('return await practical.take('+JSON.stringify(spec)+')');
  assert.equal(result.ok,true,String(result.error));
  assert.equal(result.value.state,'blocked');
  assert.match(result.value.reason,/camera pose or owner changed/);
  assert.deepEqual(result.value.cleanup,{ok:true,state:'not-needed'});
  assert.deepEqual(result.images,[]);
  assert.deepEqual(mutations,[]);
  assert.ok(ops.indexOf('ledger.list')<ops.lastIndexOf('camera.status'));
});

test('stdio MCP discovers the installed authoring call and plans with zero game requests', {timeout:300000}, async () => {
  const name='practical-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA = join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH = '1';
  const {call,close} = await import('../mcp-call.mjs');
  try {
    const r = await call('run',{code:'return practical.plan('+JSON.stringify(spec)+')'});
    const output = r.content.find(x=>x.type==='text').text;
    assert.equal(!!r.isError,false,output);
    assert.match(output,/mint_light_hangingbulb_01b/);
    assert.equal(r._meta.requests,0);
    const help = await call('help',{goal:'practical.take'});
    assert.match(help.content[0].text,/checks? the site|No clock\/weather|no getter/i);
  } finally { close(); }
});
