import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { install } from '../../mcp/lang/modules/caption_map.mjs';
import { install as makeEdit } from '../../mcp/lang/modules/edit_time.mjs';

const cfg={GtaError:Error};
const {captionMap:c}=install(cfg).globals;
const layoutFile=new URL('../../mcp/lang/modules/subtitle_layout.mjs',import.meta.url);
const ramp=(id,source,a,b,n=b-a,extra={})=>({id,source,outputFrames:n,pins:[{at:0,frame:a},{at:n,frame:b}],...extra});
const line=(id,from,to,text='Wait.',kind='speech')=>({id,source:'wide',from,to,text,kind});
function edit() {
  const sources={wide:{fps:24,frames:128}};
  return {fps:24,sources,segments:[ramp('approach','wide',8,20,24),
    {id:'hold',source:'wide',outputFrames:6,holdFrame:18},
    ramp('repeat','wide',8,20,24),ramp('finish','wide',20,32)],
  beats:[{id:'door',segment:'approach',atFrame:12,sourceFrame:12},
    {id:'repeat-door',segment:'repeat',atFrame:42,sourceFrame:12}]};
}

test('remaps the same cue independently through reused takes and cubic beats',()=>{
  const E=edit();
  const p=c.plan({edit:E,sourceCues:[line('door',12,20)]}),x=c.layoutInput(p);
  assert.equal(p.state,'projected');
  assert.equal(p.projectedEvents,2);
  assert.equal(p.suppressedHolds,1);
  assert.equal(p.transcriptVerified,null);
  assert.deepEqual(x.inputs.cues,[
    {id:'cc001',fromMs:500,toMs:1000,text:'Wait.'},
    {id:'cc002',fromMs:1750,toMs:2250,text:'Wait.'},
  ]);
  assert.deepEqual(x.inputs.cuts,[1000,1250,2250]);
  assert.deepEqual(x.suppressedHolds,[{id:'door',segment:'hold',atFrame:24,endFrame:30}]);

  const q=c.plan({edit:E,sourceCues:[line('off-beat',13.5,18.75)]});
  const v=c.layoutInput(q),{editTime}=makeEdit(cfg).globals,p2=editTime.plan(E);
  assert.ok(v.provenance[0].events[0].atFrame>12);
  for(const cue of v.provenance) {
    const [row]=cue.events;
    const values=editTime.sample(p2,[row.atFrame,row.endFrame]).rows;
    assert.ok(Math.abs(values[0].sourceFrame-13.5)<1e-8);
    assert.ok(Math.abs(values[1].sourceFrame-18.75)<1e-8);
  }
  assert.notEqual(v.inputs.cues[0].fromMs,Math.round((13.5-8)/12*1000),'did not flatten the nonlinear edit');
});

test('swallows no trim boundary: visual cues carry on a hold while speech never does',()=>{
  const E=edit(),head={fromFrame:24,toFrame:30};
  const guard=c.plan({edit:E,sourceCues:[line('sign',18,19,'EXIT','visual'),line('breath',18,19,'[breath]','sound')]});
  const h=c.layoutInput(guard,head);
  assert.equal(h.state,'ready');
  assert.deepEqual(h.inputs.cuts,[]);
  assert.deepEqual(h.inputs.cues,[{id:'cc001',fromMs:1000,toMs:1250,text:'EXIT'}]);
  assert.equal(h.provenance[0].events[0].parts[0].sourceFrom,18);
  assert.equal(h.provenance[0].events[0].parts[0].sourceTo,18);
  assert.equal(h.suppressedHolds[0].id,'breath');
  const edge=c.layoutInput(c.plan({edit:E,sourceCues:[line('ending',17,18,'Exit','visual')]}),head);
  assert.equal(edge.state,'empty','source cue ending exactly at the held frame is not copied');
  const gone=c.plan({edit:E,sourceCues:[line('outside',90,110)]});
  assert.deepEqual(gone.unusedCues,['outside']);
});

test('one continuous source cue merges across flow but is split and traced at a hard cut',()=>{
  const E={fps:24,sources:{wide:{fps:24,frames:30}},segments:[ramp('a','wide',0,8),
    ramp('b','wide',8,16,8,{join:'flow'}),ramp('c','wide',16,24)]};
  const p=c.plan({edit:E,sourceCues:[line('voice',4,20)]});
  const x=c.layoutInput(p);
  assert.equal(p.projectedEvents,2);
  assert.deepEqual(x.inputs.cues.map(({fromMs,toMs})=>[fromMs,toMs]),[[167,667],[667,833]]);
  assert.deepEqual(x.provenance[0].events[0].parts.map(x=>x.segment),['a','b']);
  assert.deepEqual(x.provenance[1].events[0].parts.map(x=>x.segment),['c']);
  assert.deepEqual(x.inputs.cuts,[667]);
  const trim=c.layoutInput(p,{fromFrame:9,toFrame:14});
  assert.deepEqual(trim.inputs.cues,[{id:'cc001',fromMs:375,toMs:583,text:'Wait.'}]);
  assert.equal(trim.provenance[0].events[0].excerptClipped,true);
  assert.deepEqual(trim.provenance[0].events[0].parts.map(x=>x.segment),['b']);
});

