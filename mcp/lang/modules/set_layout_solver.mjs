// Pick a coherent static set from finite authored alternatives. Geometry and
// support checks use setLayout.plan, not a second approximate collision model.
const tags=['scenery','set dressing','choose props','layout solver','support','inventory','clearance','prefab'];
const example='const base={anchors:{floor:{pos:[0,0,0]}},assets:{plinth:{model:"stand_model",source:"model",box:{min:[-.4,-.4,0],max:[.4,.4,1]}}}}; return setLayout.solve(base,{choices:{display:[{id:"near",prop:{asset:"plinth",anchor:"floor",offset:[0,2,0]}},{id:"far",cost:1,prop:{asset:"plinth",anchor:"floor",offset:[0,5,0]}}]}})';
export const api=[{
  name:'setLayout.solve', sig:'setLayout.solve(base, {choices, inventory?, maxChecks = 512})',tags,
  returns:'{state:"planned"|"partial"|"blocked"|"budget_exhausted",source:"provided",spec,selection,cost,proof,executed:false,visualConfirmed:null}',
  required:['state','source','spec','selection','proof','executed'],
  summary:'Offline. Choose one authored option per scene prop. Alternatives are {id,prop,cost?}, where prop is a setLayout definition. Respect fixed layout, reservations, fixed support dependencies and optional per-asset inventory. Lowest cost across the supplied choices; reports if search stops at its budget. An ordinary layout spec is returned for rebase/export, not spawning. See docs/set-layout-solver.md.',
  example,
}];

const named=s=>typeof s==='string' && /^[a-z][\w-]{0,31}$/i.test(s) && !(s in Object.prototype) && s!=='then';
const object=x=>x!==null && typeof x==='object' && !Array.isArray(x);
const fields=(x,keys)=>object(x) && Object.keys(x).every(k=>keys.includes(k));
const own=(x,k)=>Object.hasOwn(x,k);
const compare=(a,b)=>a<b?-1:a>b?1:0;
const int=(n,lo,hi)=>Number.isSafeInteger(n)&&n>=lo&&n<=hi;
const baseFields=['anchors','assets','props','keepOut','clearanceM'];
const propFields=['asset','anchor','offset','yawDeg','scale','on','insetM'];
const limitNote='Finite supplied choices and static model boxes only. No asset availability, floor, physical support, reachability, build execution or visual result.';

