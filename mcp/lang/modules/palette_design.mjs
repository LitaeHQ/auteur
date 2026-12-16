// Author groups of related material requests without binding or editing game
// entities. Use the same colour -> swatch source mapping as materials.palette.
import { isProxy } from 'node:util/types';
import { describeSwatch, parseColour } from './materials.mjs';

const ex='return materials.design({roles:[{id:"centre",route:"texture_swatch",colors:["pink","purple"]},{id:"ends",route:"texture_swatch",colors:["magenta"]},{id:"control",route:"retain"}],rules:[{id:"different",pair:["centre","ends"],binding:"different"}]})';
export const api=[{
  name:'materials.design', sig:'materials.design({roles, rules = [], reference?})',
  returns:'{state:"planned"|"needs-reference"|"blocked", source:"supplied", requests, controlRoles, rules, visualConfirmed:null, executed:false}',
  tags:['material design','palette authoring','swatches','alternate colours','colour planning','distinct swatch','contrast','controls'],
  summary:'Offline joint colour assignment for 1–8 roles. Ordered alternatives through texture_swatch or emissive_constant; retain roles are never edits. Set same/different nominal binding constraints or numeric RGB/encoded-luma distance from explicit supplied patch references. Finds the lowest weighted preference rank, or reports unresolved measurements/contradictions without a partial request. Swatch aliases can map to one source. No shader/instance binding, exposure/render prediction or writes. See docs/palette-design.md.',
  example:ex,
}];

const cap=65536, routes=['texture_swatch','emissive_constant','retain'];
const record=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const label=x=>typeof x==='string' && /^[a-z][a-z0-9-]{0,31}$/.test(x);
const number=(n,a,b)=>Number.isFinite(n) && n>=a && n<=b;
const int=(n,a,b)=>Number.isSafeInteger(n) && number(n,a,b);
const rounded=n=>+n.toFixed(5);
const encLuma=([r,g,b])=>.2126*r+.7152*g+.0722*b;
const compare=(a,b)=>a.findIndex((n,i)=>n!==b[i]);
const envelope=()=>({source:'supplied',executed:false,visualConfirmed:null,isolationConfirmed:null,limits:[
  'Nominal source choices and supplied patch values only. Two aliases can pick the same source; different models do not establish different rendered colours.',
  'Bind each named role and shader separately in a fresh materials.palette preview. Inspect untouched copies, rendered images, and scoped undo before claiming a take worked.',
]});

function copy(input,need) {
  let left=5000;
  function clone(v,d) {
    need(--left>=0 && d<=10,'input too large or cyclic');
    if (v===null || Number.isFinite(v)) return v;
    if (typeof v==='string') { need(v.length<=64,'text fields are limited to 64 characters'); return v; }
    need(typeof v==='object' && v!==null && !isProxy(v),'expected plain data');
    const arr=Array.isArray(v), proto=Object.getPrototypeOf(v);
    need(arr || proto===null || !isProxy(proto) && Object.getPrototypeOf(proto)===null,'expected a plain record');
    const ks=Reflect.ownKeys(v);
    if (arr) need(ks.pop()==='length' && ks.length===v.length && v.length<=64,'expected a dense bounded array');
    const out=arr?[]:Object.create(null);
    for (const [i,k] of ks.entries()) {
      const field=Object.getOwnPropertyDescriptor(v,k);
      need(typeof k==='string' && k.length<=32 && (!arr || k===String(i)) && field.enumerable && 'value' in field,
        'expected enumerable data fields');
      out[k]=clone(field.value,d+1);
    }
    return out;
  }
  return clone(input,0);
}