test('resolves overlaps only by explicit join with preserved order and underlying provenance',()=>{
  const p=c.plan({edit:edit(),sourceCues:[line('voice',12,20,'Wait.')],
    editCues:[{id:'note',from:18,to:27,text:'(off screen)'}]});
  const nope=c.layoutInput(p,{fromFrame:12,toFrame:30});
  assert.equal(nope.state,'blocked');
  assert.deepEqual(nope.diagnostic,{fromMs:750,toMs:1000,ids:['voice','note']});
  const good=c.layoutInput(p,{fromFrame:12,toFrame:30,overlap:'join'});
  assert.deepEqual(good.inputs.cues.map(x=>[x.fromMs,x.toMs,x.text]),[
    [500,750,'Wait.'],[750,1000,'Wait. / (off screen)'],[1000,1125,'(off screen)'],
  ]);
  assert.equal(good.provenance[1].joined,true);
  assert.deepEqual(good.provenance[1].events.map(x=>x.id),['voice','note']);
  assert.equal(good.provenance[2].events[0].kind,'editorial');
});

test('blocks a vanished submillisecond cue, a short window overflow and invalid source cuts',()=>{
  let E=edit();
  const x=c.layoutInput(c.plan({edit:E,editCues:[{id:'tiny',from:1.0001,to:1.0002,text:'x'}]}));
  assert.equal(x.state,'blocked');
  assert.match(x.reason,/whole-millisecond/);
  const large=c.plan({edit:E,editCues:Array.from({length:25},(_,i)=>({id:'c'+i,from:i,to:i+.5,text:'cue'}))});
  assert.equal(c.layoutInput(large).diagnostic.required,25);
  assert.equal(c.layoutInput(large,{toFrame:24}).inputs.cues.length,24);
  E.sources.wide.cuts=[14];
  assert.match(c.plan({edit:E,sourceCues:[line('any',0,32)]}).reason,/source cut/);
});
test('preserves private projector data and never calls user-supplied accessors',()=>{
  const E=edit(),p=c.plan({edit:E,sourceCues:[line('original',10,20,'Door opens.')]});
  assert.throws(()=>c.layoutInput({...p}),/same run|this run/);
  const x=c.layoutInput(p);
  p.outputFrames=300;
  x.inputs.cues[0].text='altered';
  assert.equal(c.layoutInput(p).inputs.cues[0].text,'Door opens.');
  let count=0;
  assert.throws(()=>c.plan({edit:E,sourceCues:[Object.defineProperty(line('bad',1,2),'text',{
    enumerable:true,get(){count++;return 'secret';}
  })]}),/getters/);
  assert.throws(()=>c.plan({edit:E,sourceCues:[line('bad',1,2,'a\nb')]}),/single-line/);
  assert.equal(count,0);
});

test('real disconnected MCP maps caption coordinates with zero bridge calls',{timeout:300000},async t=>{
  const id='auteur-caption-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  const h=await client.call('help',{goal:'captionMap.layoutInput'});
  assert.match(h.content[0].text,/absolute edit clock/);
  const v=await client.call('run',{code: `
    const p=captionMap.plan(${JSON.stringify({edit:edit(),sourceCues:[line('door',12,20)]})});
    const x=captionMap.layoutInput(p);
    return [p.state,x.state,x.inputs.cues[0].fromMs,x.inputs.cues[1].fromMs,p.suppressedHolds,p.transcriptVerified];`});
  const text=v.content.find(i=>i.type==='text').text;
  assert.equal(!!v.isError,false,text);
  assert.equal(v._meta.requests,0);
  assert.match(text,/=> \["projected","ready",500,1750,1,null\]/);
  if(existsSync(fileURLToPath(layoutFile))) {
    const whole=await client.call('run',{code: `
      const p=captionMap.plan(${JSON.stringify({edit:edit(),sourceCues:[line('door',12,20,'Hi.')]})});
      const x=captionMap.layoutInput(p);
      const s=subtitleLayout.plan({...x.inputs,frame:[1920,1080],style:{maxGlyphPx:24,linePx:46,minReadMs:350},slots:[{id:'safe',center:.5,top:.84,width:.84}]});
      const v=subtitleLayout.vtt(s).text;
      return [s.state,v.includes('00:00:00.500 --> 00:00:01.000'),v.includes('00:00:01.750 --> 00:00:02.250'),x.mediaSyncVerified];`});
    const msg=whole.content.find(i=>i.type==='text').text;
    assert.equal(!!whole.isError,false,msg);
    assert.equal(whole._meta.requests,0);
    assert.match(msg,/\["planned",true,true,null\]/);
  }
});

test('optional subtitle layout accepts projected cues and preserves authored clock in WebVTT',async t=>{
  if(!existsSync(fileURLToPath(layoutFile))) return t.diagnostic('Separate subtitle-layout module is not installed');
  const {subtitleLayout}= (await import(layoutFile)).install(cfg).globals;
  const E=edit(),inputs=c.layoutInput(c.plan({edit:E,sourceCues:[line('door',12,20,'Hi.')]})).inputs;
  const x=subtitleLayout.plan({...inputs,frame:[1920,1080],style:{maxGlyphPx:24,linePx:46,minReadMs:350},
    slots:[{id:'bottom',center:.5,top:.84,width:.84}]});
  assert.equal(x.state,'planned',JSON.stringify(x));
  const subtitle=subtitleLayout.vtt(x).text;
  assert.match(subtitle,/00:00:00\.500 --> 00:00:01\.000/);
  assert.match(subtitle,/00:00:01\.750 --> 00:00:02\.250/);
});
