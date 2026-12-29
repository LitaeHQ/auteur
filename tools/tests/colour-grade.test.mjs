import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {api,install} from '../../mcp/lang/modules/colour_grade.mjs';

const grade=install({GtaError:Error}).globals.grade;
const fixture=()=>Function(api[0].example.replace('return grade.fit(spec)','return spec'))();
const multiply=(matrix,v,bias)=>matrix.map((row,i)=>row.reduce((s,n,j)=>s+n*v[j],bias[i]));
const srgb=x=>255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055);
function matrixFixture({mode='matrix',bias=[0,0,0]}={}) {
  const shape=[[.82,.16,.07],[-.04,.93,.12],[.08,.1,.76]];
  const rows=[
    [.24,.09,.13],[.14,.42,.18],[.16,.22,.52],[.46,.17,.29],[.3,.51,.28],
    [.15,.14,.18],[.41,.36,.15],[.29,.21,.45],[.49,.33,.23],
  ];
  return {
    shape,bias,input:{
      encoding:'linear01',mode,fitTol8:.5,holdoutTol8:.5,
      domain:{min:[.08,.08,.08],max:[.65,.65,.65]},
      patches:rows.map((from,i)=>({id:'patch'+i,use:i<6?'fit':'holdout',from,to:multiply(shape,from,bias)})),
    },
  };
}

test('selects a linear-light balance and applies the same grade without reading or editing anything',()=>{
  const s=fixture(), before=structuredClone(s);
  const x=grade.fit(s);
  assert.equal(x.state,'matched');
  assert.equal(x.calibration.mode,'balance');
  assert.deepEqual(x.calibration.matrix,[[1.1,0,0],[0,.95,0],[0,0,1.05]]);
  assert.deepEqual(x.holdout.map(x=>x.maxError8),[0,0]);
  assert.ok(x.holdout.every(p=>p.improvement8>0&&p.improvement8===p.baselineMaxError8));
  assert.equal(x.headroom.state,'within');
  assert.deepEqual(grade.apply(x,{dress:[.2,.32,.4]}).swatches.dress.rgb,[.22,.304,.42]);
  assert.equal(grade.apply(x,{beyond:[.9,.2,.3]}).swatches.beyond.state,'outside-domain');
  assert.deepEqual(s,before);
  assert.equal(x.executed,false);
  assert.equal(x.visualConfirmed,null);
  assert.throws(()=>grade.apply({...x},{fake:[.3,.2,.4]}),/original matched/);
  x.calibration.matrix[0][0]=200;
  assert.equal(grade.apply(x,{dress:[.2,.32,.4]}).swatches.dress.rgb[0],.22);
});

test('holdout is never used to select a more complex grade after training',()=>{
  const s=fixture();
  s.fitTol8=8;
  s.holdoutTol8=.75;
  const x=grade.fit(s);
  assert.equal(x.state,'unmatched');
  assert.equal(x.calibration.mode,'exposure');
  assert.deepEqual(x.models.map(m=>m.mode),['exposure']);
  assert.ok(x.holdout.some(p=>p.state==='outside'));
  assert.throws(()=>grade.apply(x,{ring:[.2,.32,.4]}),/original matched/);
  const y=grade.fit({...s,mode:'balance'});
  assert.equal(y.state,'matched'); // an independently prespecified model could fit; auto did not shop on holdout
});

test('recovers off-axis channel mixing and an affine lift from independently varied training colors',()=>{
  for(const settings of [{},{mode:'affine',bias:[.025,-.03,.04]}]) {
    const {input,shape,bias}=matrixFixture(settings);
    const x=grade.fit(input);
    assert.equal(x.state,'matched');
    assert.deepEqual(x.calibration.matrix,shape);
    assert.deepEqual(x.calibration.bias,bias);
    assert.ok(x.calibration.determinant>.5);
    assert.ok(x.models[0].pivotRatio>.025);
    assert.deepEqual(x.holdout.map(v=>v.maxError8),[0,0,0]);
    const src=[.48,.21,.57], actual=grade.apply(x,{pin:src}).swatches.pin.rgb;
    assert.ok(actual.every((v,i)=>Math.abs(v-multiply(shape,src,bias)[i])<1e-7));
  }
});

test('checks unsampled RGB corners for exact affine headroom and refuses to clamp an invalid grade',()=>{
  const s=fixture();
  s.domain.max=[1,1,1];
  const r=grade.fit(s);
  assert.equal(r.state,'unmatched');
  assert.equal(r.reason,'domain-clips');
  assert.deepEqual(r.headroom.linearBounds,[[.055,1.1],[.0475,.95],[.0525,1.05]]);
  assert.ok(r.holdout.every(v=>v.state==='within'));
  const {input}=matrixFixture({mode:'affine',bias:[.025,-.03,.04]});
  input.domain.min=[0,0,0]; // exact negative bound appears at an unseen corner, not at a training patch
  const p=grade.fit(input);
  assert.equal(p.state,'unmatched');
  assert.equal(p.headroom.linearBounds[1][0],-.056);
  assert.throws(()=>grade.apply(r,{high:[.95,.4,.5]}),/original matched/);
});

