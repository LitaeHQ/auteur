// Plan bounded fictional lighting cues from authored additive responses.
// No lighting reads, world time/weather, capture, game controller or dispatch.
const tags=['light cues','relight','look','crossfade','lighting','power','colour','spill','control','cue design'];
const ex=`const p=lightCue.plan({durationS:5,
  base:{actor:[.16,.16,.16],wall:[.08,.08,.08]},
  fixtures:{rose:{levels:[0,.5,1],full:{actor:[.4,.09,.2],wall:[.01,.01,.01]}}},
  protect:{wall:{min:[.07,.07,.07],max:[.095,.095,.095]}},
  beats:[{id:"reveal",fromS:1,toS:3,
    patches:{actor:{min:[.35,.2,.24],max:[.4,.24,.3]}}}],
});`;
export const api=[{
  name:'lightCue.plan',
  sig:'lightCue.plan({durationS,base,fixtures,beats,protect={},baseline?,maxDraw?})',
  returns:'{state:"planned"|"blocked",source:"supplied-linear-response",scenes,keys?,fades?,failing?,executed:false,visualConfirmed:null}',
  required:['state','scenes','source','visualConfirmed'],
  tags,example:ex+'return p',
  summary:'Offline. Design joined holds and fades across 1–8 beats using 1–5 supplied dimmable fixtures and a linear RGB patch model. Protect independent patches, require authored tint/luma differences, cap combined draw and each fixture’s rise/fall rates, and return to the supplied baseline. Optimizes the whole score. No brightness prediction in the game, live validation, setter, or executable timeline. See docs/light-cue-score.md.',
},{
  name:'lightCue.frame', sig:'lightCue.frame(plan,atS)',tags,example:ex+'return lightCue.frame(p,0.5)',
  returns:'{state:"predicted",atS,phase,beat?,levels,patches,draw,executed:false,visualConfirmed:null}',
  required:['state','patches','levels','visualConfirmed'],
  summary:'Offline. Evaluate a time in the original successful lightCue.plan. Shows interpolated dimmer levels and modeled linear patch RGB, luma and clipped sRGB preview swatches. Swatches are synthetic, not images or calibrated display values.',
}];

const eps=1e-8, maxStates=1024, rgbCap=12;
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const named=s=>typeof s==='string'&&/^[a-z][\w-]{0,31}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const int=(n,a,b)=>Number.isInteger(n)&&num(n,a,b);
const vec=(v,lo,hi)=>Array.isArray(v)&&v.length===3&&[...v].every(n=>num(n,lo,hi));
const round=n=>+n.toFixed(7);
const clock=n=>+n.toPrecision(10);
const luma=([r,g,b])=>.2126*r+.7152*g+.0722*b;
const init={source:'supplied-linear-response',executed:false,visualConfirmed:null,lightControl:null};
const limits='Authored additive linear RGB response, static patches/fixtures and linear fades only. No actual source, color science of the game, tone mapping, imagery, exposure, spill, physical power or restoration verified.';

function better(score,current) {
  if(!current) return true;
  for(let i=0;i<score.length;i++) if(Math.abs(score[i]-current[i])>eps) return score[i]<current[i];
  return false;
}
function rgbSwatch(v) {
  const rgb=v.map(n=>{
    const f=Math.min(1,Math.max(0,n)), d=f<=.0031308?12.92*f:1.055*f**(1/2.4)-.055;
    return Math.round(d*255).toString(16).padStart(2,'0');
  });
  return '#'+rgb.join('');
}

