import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {install} from '../../mcp/lang/modules/subtitle_layout.mjs';

const make=(opts={})=>install({GtaError:Error,...opts}).globals.subtitleLayout;
const style={maxGlyphPx:14,linePx:40,padPx:0,gapPx:0,minReadMs:0,maxCps:60};
const center={id:'center',center:.5,top:.2,width:.2};
const middle=(text='Hi')=>({frame:[1000,1000],style,slots:[center],cues:[{id:'one',fromMs:0,toMs:2000,text}]});
const two={
  frame:[1920,1080],style:{maxGlyphPx:24,linePx:46},
  slots:[{id:'bottom',center:.5,top:.84,width:.84},{id:'top',center:.5,top:.09,width:.84,penalty:.3}],
  cues:[{id:'opening',fromMs:200,toMs:1800,text:'Wait for the lights.'},
    {id:'reply',fromMs:1900,toMs:3400,text:'Now look at the floor.'}],
  protect:[{id:'hands',boxes:[
    {atMs:1900,rect:[.35,.72,.55,.95]},
    {atMs:3400,rect:[.45,.72,.65,.95]},
  ]}],
};
const ids=p=>p.cues.map(c=>c.slot);

test('the first line anticipates the forced next slot; a cut or long gap permits relocation',()=>{
  const s=make(), p=s.plan(two);
  assert.equal(p.state,'planned');
  assert.deepEqual(ids(p),['top','top']);
  assert.deepEqual(p.cues.map(c=>c.protectedSegments),[0,1]);
  assert.equal(p.score.visibleMoves,0);
  assert.equal(p.rendered,null);
  assert.equal(p.executed,false);
  const c=s.plan({...two,cuts:[1850]});
  assert.deepEqual(ids(c),['bottom','top']);
  assert.equal(c.score.moves,1);
  assert.equal(c.score.visibleMoves,0);
  assert.deepEqual(ids(s.plan({...two,quietGapMs:100})),['bottom','top']);
  const pinned=s.plan({...two,cues:[{...two.cues[0],slot:'bottom'},two.cues[1]]});
  assert.equal(pinned.score.visibleMoves,1);
  assert.deepEqual(ids(pinned),['bottom','top']);
});

test('both endpoints miss but the guard crosses the caption between keys',()=>{
  const s=make(), m=middle();
  const p=s.plan({...m,protect:[{id:'moving',boxes:[
    {atMs:0,rect:[.05,.2,.15,.25]},{atMs:2000,rect:[.85,.2,.95,.25]},
  ]}]});
  assert.equal(p.state,'blocked');
  assert.deepEqual(p.cues,[]);
  assert.deepEqual(p.blocked[0].tried,[{slot:'center',kind:'protected',guard:'moving',atMs:625}]);
  assert.throws(()=>s.vtt(p),/successful/);
});

test('horizontal and vertical intersections must coincide; the right endpoint is exclusive',()=>{
  const s=make();
  const safe=s.plan({...middle(),protect:[{id:'diagonal',boxes:[
    {atMs:0,rect:[.45,.68,.55,.72]},{atMs:2000,rect:[.85,.2,.95,.25]},
  ]}]});
  assert.equal(safe.state,'planned');
  const g={id:'touch',boxes:[{atMs:0,rect:[.1,.2,.2,.25]},{atMs:1000,rect:[.3,.2,.4,.25]}]};
  const cut={...middle(),cues:[{id:'first',fromMs:0,toMs:1000,text:'Go'}],protect:[g]};
  assert.equal(s.plan(cut).state,'planned');
  const earlier={...g,boxes:[g.boxes[0],{...g.boxes[1],atMs:999}, {...g.boxes[1],atMs:1000}]};
  const p=s.plan({...cut,protect:[earlier]});
  assert.equal(p.state,'blocked');
  assert.equal(p.blocked[0].tried[0].atMs,999);
  const padded=s.plan({...cut,style:{...style,gapPx:4}});
  assert.equal(padded.state,'blocked');
});

test('do not shorten the caption, exceed supplied rate, break a word or cross the safe rectangle',()=>{
  const s=make();
  const base={...middle('red blue green'),slots:[{...center,width:.18}],style:{...style,spacePx:7,padPx:10}};
  const p=s.plan(base);
  assert.deepEqual(p.cues[0].lines,['red blue','green']);
  assert.equal(p.cues[0].rect[3],.3);
  const q=s.plan({...base,style:{...base.style,spacePx:2,glyphPx:Object.fromEntries([...'redblugn'].map(c=>[c,3]))}});
  assert.deepEqual(q.cues[0].lines,['red blue green']);
  const words=s.plan({...base,cues:[{...base.cues[0],text:'do-not-break-the-name'}]});
  assert.deepEqual(words.blocked[0].tried,[{slot:'center',kind:'wrap'}]);
  const margin=s.plan({...base,safe:[.1,.1,.9,.29]});
  assert.deepEqual(margin.blocked[0].tried,[{slot:'center',kind:'unsafe'}]);
  const reading=s.plan({...base,cues:[{...base.cues[0],toMs:100}]});
  assert.equal(reading.blocked[0].kind,'reading_rate');
  assert.equal(reading.blocked[0].needMs,234);
});