test('independent control preserves deliberate colour and unusable endpoints do not pass',()=>{
  const s=fixture();
  s.patches.push({id:'protected-badge',use:'protect',from:[.35,.17,.21],tol8:1});
  const x=grade.fit(s);
  assert.equal(x.state,'unmatched');
  assert.equal(x.protectedColours[0].state,'outside');
  assert.ok(x.protectedColours[0].improvement8<0);
  assert.ok(x.holdout.every(p=>p.state==='within'));
  const f=fixture();
  f.patches[4].to=[.572,.437,1];
  const unknown=grade.fit(f);
  assert.equal(unknown.state,'inconclusive');
  assert.equal(unknown.holdout[0].reason,'endpoint-uninformative');
  const g=fixture();
  g.patches.push({id:'white-fail',use:'fit',from:[.55,.55,.55],to:[1,1,1]});
  const dropped=grade.fit(g);
  assert.equal(dropped.state,'matched');
  assert.deepEqual(dropped.excludedTraining,['white-fail']);
});

test('refuses colour directions not supported by training, repeated patches and undeclared profiles',()=>{
  const {input}=matrixFixture();
  const gray=input.patches.map((r,i)=>{
    const v=.12+.03*i;return {...r,from:[v,v,v],to:[v,v,v]};
  });
  const singular=grade.fit({...input,patches:gray});
  assert.equal(singular.state,'insufficient');
  assert.equal(singular.models[0].reason,'ill-conditioned-colour-training');
  const s=fixture();
  s.patches.at(-1).from=s.patches[0].from;
  assert.throws(()=>grade.fit(s),/source colour is repeated/);
  for(const x of [
    {...fixture(),encoding:'PQ'},
    {...fixture(),domain:{min:[.4,.4,.4],max:[.2,.2,.2]}},
    {...fixture(),patches:[...fixture().patches.slice(0,5)]},
    {...fixture(),mode:'guess'},
  ]) assert.throws(()=>grade.fit(x),/colour grade:/);
});

test('encoded input is solved in linear light, with reversible hex swatch formatting',()=>{
  const s=fixture();
  s.encoding='srgb8';
  s.domain={min:s.domain.min.map(srgb),max:s.domain.max.map(srgb)};
  s.patches=s.patches.map(p=>({...p,from:p.from.map(srgb),to:p.to.map(srgb)}));
  const result=grade.fit(s);
  assert.equal(result.state,'matched');
  assert.deepEqual(result.calibration.matrix,[[1.1,0,0],[0,.95,0],[0,0,1.05]]);
  const estimate=grade.apply(result,{cloth:'#6688aa'}).swatches.cloth;
  assert.match(estimate.hex,/^#[a-f0-9]{6}$/);
  assert.ok(estimate.rgb[0]>0x66&&estimate.rgb[1]<0x88&&estimate.rgb[2]>0xaa);
});

test('disconnected MCP selects a held-out grade and renders an explicitly proxy shot colour swatch',{timeout:300000},async()=>{
  const name='auteur-colour-grade-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.match((await call('help',{goal:'grade.fit'})).content[0].text,/grade\.fit/);
    const r=await call('run',{code:`
      const p=grade.fit(${JSON.stringify(fixture())});
      if(p.state!=='matched') return p;
      const color=grade.apply(p,{wall:[.22,.36,.4]}).swatches.wall.hex;
      const frame=playblast.sheet({boxes:{wall:{pos:[0,0,1],min:[-1,-.1,-.5],max:[1,.1,.5],colour:color}},
        view:{pos:[0,-6,2],target:[0,0,1],fov:48},frames:[{atS:0}],width:160,height:90});
      return {state:p.state,mode:p.calibration.mode,color,proxy:frame.image,visual:frame.visualConfirmed};
    `});
    const text=r.content.find(x=>x.type==='text')?.text;
    assert.equal(!!r.isError,false,text);
    assert.equal(r._meta.requests,0);
    assert.equal(r.content.filter(x=>x.type==='image'&&x.mimeType==='image/png').length,1);
    const o=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.deepEqual({...o,color:/^#[a-f0-9]{6}$/.test(o.color)},{
      state:'matched',mode:'balance',color:true,proxy:1,visual:null,
    });
  } finally { close(); }
});
