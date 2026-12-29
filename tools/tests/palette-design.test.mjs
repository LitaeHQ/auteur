// Pure supplied reference swatches and one real disconnected MCP. No target, editing or media.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { design } from '../../mcp/lang/modules/palette_design.mjs';
import { describeSwatch, parseColour } from '../../mcp/lang/modules/materials.mjs';

const slot='auteur-palette-design-'+randomUUID();
process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+slot:join(tmpdir(),slot);
process.env.AUTEUR_DATA=join(tmpdir(),slot+'-absent');
process.env.AUTEUR_BENCH='1';

const texture=(id,colors,weight=1)=>({id,colors,weight,route:'texture_swatch'});
const light=(id,colors)=>({id,colors,route:'emissive_constant'});
const retained=(id)=>({id,route:'retain'});
const binding=(id,a,b,value='different')=>({id,pair:[a,b],binding:value});
const sample=(role,option,rgb)=>({role,...(option===undefined?{}:{option}),rgb});
const use=(r)=>r.requests.map(({role,color})=>[role,color]);
const fixture=()=>({
  roles:[texture('middle',['pink','purple'],4),texture('endcap',['magenta','blue']),retained('control')],
  rules:[binding('separate','middle','endcap')],
});

test('pick different source models jointly rather than treating aliases as distinct',()=>{
  const spec=fixture(), r=design(spec);
  assert.equal(r.state,'planned');
  assert.equal(r.score,1);
  assert.deepEqual(use(r),[['middle','pink'],['endcap','blue']]);
  assert.deepEqual(r.controlRoles,['control']);
  assert.deepEqual(r.requests[0].nominal,
    {type:'source-model',model:describeSwatch(parseColour('magenta','test',Error)).model,labels:['pink','hotpink','magenta']});
  assert.equal(r.visualConfirmed,null);
  assert.equal(r.isolationConfirmed,null);
  assert.equal(r.executed,false);
  const c=design({roles:[texture('middle',['pink','hotpink','magenta']),texture('endcap',['pink'])],rules:spec.rules});
  assert.equal(c.state,'blocked');
  assert.equal(c.combinations,1);
  assert.deepEqual(c.rules[0].counts,{within:0,outside:1,unknown:0});
  assert.deepEqual(c.requests,[]);
});

test('declared equal source, exact emissive request and retained control never imply equal appearance',()=>{
  const r=design({
    roles:[texture('one',['cyan']),texture('two',['blue']),light('rim',['#0444FF']),light('badge',['#0444FF']),
      retained('glass-control')],
    rules:[binding('match-glass','one','two','same'),binding('match-constants','rim','badge','same')],
  });
  assert.equal(r.state,'planned');
  assert.equal(r.requests[0].nominal.model,r.requests[1].nominal.model);
  assert.deepEqual(r.requests[2].nominal.rgb,r.requests[3].nominal.rgb);
  assert.ok(!r.requests.some(x=>x.role==='glass-control'));
  assert.equal(r.visualConfirmed,null);
  // Two nominally different channels have no common binding equality type.
  assert.throws(()=>design({roles:[texture('one',['blue']),light('two',['blue'])],rules:[binding('not-comparable','one','two')]}),/same editable route/);
});

test('numeric constraints use only supplied comparable patch data; a missing reference is not a failed hue',()=>{
  const s={
    roles:[texture('tint',['pink','yellow']),retained('control')],
    rules:[{id:'separate-lightness',pair:['tint','control'],distance:{metric:'luma',min:100,max:100}}],
    reference:{name:'same-view',samples:[sample('tint',0,[165,165,165]),sample('control',undefined,[70,70,70])]},
  };
  const partial=design(s);
  assert.equal(partial.state,'needs-reference');
  assert.deepEqual(partial.rules[0].reading,{state:'unknown',missing:[{role:'tint',option:1}]});
  assert.deepEqual(partial.requests,[]);
  const complete=design({...s,reference:{...s.reference,samples:[...s.reference.samples,sample('tint',1,[170,170,170])]}});
  assert.equal(complete.state,'planned');
  assert.deepEqual(use(complete),[['tint','yellow']]);
  assert.equal(complete.rules[0].reading.distance,100);
  assert.equal(complete.reference,'same-view');
  assert.equal(complete.visualConfirmed,null);
  assert.throws(()=>design({...s,roles:[texture('tint',['pink','magenta']),retained('control')],
    reference:{...s.reference,samples:[...s.reference.samples,sample('tint',1,[200,200,200])]}}),/aliases cannot stand for different calibration/);
});