export function design(input,GtaError=Error) {
  const need=(ok,why)=>{ if (!ok) throw new GtaError('materials.design: '+why); };
  const fields=(o,ks,where)=>need(record(o) && Object.keys(o).every(k=>ks.includes(k)),'invalid '+where+' fields');
  const spec=copy(input,need);
  fields(spec,['roles','rules','reference'],'spec');
  const {roles,rules=[],reference}=spec;
  need(Array.isArray(roles) && roles.length>=1 && roles.length<=8,'use 1–8 roles');
  need(Array.isArray(rules) && rules.length<=16,'use up to 16 rules');

  const ids=new Map();
  const rolesWithOptions=roles.map((r,i)=>{
    fields(r,['id','route','colors','weight'],'role');
    need(label(r.id) && !ids.has(r.id) && routes.includes(r.route),'use distinct role IDs with a reviewed route');
    ids.set(r.id,i);
    if (r.route==='retain') {
      need(!Object.hasOwn(r,'colors') && !Object.hasOwn(r,'weight'),'a retained control cannot receive colour requests');
      return {...r,byInput:[],choices:[{key:'retained',rank:0,cost:0}]};
    }
    const {colors,weight=1}=r;
    need(Array.isArray(colors) && colors.length>=1 && colors.length<=8 && int(weight,1,16),'use 1–8 ordered colours and integer weight 1..16');
    const seen=new Set(), choices=[];
    const byInput=colors.map((color,rank)=>{
      need(typeof color==='string','use a named colour or #RRGGBB string for exact reuse');
      const parsed=parseColour(color,'materials.design',GtaError);
      need(parsed.rgba.every(x=>number(x,0,1)) && parsed.rgba[3]===1,'use opaque colours only');
      const link=r.route==='texture_swatch'?describeSwatch(parsed):null;
      const nominal=link ? {type:'source-model',model:link.model,labels:link.labels} : {type:'rgb-constant',rgb:parsed.rgba.slice(0,3).map(Math.fround)};
      const key=link?'s:'+link.model:'e:'+JSON.stringify(nominal.rgb);
      const option={key,rank,cost:rank*weight,color,nominal};
      if (!seen.has(key)) { seen.add(key); choices.push(option); }
      return option;
    });
    return {...r,byInput,choices};
  });

  // One caller-declared comparable reference set. Map calibration by true
  // nominal selection, so aliasing a source cannot attach two different
  // readings to the same role and source.
  const samples=new Map();
  const sampleKey=(role,opt)=>JSON.stringify([role,opt.key]);
  if (reference!==undefined) {
    fields(reference,['name','samples'],'reference');
    need(label(reference.name) && Array.isArray(reference.samples) && reference.samples.length<=64,'reference needs a label and at most 64 supplied patch samples');
    for (const s of reference.samples) {
      fields(s,['role','option','rgb'],'sample');
      const index=ids.get(s.role);
      need(index!==undefined && Array.isArray(s.rgb) && s.rgb.length===3 && s.rgb.every(n=>int(n,0,255)),'sample must name a role and three integer encoded RGB channels');
      const role=rolesWithOptions[index];
      const opt=role.route==='retain' ? (s.option===undefined ? role.choices[0] : null)
        : int(s.option,0,role.byInput.length-1) && role.byInput[s.option];
      need(opt,'sample option is the zero-based candidate, omitted only on a retained control');
      const k=sampleKey(index,opt);
      need(!samples.has(k),'one sample per role and nominal binding; aliases cannot stand for different calibration');
      samples.set(k,s.rgb);
    }
  }

  const ruleIds=new Set(), adjacent=rolesWithOptions.map(()=>[]);
  const compiled=rules.map((r,index)=>{
    fields(r,['id','pair','binding','distance'],'rule');
    need(label(r.id) && !ruleIds.has(r.id) && Array.isArray(r.pair) && r.pair.length===2 &&
      r.pair[0]!==r.pair[1] && r.pair.every(id=>typeof id==='string' && ids.has(id)),'rule needs an ID and two distinct roles');
    ruleIds.add(r.id);
    const [a,b]=r.pair.map(id=>ids.get(id)), hasBinding=Object.hasOwn(r,'binding'), hasDistance=Object.hasOwn(r,'distance');
    need(hasBinding || hasDistance,'choose a binding or distance requirement');
    if (hasBinding) need(['same','different'].includes(r.binding) && roles[a].route===roles[b].route && roles[a].route!=='retain',
      'compare nominal bindings only between roles using the same editable route');
    if (hasDistance) {
      const d=r.distance;
      fields(d,['metric','min','max'],'distance');
      const hi=d.metric==='luma'?255:Math.sqrt(3)*255;
      const min=Object.hasOwn(d,'min')?d.min:0, max=Object.hasOwn(d,'max')?d.max:hi;
      need(['luma','rgb'].includes(d.metric) && (Object.hasOwn(d,'min') || Object.hasOwn(d,'max')) &&
        number(min,0,hi) && number(max,min,hi),'distance requires luma or rgb, with a nonnegative ordered min and/or max');
    }
    function evaluate(x,y) {
      if (hasBinding && (x.key===y.key)!==(r.binding==='same')) return {state:'outside',reason:'binding'};
      if (!hasDistance) return {state:'within'};
      const u=samples.get(sampleKey(a,x)), v=samples.get(sampleKey(b,y));
      const sampleRequest=(i,opt)=>({role:roles[i].id,...(roles[i].route==='retain'?{}:{option:opt.rank})});
      if (!u || !v) return {state:'unknown',missing:[...(u?[]:[sampleRequest(a,x)]),...(v?[]:[sampleRequest(b,y)])]};
      const {metric,min=0,max=Infinity}=r.distance;
      const d=metric==='rgb'?Math.hypot(...u.map((n,k)=>n-v[k])):Math.abs(encLuma(u)-encLuma(v));
      return {state:d>=min-1e-9 && d<=max+1e-9 ? 'within' : 'outside',metric,distance:rounded(d)};
    }
    adjacent[a].push(index); adjacent[b].push(index);
    const counts={within:0,outside:0,unknown:0};
    for (const x of rolesWithOptions[a].choices) for (const y of rolesWithOptions[b].choices) counts[evaluate(x,y).state]++;
    return {id:r.id,a,b,evaluate,counts};
  });

  const base={...envelope(),reference:reference?.name??null,controlRoles:roles.filter(r=>r.route==='retain').map(r=>r.id)};
  const combinations=rolesWithOptions.reduce((n,r)=>n*r.choices.length,1);
  if (combinations>cap) return {...base,state:'blocked',reason:'choice-budget',combinations,limit:cap,requests:[],rules:[]};

  // All constraints are symmetric pair checks. Start with constrained small
  // domains, but tie break in original role/colour order, not search order.
  const order=rolesWithOptions.map((_,i)=>i).sort((a,b)=>
    rolesWithOptions[a].choices.length-rolesWithOptions[b].choices.length || adjacent[b].length-adjacent[a].length || a-b);
  const picked=Array(roles.length).fill(null);
  let best, uncertain, leaves=0;
  function pick(old,cost) {
    const ranks=picked.map(x=>x.rank);
    const first=old ? compare(ranks,old.ranks) : -1;
    return !old || cost<old.cost || (cost===old.cost && first>=0 && ranks[first]<old.ranks[first])
      ? {cost,ranks,chosen:[...picked]} : old;
  }
  function visit(depth,cost,unknown) {
    if (best && cost>best.cost) return;
    if (depth===order.length) {
      leaves++;
      if (unknown) uncertain=pick(uncertain,cost);
      else best=pick(best,cost);
      return;
    }
    const i=order[depth];
    for (const p of rolesWithOptions[i].choices) {
      picked[i]=p;
      let ruledOut=false, incomplete=unknown;
      for (const j of adjacent[i]) {
        const {a,b,evaluate}=compiled[j];
        if (!picked[a] || !picked[b]) continue;
        const v=evaluate(picked[a],picked[b]);
        if (v.state==='outside') { ruledOut=true; break; }
        if (v.state==='unknown') incomplete=true;
      }
      if (!ruledOut) visit(depth+1,cost+p.cost,incomplete);
    }
    picked[i]=null;
  }
  visit(0,0,false);
  const report=({id,a,b,evaluate,counts})=>({id,counts,...(best || uncertain ?
    {reading:evaluate((best??uncertain).chosen[a],(best??uncertain).chosen[b])} : {})});
  if (!best) return {...base,state:uncertain?'needs-reference':'blocked',reason:uncertain?'unmeasured-pairs':'no-joint-assignment',
    combinations,consideredLeaves:leaves,requests:[],rules:compiled.map(report)};
  return {...base,state:'planned',score:best.cost,combinations,consideredLeaves:leaves,
    requests:rolesWithOptions.flatMap((r,i)=>r.route==='retain'?[]:[{
      role:r.id,route:r.route,color:best.chosen[i].color,option:best.chosen[i].rank,nominal:best.chosen[i].nominal,
    }]),rules:compiled.map(report)};
}

export function install({GtaError}) {
  return {into:{materials:{design:spec=>design(spec,GtaError)}}};
}
