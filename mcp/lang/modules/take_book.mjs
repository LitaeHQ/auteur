// Compose bounded revisions of authored creative cards, not scenes or scripts.
// Dependency seals are comparisons over caller-provided data, never signatures.
import { createHash } from 'node:crypto';
import { isProxy } from 'node:util/types';

const tags=['offline','creative handoff','revision','parallel authors','merge','dependencies','invalidate','shot book'];
const example=`const base=[
  {id:"stage",kind:"staging",body:{mark:[0,0,1]}},
  {id:"angle",kind:"camera",uses:["stage"],body:{lensDeg:45}}
];
const left=[{...base[0],body:{mark:[3,0,1]}},base[1]];
const right=[base[0],{...base[1],body:{lensDeg:55}}];
const joined=takeBook.merge(base,left,right);`;
export const api=[{
  name:'takeBook.check',sig:'takeBook.check(cards)',tags,
  returns:'{state, key, cards, issues, reviewNeeded, verified:null, executed:false}',
  summary:'Offline. Read 0–20 authored cards {id,kind,body,uses?,checkedAgainst?}. Check a dependency graph, fingerprint each card and all upstream authored inputs, and flag missing, stale or absent review marks. Copy a seal only after reviewing the recorded inputs yourself. Hashes compare text and numbers; they do not prove an author, a live result or that cards agree.',
  example:example+'\nreturn takeBook.check(base)',
},{
  name:'takeBook.compare',sig:'takeBook.compare(before,after)',tags,
  returns:'{state, changes, issues, beforeKey, afterKey, unchanged, verified:null, executed:false}',
  summary:'Offline. Show added, dropped, amended, dependency-changed, dependency-blocked and review-mark-only edits in two authored takes. Trace indirect dependency changes to edited, added or missing cards rather than all downstream review marks. No media or scene read.',
  example:example+'\nreturn takeBook.compare(base,left)',
},{
  name:'takeBook.merge',sig:'takeBook.merge(base,left,right,{resolve?}={})',tags,
  returns:'{state:"merged"|"conflict"|"invalid",conflicts,resolved,review,reviewMarksCleared,verified:null,executed:false}',
  required:['state','conflicts','resolved','review','reviewMarksCleared','verified'],
  summary:'Offline. Three-way merge whole authored cards. Keep disjoint changes and identical edits; never choose between overlapping edits silently or carry over stale downstream approval. Inspect conflicts; resolve is {cardID:{match:conflict.key,use:"base"|"left"|"right"|"drop"}}. A key pins the exact candidates. A broken merged dependency graph is invalid, not exportable.',
  example:example+'\nreturn joined',
},{
  name:'takeBook.page',sig:'takeBook.page(original,{from=0,limit=8,maxChars=5000}={})',tags,
  returns:'{key,count,from,next,json,verified:null,executed:false}',
  summary:'Read an original successful merge in the same script. Each page is a JSON string containing whole authored cards, bounded below the MCP string limit. Assemble using the common key and contiguous offsets. Review marks may be stale; inspect takeBook.check on the reassembled cards. No game, media, storage or permission implied.',
  example:example+'\nreturn JSON.parse(takeBook.page(joined).json)',
}];

const kinds=new Set(['brief','asset','staging','motion','camera','lighting','audio','edit','proof']);
const maxCards=20;
const flag=()=>({source:'authored-inputs-only',verified:null,executed:false});
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=v=>typeof v==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,23}$/.test(v)&&!Object.hasOwn(Object.prototype,v)&&v!=='prototype';
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const has=(v,k)=>Object.hasOwn(v,k);
const lex=(a,b)=>a<b?-1:a>b?1:0;
const sorted=v=>[...v].sort(lex);
const hash=(tag,value)=>createHash('sha256').update('auteur/take-book/v1/'+tag+'\n'+JSON.stringify(value)).digest('hex');