test('pairwise feasibility does not imply a joint design; encoded distance can hold colours close',()=>{
  const a=['one','two','three'];
  const r=design({roles:a.map(id=>texture(id,['pink','blue'])),rules:[
    binding('one-two','one','two'),binding('one-three','one','three'),binding('two-three','two','three'),
  ]});
  assert.equal(r.state,'blocked');
  assert.equal(r.reason,'no-joint-assignment');
  assert.ok(r.rules.every(r=>r.counts.within===2));
  assert.deepEqual(r.requests,[]);
  const d=design({
    roles:[light('neon',['white','cyan']),retained('control')],rules:[{id:'same-region',pair:['neon','control'],distance:{metric:'rgb',max:2}}],
    reference:{name:'paired',samples:[sample('neon',0,[250,250,250]),sample('neon',1,[0,80,81]),sample('control',undefined,[0,80,80])]},
  });
  assert.equal(d.state,'planned');
  assert.deepEqual(use(d),[['neon','cyan']]);
  assert.equal(d.rules[0].reading.distance,1);
});

test('tie-breaking is stable in input order and bound reuses no callbacks, raw refs or partial requests',()=>{
  const tie=design({roles:[texture('a',['pink','blue']),texture('b',['hotpink','yellow'])],rules:[binding('d','a','b')]});
  assert.deepEqual(use(tie),[['a','pink'],['b','yellow']]);
  const max=Array.from({length:8},(_,i)=>light('role-'+i,['white','black','cyan','blue','pink','red','green','yellow']));
  const blocked=design({roles:max});
  assert.equal(blocked.state,'blocked');
  assert.equal(blocked.reason,'choice-budget');
  assert.deepEqual(blocked.requests,[]);
  assert.equal(design({roles:max.map(r=>({...r,colors:r.colors.slice(0,4)}))}).state,'planned');
  let hit=0;
  assert.throws(()=>design({get roles(){hit++;return[];}}),/enumerable data/);
  assert.throws(()=>design(new Proxy({},{ownKeys(){hit++;return[];}})),/plain data/);
  assert.equal(hit,0);
  assert.throws(()=>design({roles:[{...retained('x'),colors:['pink']}] }),/retained control/);
  assert.throws(()=>design({roles:[light('x',[[.001,.002,.003]])]}),/exact reuse/);
  assert.throws(()=>design({roles:[light('x',['#FFFFFF00'])]}),/opaque/);
  assert.throws(()=>design({roles:[light('x',['blue']),light('y',['blue'])],rules:[{id:'x',pair:['x','y'],distance:{metric:'rgb',min:null}}]}),/ordered min/);
});

test('MCP: a novel reflective kiosk palette stays a draft with an untouched control', {timeout:300000}, async()=>{
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const help=await call('help',{goal:'materials.design'});
    assert.match(help.content[0].text,/Swatch aliases/);
    const r=await call('run',{code:[
      'const spec={roles:[{id:"centre-canopy",route:"texture_swatch",colors:["magenta","purple"]},',
      '{id:"side-panels",route:"texture_swatch",colors:["hotpink","cyan"]},',
      '{id:"untouched-counter",route:"retain"}],rules:[{id:"not-one-swatch",pair:["centre-canopy","side-panels"],binding:"different"}]}',
      'const plan=materials.design(spec)',
      'const contrast=materials.design({...spec,rules:[...spec.rules,{id:"separate-tones",pair:["centre-canopy","untouched-counter"],distance:{metric:"luma",min:20}}]})',
      'return {plan:plan.state,requests:plan.requests.map(r=>[r.role,r.color]),control:plan.controlRoles,effect:plan.visualConfirmed,',
      'executed:plan.executed,contrast:contrast.state,contrastRequests:contrast.requests}',
    ].join('\n')});
    const message=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,message);
    assert.equal(r._meta?.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(message);
    assert.ok(m,message);
    assert.deepEqual(JSON.parse(m[1]),{plan:'planned',requests:[['centre-canopy','magenta'],['side-panels','cyan']],
      control:['untouched-counter'],effect:null,executed:false,contrast:'needs-reference',contrastRequests:[]});
  } finally { close(); }
});