export function install({GtaError}) {
  const originals=new WeakMap();
  const fail=(why)=>{throw new GtaError('lightCue: '+why);};
  const need=(ok,why)=>{if(!ok) fail(why);};
  const fields=(x,ks,label)=>need(plain(x)&&Object.keys(x).every(k=>ks.includes(k)),'unexpected '+label+' fields');

  function plan(input) {
    fields(input,['durationS','base','fixtures','beats','protect','baseline','maxDraw'],'score');
    const {durationS,base,fixtures,beats,protect={},baseline,maxDraw:requestedDraw}=structuredClone(input);
    need(num(durationS,.1,120),'durationS must be 0.1..120 seconds');
    need(plain(base)&&plain(fixtures),'base patches and fixtures need named maps');
    const patches=Object.keys(base).sort(), lamps=Object.keys(fixtures).sort();
    need(int(patches.length,1,6)&&patches.every(n=>named(n)&&vec(base[n],0,2)),
      'supply 1..6 named base linear RGB patches, each channel 0..2');
    need(int(lamps.length,1,5)&&lamps.every(named),'supply 1..5 named fixtures');
    const patchIndex=new Map(patches.map((n,i)=>[n,i]));
    const F=lamps.map(id=>{
      const f=fixtures[id];
      fields(f,['levels','full','draw','upPerS','downPerS'],id+' fixture');
      const {levels,full,draw=1,upPerS=1,downPerS=upPerS}=f;
      need(Array.isArray(levels)&&int(levels.length,1,8)&&[...levels].every((x,i)=>num(x,0,1)&&(!i||x>levels[i-1]+eps)),
        id+' needs 1..8 increasing distinct dimmer levels within 0..1');
      need(plain(full)&&Object.keys(full).length===patches.length&&patches.every(p=>Object.hasOwn(full,p)&&vec(full[p],0,2)),
        id+' must specify full, nonnegative linear RGB response 0..2 on every patch, including explicit zero');
      need(num(draw,.01,100)&&num(upPerS,.001,100)&&num(downPerS,.001,100),id+' draw and slew must be positive bounded numbers');
      return {id,levels,load:patches.map(p=>full[p]),draw,upPerS,downPerS};
    });
    const space=F.reduce((n,f)=>n*f.levels.length,1);
    need(space<=maxStates,'fixture level combinations may not exceed 1024; simplify the dimmer choices');
    const maxDraw=requestedDraw===undefined?F.reduce((n,f)=>n+f.draw,0):requestedDraw;
    need(num(maxDraw,0,500),'maxDraw must be between 0 and 500 modeled units');
    const initial=baseline===undefined?Object.fromEntries(lamps.map(n=>[n,0])):baseline;
    need(plain(initial)&&Object.keys(initial).length===lamps.length&&F.every(f=>
      Object.hasOwn(initial,f.id)&&f.levels.includes(initial[f.id])),'baseline must specify an available level for each fixture; default is all zero');

    function bands(map,label,prefs) {
      need(plain(map)&&Object.keys(map).every(p=>patchIndex.has(p)),label+' needs known patches');
      return Object.keys(map).sort().map(patch=>{
        const b=map[patch];
        fields(b,prefs?['min','max','prefer','weight']:['min','max'],label+' '+patch);
        const {min,max,prefer,weight=1}=b;
        need(vec(min,0,rgbCap)&&vec(max,0,rgbCap)&&min.every((v,i)=>v<=max[i]),label+' '+patch+' needs valid linear RGB bands');
        need((prefer===undefined||vec(prefer,0,rgbCap)&&prefer.every((v,i)=>v>=min[i]&&v<=max[i]))&&
          num(weight,.01,20)&&(b.weight===undefined||prefer!==undefined),label+' '+patch+' has an invalid preferred RGB or weight');
        return {patch,index:patchIndex.get(patch),min,max,prefer,weight};
      });
    }
    const eternal=bands(protect,'protect',false);
    need(Array.isArray(beats)&&int(beats.length,1,8),'supply 1..8 lighting beats');
    let t=0;
    const ids=new Set();
    const C=[...beats].map(b=>{
      fields(b,['id','fromS','toS','patches','relations'],'beat');
      const {id,fromS,toS,patches:goals={},relations=[]}=b;
      need(named(id)&&!ids.has(id),'each beat needs a distinct short name');
      ids.add(id);
      need(num(fromS,t,durationS)&&num(toS,fromS+.05-eps,durationS),'lighting holds must be ordered, disjoint and at least 0.05 s');
      t=toS;
      const chosen=bands(goals,id+' patches',true);
      need(Array.isArray(relations)&&relations.length<=4&&(chosen.length>0||relations.length>0||eternal.length>0),
        id+' needs at least one patch, relation, or inherited protection; up to four relations');
      const derived=[...relations].map(rel=>{
        fields(rel,['patches','minDeltaY','maxDeltaY'],id+' luma relation');
        const {patches:pair,minDeltaY=-rgbCap,maxDeltaY=rgbCap}=rel;
        need(Array.isArray(pair)&&pair.length===2&&[...pair].every(p=>patchIndex.has(p))&&pair[0]!==pair[1]&&
          num(minDeltaY,-rgbCap,rgbCap)&&num(maxDeltaY,minDeltaY,rgbCap),id+' needs two distinct luma patches and ordered delta bounds');
        return {pair,indices:pair.map(n=>patchIndex.get(n)),minDeltaY,maxDeltaY};
      });
      return {id,fromS,toS,chosen,derived};
    });
    const compose=levels=>{
      let draw=0;
      const samples=patches.map(n=>[...base[n]]);
      for(const [i,f] of F.entries()) {
        const a=levels[i];
        draw+=a*f.draw;
        if(!a) continue;
        for(let j=0;j<patches.length;j++) for(let k=0;k<3;k++) samples[j][k]+=a*f.load[j][k];
      }
      return {levels,samples,Y:samples.map(luma),draw};
    };
    const validate=(state,bs,links)=>{
      if(state.draw>maxDraw+eps) return {why:'draw',value:round(state.draw),limit:maxDraw};
      for(const {patch,index,min,max} of bs) for(let k=0;k<3;k++) {
        const value=state.samples[index][k];
        if(value<min[k]-eps||value>max[k]+eps) return {why:'patch',patch,channel:['R','G','B'][k],
          value:round(value),min:min[k],max:max[k]};
      }
      for(const {pair,indices,minDeltaY,maxDeltaY} of links) {
        const delta=state.Y[indices[0]]-state.Y[indices[1]];
        if(delta<minDeltaY-eps||delta>maxDeltaY+eps) return {why:'luma_delta',patches:pair,value:round(delta),
          min:minDeltaY,max:maxDeltaY};
      }
      return null;
    };

    const home=compose(lamps.map(n=>initial[n]));
    const failHome=validate(home,eternal,[]);
    if(failHome) return {...init,state:'blocked',scenes:[],failing:{phase:'baseline',...failHome},limits};
    const states=[];
    function enumerate(prefix,j) {
      if(j===F.length) {
        const x=compose(prefix);
        if(!validate(x,eternal,[])) states.push(x);
      } else for(const n of F[j].levels) enumerate([...prefix,n],j+1);
    }
    enumerate([],0);

    const scenes=[];
    const failAt=(phase,extra)=>({...init,state:'blocked',scenes,admissible:states.length,
      failing:{phase,...extra},limits});
    function travel(a,b,available) {
      let effort=0,required=0,limiting=null;
      for(let j=0;j<F.length;j++) {
        const delta=b[j]-a[j],d=Math.abs(delta);
        effort+=d;
        const t=d/(delta>0?F[j].upPerS:F[j].downPerS);
        if(t>required){required=t;limiting=F[j].id;}
      }
      return {ok:available===0?required===0:required<=available+1e-10,effort,required,limiting};
    }

    let layer=[{state:home,score:[0,0,0],prev:null}];
    for(const [i,b] of C.entries()) {
      const dt=b.fromS-(i?C[i-1].toS:0), next=[];
      let rejectedLook=null, fastestBlocked=null, fit=0;
      for(const state of states) {
        const rejected=validate(state,b.chosen,b.derived);
        if(rejected) {rejectedLook??=rejected;continue;}
        fit++;
        let look=0;
        for(const goal of b.chosen) if(goal.prefer) for(let k=0;k<3;k++)
          look+=goal.weight*(state.samples[goal.index][k]-goal.prefer[k])**2;
        let best=null;
        for(const node of layer) {
          const hop=travel(node.state.levels,state.levels,dt);
          if(!hop.ok) {
            if(!fastestBlocked||hop.required<fastestBlocked.required) fastestBlocked=hop;
            continue;
          }
          const score=[node.score[0]+look,node.score[1]+hop.effort,node.score[2]+state.draw*(b.toS-b.fromS)];
          if(better(score,best?.score)) best={state,score,prev:node};
        }
        if(best) next.push(best);
      }
      scenes.push({id:b.id,fromS:b.fromS,toS:b.toS,eligible:fit,reachable:next.length});
      if(!fit) return failAt('look',{id:b.id,example:rejectedLook});
      if(!next.length) return failAt('fade',{id:b.id,availableS:clock(dt),minimumS:clock(fastestBlocked.required),
        limiting:fastestBlocked.limiting});
      layer=next;
    }
    const endingSpace=durationS-C.at(-1).toS;
    let chosen=null,score=null,fastest=null;
    for(const node of layer) {
      const hop=travel(node.state.levels,home.levels,endingSpace);
      if(!hop.ok) {
        if(!fastest||hop.required<fastest.required) fastest=hop;
        continue;
      }
      const next=[node.score[0],node.score[1]+hop.effort,node.score[2]];
      if(better(next,score)) {chosen=node;score=next;}
    }
    if(!chosen) return failAt('return',{availableS:clock(endingSpace),minimumS:clock(fastest.required),
      limiting:fastest.limiting});
    const selected=[];
    for(let n=chosen;n.prev;n=n.prev) selected.unshift(n.state);
    const set=x=>Object.fromEntries(lamps.map((n,j)=>[n,x.levels[j]]));
    const inner=[{atS:0,state:home}], fades=[];
    function push(atS,state) {
      if(atS===inner.at(-1).atS) return; // identical state required for zero time
      inner.push({atS,state});
    }
    for(const [i,b] of C.entries()) {
      const a=i?C[i-1].toS:0, prev=i?selected[i-1]:home, state=selected[i];
      const hop=travel(prev.levels,state.levels,b.fromS-a);
      fades.push({to:b.id,fromS:a,toS:b.fromS,minimumS:clock(hop.required),limiting:hop.limiting});
      push(b.fromS,state);
      push(b.toS,state);
      Object.assign(scenes[i],{draw:round(state.draw)});
    }
    const last=travel(selected.at(-1).levels,home.levels,endingSpace);
    fades.push({to:'baseline',fromS:C.at(-1).toS,toS:durationS,minimumS:clock(last.required),limiting:last.limiting});
    push(durationS,home);
    const result={...init,state:'planned',durationS,scenes,
      keys:inner.map(k=>({atS:k.atS,levels:set(k.state)})),fades,admissible:states.length,
      score:{toneError:round(score[0]),totalDimmerChange:round(score[1]),holdDrawSeconds:round(score[2])},
      baseline:{modeled:true,levels:set(home),draw:round(home.draw)},maxDraw,limits};
    originals.set(result,{inner,durationS,C,compose,lamps,patches});
    return result;
  }

  function frame(receipt,atS) {
    const p=originals.get(receipt);
    need(p,'use the original successful lightCue.plan result from this script');
    need(num(atS,0,p.durationS),'sample time must be inside the take');
    const i=p.inner.findIndex(k=>k.atS>=atS);
    const b=p.inner[i],a=p.inner[i-1]??b,alpha=a===b?0:(atS-a.atS)/(b.atS-a.atS);
    const dim=a.state.levels.map((v,j)=>v+(b.state.levels[j]-v)*alpha);
    const S=p.compose(dim);
    const active=p.C.find(x=>atS>=x.fromS&&atS<x.toS);
    const phase=atS===0||atS===p.durationS?'baseline':active?'hold':'blend';
    return {...init,state:'predicted',phase,atS,beat:active?.id??null,
      levels:Object.fromEntries(p.lamps.map((n,j)=>[n,round(dim[j])])),draw:round(S.draw),
      patches:Object.fromEntries(p.patches.map((n,j)=>{
        const rgb=S.samples[j];
        return [n,{linearRGB:rgb.map(round),Y:round(S.Y[j]),swatch:rgbSwatch(rgb),swatchClipped:rgb.some(x=>x>1)}];
      })),
      limits};
  }
  return {globals:{lightCue:{plan,frame}}};
}