// Copy data descriptors without evaluating accessors or inherited methods.
// Sort object keys for the seal, but never reorder arrays of authored values.
function data(v,need,depth=0,budget={left:30000,chars:180000}) {
  need(--budget.left>=0 && depth<=14,'oversized or cyclic input');
  if(v===null || typeof v==='boolean' || Number.isFinite(v)) return v===0?0:v;
  if(typeof v==='string') {
    need(v.length<=2048 && (budget.chars-=v.length)>=0,'text budget exceeded');
    return v;
  }
  need(typeof v==='object'&&!isProxy(v),'use plain JSON only');
  const a=Array.isArray(v), p=Object.getPrototypeOf(v);
  need(a||!p||(!isProxy(p)&&Object.getPrototypeOf(p)===null&&
    typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function'),'use plain objects');
  const keys=Reflect.ownKeys(v);
  need(keys.length<=2048&&(!a||keys.length===v.length+1),'invalid collection');
  const out=a?[]:{};
  for(const k of a?keys:keys.every(k=>typeof k==='string')?sorted(keys):keys) {
    if(a&&k==='length') continue;
    need(typeof k==='string'&&k.length<=80&&(budget.chars-=k.length)>=0&&
      !['constructor','prototype','__proto__'].includes(k)&&(!a||k===String(out.length)),
      'invalid key, symbol or sparse array');
    const d=Object.getOwnPropertyDescriptor(v,k);
    need(d.enumerable&&has(d,'value'),'no hidden or computed inputs');
    out[k]=data(d.value,need,depth+1,budget);
  }
  return out;
}

function readBook(input,need) {
  const values=data(input,need);
  need(Array.isArray(values)&&values.length<=maxCards,'give 0–20 authored cards');
  const ordered=new Map();
  for(const v of values) {
    need(record(v)&&Object.keys(v).every(k=>['id','kind','body','uses','checkedAgainst'].includes(k))&&
      id(v.id)&&!ordered.has(v.id)&&kinds.has(v.kind)&&record(v.body),'invalid card ID, kind, body or duplicate');
    const {uses:inputs=[],checkedAgainst=null}=v;
    need(Array.isArray(inputs)&&inputs.length<=8&&inputs.every(id)&&new Set(inputs).size===inputs.length,
      v.id+' needs 0–8 unique dependency IDs');
    need(checkedAgainst===null||digest(checkedAgainst),'bad review seal for '+v.id);
    const card={id:v.id,kind:v.kind,body:v.body,uses:sorted(inputs),checkedAgainst};
    need(JSON.stringify(card).length<=4000,'card '+v.id+' exceeds 4000 JSON characters');
    ordered.set(v.id,card);
  }
  return new Map(sorted(ordered.keys()).map(k=>[k,ordered.get(k)]));
}

const authored=card=>card&&({id:card.id,kind:card.kind,body:card.body,uses:card.uses});
const designKey=card=>card?hash('card',authored(card)):null;
const bookKey=cards=>hash('book',[...cards.values()]);

function inspect(cards) {
  const rows=new Map(), seen=new Set(), active=[], cycles=new Set(), issues=[];
  const needReview=[];
  function walk(id) {
    if(rows.has(id)) return rows.get(id);
    const card=cards.get(id);
    if(seen.has(id)) {
      // Normalize the starting point; comparisons are stable even if the
      // same cycle was revisited from a different dependent.
      const route=active.slice(active.indexOf(id)), at=route.indexOf(sorted(route)[0]);
      const cycle=[...route.slice(at),...route.slice(0,at),route[at]], key=cycle.join(' ');
      if(!cycles.has(key)) issues.push({kind:'cycle',cards:cycle});
      cycles.add(key);
      return null;
    }
    active.push(id); seen.add(id);
    const missing=card.uses.filter(k=>!cards.has(k));
    if(missing.length) issues.push({kind:'missing',id,uses:missing});
    const deps=card.uses.map(k=>[k,cards.has(k)?walk(k):null]);
    seen.delete(id); active.pop();
    const key=designKey(card);
    const held=deps.filter(([,v])=>!v?.seal).map(([k])=>k);
    const seal=held.length?null:hash('basis',[key,deps.map(([k,v])=>[k,v.seal])]);
    const mark=seal===null?'blocked':card.checkedAgainst===null?'unmarked':
      card.checkedAgainst===seal?'matching':'stale';
    const upstream=seal?sorted(new Set(deps.flatMap(([k,v])=>[
      ...(v.mark==='matching'?[]:[k]),...v.upstreamReview,
    ]))):[];
    const row={id,kind:card.kind,mark,key,seal,
      ...(held.length&&{held}),...(upstream.length&&{upstreamReview:upstream})};
    // Keep an empty private list so ancestors can traverse it without
    // touching display objects.
    const internal={...row,upstreamReview:upstream};
    rows.set(id,internal);
    if(mark!=='matching') needReview.push(id);
    return internal;
  }
  for(const id of cards.keys()) walk(id);
  const reviewNeeded=sorted(needReview);
  return {...flag(),state:issues.length?'blocked':!cards.size?'empty':reviewNeeded.length?'needs_review':'matching_marks',
    key:bookKey(cards),reviewNeeded,issues,cards:[...cards.keys()].map(id=>{
      const {upstreamReview,...row}=rows.get(id);
      return {...row,...(upstreamReview.length&&{upstreamReview})};
    })};
}

function compare(before,after) {
  const a=inspect(before),b=inspect(after);
  const old=new Map(a.cards.map(r=>[r.id,r])),fresh=new Map(b.cards.map(r=>[r.id,r]));
  const ids=sorted(new Set([...before.keys(),...after.keys()]));
  const changed=new Set(ids.filter(id=>old.get(id)?.key!==fresh.get(id)?.key));
  function upstream(id) {
    const touched=new Set([id]), stack=[id], hits=new Set();
    while(stack.length) {
      const current=stack.pop();
      for(const parent of [...(before.get(current)?.uses??[]),...(after.get(current)?.uses??[])]) if(!touched.has(parent)) {
        touched.add(parent); stack.push(parent);
        if(changed.has(parent)||!after.has(parent)) hits.add(parent);
      }
    }
    return sorted(hits);
  }
  const changes=[];
  for(const id of ids) {
    const x=old.get(id),y=fresh.get(id);
    const change=!x?'added':!y?'dropped':x.key!==y.key?'authored':
      x.seal!==y.seal?y.seal?'dependency_changed':'dependency_blocked':
      before.get(id).checkedAgainst!==after.get(id).checkedAgainst?'review_mark':null;
    if(change) {
      const cause=upstream(id);
      changes.push({id,change,from:x?.mark??null,to:y?.mark??null,...(cause.length&&{upstream:cause})});
    }
  }
  return {...flag(),state:a.issues.length||b.issues.length?'blocked':'compared',
    beforeKey:a.key,afterKey:b.key,changes,unchanged:ids.length-changes.length,
    issues:{before:a.issues,after:b.issues}};
}

export function install({GtaError,E}) {
  const need=(ok,why)=>{if(!ok) throw new GtaError('takeBook: '+why);};
  const get=v=>readBook(v,need);
  const workspace=new WeakMap(), fallback={};
  const session=()=>E?.als?.getStore()??fallback;
  function merge(base,left,right,options={}) {
    const a=get(base),l=get(left),r=get(right), opts=data(options,need);
    need(record(opts)&&Object.keys(opts).every(k=>k==='resolve'),'only resolve options are accepted');
    const {resolve={}}=opts;
    need(record(resolve)&&Object.keys(resolve).length<=maxCards,'use a conflict resolution object');
    const reviewInputs=[inspect(a),inspect(l),inspect(r)];
    const originalIssues=reviewInputs.flatMap((x,i)=>x.issues.map(issue=>({book:['base','left','right'][i],...issue})));
    const shape={...flag(),conflicts:[],resolved:[],review:null,reviewMarksCleared:[]};
    if(originalIssues.length) return {...shape,state:'invalid',inputIssues:originalIssues};
    const ids=sorted(new Set([...a.keys(),...l.keys(),...r.keys()]));
    need(ids.length<=36,'split revisions with more than 36 distinct card IDs');
    const used=new Set(), chosen=new Map();
    for(const id of ids) {
      const old=a.get(id)??null, one=l.get(id)??null, two=r.get(id)??null;
      const [x,y,z]=[old,one,two].map(designKey);
      let card;
      if(y===z) card=one;
      else if(y===x) card=two;
      else if(z===x) card=one;
      else {
        const key=hash('conflict',[id,old,one,two]);
        if(!has(resolve,id)) {
          shape.conflicts.push({id,key,type:one&&two?(old?'competing_edits':'competing_additions'):'edit_delete',
            options:[...(old?['base']:[]),...(one?['left']:[]),...(two?['right']:[]),'drop']});
          continue;
        }
        const c=resolve[id], choices={base:old,left:one,right:two,drop:null};
        need(record(c)&&Object.keys(c).length===2&&has(c,'match')&&has(c,'use')&&c.match===key&&
          typeof c.use==='string'&&has(choices,c.use)&&(choices[c.use]||c.use==='drop'),
          'resolution does not match these exact candidates for '+id);
        used.add(id);
        card=choices[c.use];
        shape.resolved.push({id,use:c.use});
      }
      if(!card) continue;
      const review=[old,one,two].map(c=>c?.checkedAgainst??null);
      // An absent card is not an explicit review removal for its surviving
      // sibling. Clear differing edits to a review mark conservatively.
      let checkedAgainst;
      if(used.has(id)) checkedAgainst=card.checkedAgainst;
      else if(!one||!two) checkedAgainst=card.checkedAgainst;
      else {
        const [u,v,w]=review;
        if(v===w) checkedAgainst=v;
        else if(v===u) checkedAgainst=w;
        else if(w===u) checkedAgainst=v;
        else {checkedAgainst=null;shape.reviewMarksCleared.push(id);}
      }
      chosen.set(id,{...card,checkedAgainst});
    }
    need(Object.keys(resolve).every(id=>used.has(id)),'remove resolutions for cards with no conflict');
    if(shape.conflicts.length) return {...shape,state:'conflict'};
    if(chosen.size>maxCards) return {...shape,state:'invalid',reason:'merged book exceeds 20 cards'};
    const review=inspect(chosen), state=review.issues.length?'invalid':'merged';
    const out={...shape,state,
      review:{key:review.key,state:review.state,count:chosen.size,
        reviewNeeded:review.reviewNeeded,issues:review.issues}};
    if(state==='merged') workspace.set(out,{key:review.key,cards:[...chosen.values()],session:session()});
    return out;
  }

  function page(original,options={}) {
    const box=workspace.get(original), o=data(options,need);
    need(box&&box.session===session(),'keep the original successful merge in this script');
    need(record(o)&&Object.keys(o).every(k=>['from','limit','maxChars'].includes(k)),'only from, limit, maxChars supported');
    const {from=0,limit=8,maxChars=5000}=o, count=box.cards.length;
    need(Number.isInteger(from)&&from>=0&&(count===0?from===0:from<count)&&
      Number.isInteger(limit)&&limit>=1&&limit<=12&&Number.isInteger(maxChars)&&maxChars>=4100&&maxChars<=5500,
      'from must select an available card; limit 1–12; maxChars 4100–5500');
    let json='[', i=from;
    for(;i<count&&i-from<limit;i++) {
      const value=JSON.stringify(box.cards[i]), sep=i===from?'':',';
      if(json.length+value.length+sep.length+1>maxChars) break;
      json+=sep+value;
    }
    return {...flag(),key:box.key,count,from,next:i<count?i:null,json:json+']'};
  }

  return {globals:{takeBook:{check:cards=>inspect(get(cards)),
    compare:(a,b)=>compare(get(a),get(b)),merge,page}}};
}
