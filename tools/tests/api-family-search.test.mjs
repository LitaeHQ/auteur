import test from 'node:test';
import assert from 'node:assert/strict';
import {ready,search} from '../../mcp/knowledge/index.mjs';

const api=(q,limit=8)=>search(q,{kinds:'api',limit});
const family=h=>h.name.split('.')[0];
test('complete author-facing API families outrank related tags in growing method lists',async()=>{
  await ready();
  for(const [q,expect] of [['first take proxy review','firstTake'],['first-look handoff','firstLook'],
    ['review relay','reviewRelay'],['camera editorial proxy review','cameraEditorial']]){
    const h=api(q,1);
    assert.equal(h.length,1,q);
    assert.equal(family(h[0]),expect,q);
  }
  assert.equal(api('first take schema',1)[0].name,'firstTake.schema');
  assert.equal(api('reviewRelay.wirePage',1)[0].name,'reviewRelay.wirePage');
});
test('unqualified API ties offer different families without reranking any superior match',async()=>{
  await ready();
  const h=api('proxy review');
  assert.ok(new Set(h.slice(0,4).map(family)).size>=3);
  assert.ok(h.every((v,i)=>!i||v.score<=h[i-1].score));
  const scoped=api('camera editorial proxy review');
  assert.ok(scoped.slice(0,4).every(r=>family(r)==='cameraEditorial'));
  assert.equal(search('review relay',{limit:8}).some(h=>h.kind==='api'&&family(h)==='reviewRelay'),false,
    'explicit API query ranking must not change the mixed catalogue');
});
