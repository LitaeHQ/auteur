import test from 'node:test';
import assert from 'node:assert/strict';
import {API} from '../../mcp/lang/api.mjs';
import {planScene} from '../../mcp/lang/modules/plan.mjs';
import {contracts} from '../../mcp/lang/modules/contracts.mjs';
import {install} from '../../mcp/lang/modules/workbench.mjs';

const names=['workbench.find','workbench.rehearse','workbench.read','workbench.repair','workbench.read'];
const options={readOnly:true,requireUndo:true};

test('workbench contracts are offline; details do not replace original reports',()=>{
  const p=planScene(names,options,API);
  assert.equal(p.state,'draft');
  assert.deepEqual(p.preflight,[]);
  assert.deepEqual(p.finally,[]);
  assert.deepEqual(p.steps.map(x=>x.use),names);
  assert.ok(p.steps.every(x=>x.effect==='offline'));
  assert.deepEqual(p.steps.map(x=>x.inputSteps??null),[null,null,[2],[2],[4]]);
  const ctx=install({GtaError:Error});
  const info=contracts({...ctx,GtaError:Error},API,names);
  assert.deepEqual(info.unresolved,[]);
  assert.equal(info.available.length,4);
  assert.ok(info.available.every(x=>x.guide?.proof && !x.guide.blockers));
  assert.equal(planScene(names,options,API.filter(a=>a.name!=='workbench.repair')).state,'blocked');
  assert.equal(planScene(['workbench.tweak'],options,API).state,'blocked');
});