test('invalid, overlapping, externally computed or executable inputs never become layout candidates',()=>{
  let called=0;
  const s=make(), m=middle();
  const cases=[
    {...m,frame:[10,100]},
    {...m,cues:[...m.cues,{id:'two',fromMs:1999,toMs:3000,text:'cut'}]},
    {...m,cues:[{...m.cues[0],slot:'unknown'}]},
    {...m,cues:[{...m.cues[0],text:'bad\u202eword'}]},
    {...m,cues:[{...m.cues[0],text:'bad\nword'}]},
    {...m,get style(){called++;return style;}},
    {...m,style:new Proxy(style,{ownKeys(){called++;return [];}})},
    {...m,slots:[{...center,method:'camera'}]},
    {...m,protect:[{id:'shape',boxes:[{atMs:0,rect:[0,0,.2,.2]},{atMs:0,rect:[0,0,.3,.3]}]}]},
  ];
  for(const c of cases) assert.throws(()=>s.plan(c),/subtitleLayout/);
  assert.equal(called,0);
});

test('exact WebVTT timings, positions and text escaping; plan receipt is private and pages are complete',()=>{
  let active={};
  const s=make({E:{als:{getStore:()=>active}}});
  const m={...middle(),slots:[{...center,width:.8}],style:{...style,maxGlyphPx:6,spacePx:3},cues:[
    {id:'one',fromMs:200,toMs:1800,text:'x & y <z> --> still text'},
    {id:'two',fromMs:61500,toMs:63500,text:'next'},
  ]};
  const p=s.plan(m), first=s.vtt(p,{limit:1});
  assert.equal(first.next,1);
  assert.equal(first.text,'WEBVTT\n\none\n00:00:00.200 --> 00:00:01.800 line:20%,start position:50%,center size:80% align:center\nx &amp; y &lt;z&gt; --&gt; still text\n\n');
  p.key='fake';
  p.cues[1].lines[0]='fake';
  const next=s.vtt(p,{from:first.next});
  assert.equal(first.key,next.key);
  assert.equal(next.next,null);
  assert.equal(next.text,'two\n00:01:01.500 --> 00:01:03.500 line:20%,start position:50%,center size:80% align:center\nnext\n\n');
  assert.throws(()=>s.vtt(structuredClone(p)),/original/);
  active={};
  assert.throws(()=>s.vtt(p),/this script/);
});

test('escaped long pages progress without splitting cues or embedding extra headers',()=>{
  const s=make(), text='&'.repeat(240);
  const p=s.plan({...middle(),frame:[1920,1080],slots:[{...center,width:.86}],
    style:{...style,linePx:30,maxGlyphPx:4}, cues:Array.from({length:12},(_,i)=>
      ({id:'title'+i,fromMs:i*5000,toMs:(i+1)*5000,text}))});
  assert.equal(p.state,'planned');
  let file='';
  for(let i=0;i!==null;) {
    const v=s.vtt(p,{from:i,maxChars:1800});
    assert.ok(v.text.length<=1800 && v.text.endsWith('\n\n'));
    file+=v.text; i=v.next;
  }
  assert.equal((file.match(/WEBVTT/g)||[]).length,1);
  assert.equal((file.match(/ --> /g)||[]).length,12);
  assert.equal((file.match(/&amp;/g)||[]).length,2880);
});

test('public MCP help and actual VTT output with zero addon requests',{timeout:300000},async()=>{
  const token='subtitles-offline-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+token:join(tmpdir(),token);
  process.env.AUTEUR_DATA=join(tmpdir(),token+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const h=await call('help',{goal:'subtitleLayout.plan'});
    assert.match(h.content[0].text,/subtitleLayout\.plan/);
    const r=await call('run',{code:`
const s=${JSON.stringify(two)}, p=subtitleLayout.plan(s);
return {chosen:p.cues.map(x=>x.slot),plan:p.state,text:subtitleLayout.vtt(p).text,
  rendered:p.rendered,executed:p.executed};`});
    const text=r.content.find(x=>x.type==='text').text;
    assert.ok(!r.isError,text);
    assert.equal(r._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/nested too deep|\(cut:/);
    const v=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.deepEqual(v.chosen,['top','top']);
    assert.equal(v.plan,'planned');
    assert.equal(v.rendered,null);
    assert.equal(v.executed,false);
    assert.match(v.text,/WEBVTT[\s\S]+00:00:01\.900 --> 00:00:03\.400 line:9%,start/);
  } finally { close(); }
});