export function install({globals,GtaError}) {
  const need=(ok,why)=>{ if (!ok) throw new GtaError('setLayout.solve: '+why); };

  function solve(base, options) {
    need(fields(base,baseFields) && object(base.assets) && object(base.anchors) &&
      int(Object.keys(base.assets).length,1,32) && int(Object.keys(base.anchors).length,1,8),
      'give 1..8 setLayout anchors, 1..32 assets and optional fixed props');
    need(fields(options,['choices','inventory','maxChecks']),'give choices, optional inventory and maxChecks');
    const {choices,inventory={},maxChecks=512}=options;
    const fixed=base.props===undefined?{}:base.props;
    need(object(fixed) && Object.keys(fixed).length<=16,'up to 16 fixed props');
    need(object(choices) && Object.keys(choices).length>=1 && Object.keys(choices).length<=8,'use 1..8 named choice roles');
    need(int(maxChecks,1,2048),'maxChecks needs 1..2048 geometry checks');
    need(object(inventory) && Object.entries(inventory).every(([asset,count])=>
      own(base.assets,asset) && int(count,0,24)),'inventory limits need asset names and whole counts from 0 to 24');
    need(object(base.keepOut ?? {}) && Object.keys(base.keepOut ?? {}).length<=24,'use at most 24 keep-outs');
    const used=new Map();
    const names=[...Object.keys(fixed),...Object.keys(choices)];
    need(names.every(named) && new Set(names.map(s=>s.toLowerCase())).size===names.length,
      'prop and choice names must be distinct, ignoring case');
    const slots=new Map();
    const clone=structuredClone(base);
    // Resolve every candidate against the ordinary schema, even options later
    // pruned by inventory or cost. Temporarily omit support from these shape
    // validations; supported height and inset are checked with the real parent.
    const plan=globals.setLayout?.plan;
    need(typeof plan==='function','setLayout geometry planner is unavailable');
    const make=props=>({...clone,props});
    let schemaChecks=0;
    for (const [slot,domain] of Object.entries(choices)) {
      need(Array.isArray(domain) && domain.length>=1 && domain.length<=6,'each role needs 1..6 options');
      const ids=new Set();
      const choices=[...domain].map(o=>{
        need(fields(o,['id','prop','cost']) && named(o.id) && !ids.has(o.id.toLowerCase()) &&
          fields(o.prop,propFields) && int(o.cost===undefined?0:o.cost,0,10000),
          slot+' needs distinct option ids, full prop definitions and integer costs 0..10000');
        ids.add(o.id.toLowerCase());
        const prop=structuredClone(o.prop);
        const support=prop.on!==undefined;
        need(support ? typeof prop.on==='string' && names.includes(prop.on) && prop.on!==slot &&
          prop.offset?.[2]===0 && (prop.insetM===undefined || Number.isFinite(prop.insetM) && prop.insetM>=0 && prop.insetM<=30)
          : prop.insetM===undefined,'invalid support or inset for '+slot);
        const {on,insetM,...standalone}=prop;
        plan(make({[slot]:standalone}));
        schemaChecks++;
        return {id:o.id,prop,cost:o.cost??0};
      }).sort((a,b)=>a.cost-b.cost || compare(a.id,b.id));
      const on=choices[0].prop.on;
      need(choices.every(c=>c.prop.on===on),'all alternatives for '+slot+' must keep the same support role');
      slots.set(slot,{on, choices});
    }

    // Fixed geometry is necessarily present. A support dependency cannot
    // change a previously assigned pose: assign parents before children.
    const assigned=Object.entries(structuredClone(fixed)), ready=new Set(assigned.map(([key])=>key));
    const order=[];
    while (order.length<slots.size) {
      const next=[...slots].filter(([key,s])=>!ready.has(key) && (s.on===undefined || ready.has(s.on)))
        .sort(([a,x],[b,y])=>x.choices.length-y.choices.length || compare(a,b))[0];
      need(next,'choice support graph must be acyclic');
      order.push(next);
      ready.add(next[0]);
    }

    let best=null,checks=0,geometryRejected=0,stockRejected=0,costPruned=0,exhausted=false, firstProblem=null;
    const floors=[0];
    for (const [,s] of [...order].reverse()) floors.unshift(floors[0]+s.choices[0].cost);
    const chosen=[];
    const proof=()=>({schemaChecks,checks,geometryRejected,stockRejected,costPruned,
      optimal:!!best&&!exhausted,exhausted,lowerBoundCost:floors[0],maxChecks});
    const result=(state,reason)=>({state,reason,source:'provided',spec:best?.spec??null,selection:best?.selection??null,
      cost:best?.cost??null,proof:proof(),firstProblem,executed:false,worldClearance:null,visualConfirmed:null,limits:limitNote});

    const inStock=asset=>!own(inventory,asset) || (used.get(asset)??0)<inventory[asset];
    if (assigned.length) {
      const a=plan(make(Object.fromEntries(assigned)));
      schemaChecks++;
      if (!a.ok) {
        firstProblem={kind:'fixed_geometry',conflict:a.conflicts[0]??null};
        return result('blocked','fixed_layout_conflicts');
      }
    }
    for (const [slot,p] of assigned) {
      if (!inStock(p.asset)) {
        firstProblem={kind:'fixed_inventory',slot,asset:p.asset};
        return result('blocked','fixed_inventory_exceeded');
      }
      used.set(p.asset,(used.get(p.asset)??0)+1);
    }

    function search(depth,cost) {
      if (depth===order.length) {
        const usedAssets=new Set(assigned.map(([,p])=>p.asset));
        const spec=make(Object.fromEntries(assigned));
        spec.assets=Object.fromEntries(Object.entries(spec.assets).filter(([asset])=>usedAssets.has(asset)));
        best={spec,cost,selection:Object.fromEntries(chosen)};
        return;
      }
      const [slot,{choices}]=order[depth];
      for (const choice of choices) {
        const price=cost+choice.cost;
        // First visited result wins equal costs: support order is fixed,
        // with smaller domains first, then name, then option cost and id.
        if (best && price+floors[depth+1]>=best.cost) { costPruned++; continue; }
        const {asset}=choice.prop;
        if (!inStock(asset)) {
          stockRejected++;
          firstProblem??={kind:'inventory',slot,option:choice.id,asset};
          continue;
        }
        if (checks>=maxChecks) { exhausted=true; return; }
        checks++;
        assigned.push([slot,choice.prop]);
        const g=plan(make(Object.fromEntries(assigned)));
        if (g.ok) {
          used.set(asset,(used.get(asset)??0)+1);
          chosen.push([slot,{id:choice.id,asset,cost:choice.cost}]);
          search(depth+1,price);
          chosen.pop();
          used.set(asset,used.get(asset)-1);
        } else {
          geometryRejected++;
          firstProblem??={kind:'geometry',slot,option:choice.id,conflict:g.conflicts[0]??null};
        }
        assigned.pop();
        if (exhausted) return;
      }
    }
    search(0,0);
    if (exhausted) return result(best?'partial':'budget_exhausted','search_budget');
    if (!best) return result('blocked','no_compatible_assignment');
    return result('planned',null);
  }

  return {into:{setLayout:{solve}}};
}
