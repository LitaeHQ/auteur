import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { install as block } from '../../mcp/lang/modules/blocking.mjs';
import { install as solver } from '../../mcp/lang/modules/blocking_solver.mjs';

const blocking=block({GtaError:Error}).globals.blocking;
const {solveMarks}=solver({GtaError:Error,globals:{blocking}}).into.blocking;
const input={
  origin:[10,20,2],headingDeg:90,clearanceM:.2,
  spots:{left:[-2,0,0],right:[2,0,0],aisle:[0,2,0],wing:[-2,3,0]},
  roles:{
    host:{allowed:['left','right'],prefer:[2,0,0],face:'guest'},
    guest:{allowed:['right'],face:'host'},
    usher:{allowed:['aisle','wing'],turnDeg:25},
  },
  aisles:[{from:[0,-4],to:[0,4],widthM:1}],
  spacing:[{roles:['host','guest'],minM:3.8,maxM:4.2}],
};

test('reblock independently to preserve the aisle, the constrained guest and the eyeline direction',()=>{
  const r=solveMarks(input);
  assert.deepEqual(r.choices[0].assignment,{guest:'right',host:'left',usher:'wing'});
  assert.equal(r.feasible,1);
  assert.deepEqual(r.domains.usher,{eligible:['wing'],excluded:[{spot:'aisle',issues:['aisle 1']}]});
  assert.equal(r.choices[0].preferredShiftM,4);
  const p=blocking.plan(r.choices[0].spec);
  assert.equal(p.ok,true);
  assert.deepEqual(p.marks.host.pos,[10,18,2]);
  assert.equal(p.marks.host.headingDeg,0);
  assert.equal(p.marks.guest.headingDeg,180);
  assert.equal(p.marks.usher.headingDeg,115);
  assert.equal(r.executed,false);
  assert.equal(r.visualConfirmed,null);
});

test('world keep-outs stay in world space while an aisle moves with the set',()=>{
  const moved={...input,origin:[1,1,1],keepOut:[{pos:[-2,-1,1],radiusM:.25}]};
  const r=solveMarks(moved);
  assert.equal(r.state,'blocked');
  assert.equal(r.feasible,0);
  assert.deepEqual(r.choices,[]);
  assert.deepEqual(r.domains.usher.excluded,[
    {spot:'aisle',issues:['aisle 1']},{spot:'wing',issues:['keepOut 1']},
  ]);
  assert.equal(solveMarks({...moved,origin:[60,50,5]}).feasible,1);
});

test('exact ranked assignments, not a greedy nearest choice or a claim that the cast was found',()=>{
  const r=solveMarks({origin:[0,0,0],spots:{a:[0,0,0],b:[2,0,0],c:[4,0,0]},
    roles:{mate:{prefer:[3.8,0,0]},lead:{prefer:[.2,0,0]}}});
  assert.equal(r.source,'provided');
  assert.equal(r.feasible,6);
  assert.deepEqual(r.choices.map(x=>[x.assignment,x.preferredShiftM]),[
    [{lead:'a',mate:'c'},.4],[{lead:'a',mate:'b'},2],[{lead:'b',mate:'c'},2],
  ]);
  const reversed=solveMarks({origin:[0,0,0],spots:{c:[4,0,0],a:[0,0,0],b:[2,0,0]},
    roles:{lead:{prefer:[.2,0,0]},mate:{prefer:[3.8,0,0]}}});
  assert.deepEqual(r,reversed);
});

test('blocked reports distinguish unreachable preferences, jointly used spots, spacing and overlapping radii',()=>{
  const r=solveMarks({origin:[0,0,0],spots:{a:[0,0,0],b:[2,0,0]},roles:{
    one:{allowed:['a'],prefer:[0,0,0],maxShiftM:0},two:{allowed:['a']},three:{allowed:['b']},
  }});
  assert.equal(r.state,'blocked');
  assert.ok(r.rejected.usedSpot>0);
  const shift=solveMarks({...input,spacing:[],roles:{host:{allowed:['left'],prefer:[2,0,0],maxShiftM:1}}});
  assert.deepEqual(shift.domains.host.excluded,[{spot:'left',issues:['maxShiftM']}]);
  const gap=solveMarks({origin:[0,0,0],spots:{a:[0,0,0],b:[.2,0,2]},roles:{a:{},b:{}}});
  assert.equal(gap.feasible,0);
  assert.ok(gap.rejected.gap>0); // height does not remove a horizontal footprint conflict
  const space=solveMarks({...input,spacing:[{roles:['host','guest'],maxM:3}]});
  assert.equal(space.feasible,0);
  assert.ok(space.rejected.spacing>0);
});

test('the largest bounded search reports the full feasible count but only three choices',()=>{
  const spots=Object.fromEntries(Array.from({length:10},(_,i)=>['spot'+i,[i*3,0,0]]));
  const roles=Object.fromEntries(Array.from({length:6},(_,i)=>['actor'+i,{}]));
  const r=solveMarks({origin:[0,0,0],spots,roles});
  assert.equal(r.feasible,151200); // 10P6
  assert.equal(r.choices.length,3);
  assert.deepEqual(Object.values(r.choices[0].assignment),['spot0','spot1','spot2','spot3','spot4','spot5']);
});

test('strict expressions, actor references and shape bounds reject unsupported input',()=>{
  for(const s of [
    {...input,execute:true},
    {...input,spots:{...input.spots,off:[1,,1]}},
    {...input,roles:{host:{face:'missing'}}},
    {...input,roles:{host:{face:'host'}}},
    {...input,roles:{host:{face:'guest',turnDeg:10},guest:{}}},
    {...input,roles:{host:{allowed:['wing','wing']}}},
    {...input,roles:{host:{maxShiftM:3}}},
    {...input,spacing:[...input.spacing,{roles:['guest','host'],minM:2}]},
    {...input,aisles:[{from:[0,0],to:[0,0],widthM:1}]},
  ]) assert.throws(()=>solveMarks(s),/blocking.solveMarks/);
});

test('real disconnected MCP produces a canonical blocking spec with zero addon requests',{timeout:300000},async()=>{
  const endpoint='auteur-marks-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+endpoint:join(tmpdir(),endpoint);
  process.env.AUTEUR_DATA=join(tmpdir(),endpoint+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.match((await call('help',{goal:'blocking.solveMarks'})).content[0].text,/blocking\.solveMarks/);
    const r=await call('run',{code:`
      const p=blocking.solveMarks(${JSON.stringify(input)});
      return {ready:blocking.plan(p.choices[0].spec).ok,fit:p.choices[0].assignment,
        executed:p.executed,visualConfirmed:p.visualConfirmed};
    `});
    const text=r.content[0].text;
    assert.equal(!!r.isError,false,text);
    assert.equal(r._meta.requests,0);
    assert.deepEqual(JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n('))),{
      ready:true,fit:{guest:'right',host:'left',usher:'wing'},executed:false,visualConfirmed:null,
    });
  } finally { close(); }
});
