// Distinguish the receipts for a better plan, motion evidence, and cleanup.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('stdio: a better layout and a successful local undo do not prove a take', {timeout:300000}, async () => {
  const name = 'auteur-recovery-flow-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
  process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
  process.env.AUTEUR_BENCH = '1';
  const {call,close} = await import('../mcp-call.mjs');
  try {
    const r = await call('run', {code:`
      // Move an aisle layout forward to avoid a supplied keep-out around a stand.
      const wanted = {
        origin:[40,30,1], clearanceM:.1,
        marks:{anchorA:{offset:[-2,0,0]},anchorB:{offset:[2,0,0]},lead:{offset:[0,1,0]}}
      };
      const reference = blocking.plan(wanted);
      const scene = {...wanted, keepOut:[{pos:[40,31,1],radiusM:.5}]};
      const crowded = blocking.plan(scene);
      const fit = blocking.fit(scene,{shifts:[[0,0,0],[0,2,0]]});
      const layout = revision.compare(reference,fit.plan,{anchors:['anchorA','anchorB']});
      const box = {frame:{pos:fit.plan.marks.lead.pos,rot:[0,0,0]},min:[-.3,-.3,-1],max:[.3,.3,1]};
      const lens = {pos:[40,25,1],target:fit.plan.marks.lead.pos,fov:45};
      const angle = await sightlines.compare(box,[lens]);

      const trajectory = distance => continuity.analyse([0,distance].map((x,i) => ({
        startMs:100*i, endMs:100*i, poses:{
          lead:{pos:[40+x,33,1],rotDeg:[0,0,0]}
        }
      })),{
        always:[{role:'lead',metric:'travelM',max:4}],
        sequence:[{role:'lead',metric:'travelM',min:2}]
      });
      const first = recovery.assess({
        angle:{use:'sightlines.compare',report:angle},
        move:{use:'continuity.analyse',report:trajectory(6)}
      });
      const second = recovery.verify(first,{reports:{angle,move:trajectory(3)}});

      // Work on local stand-ins only. A complete journal is not a full readback.
      let actorMark = reference.marks.lead.pos;
      let control = 'original';
      const journal = intent.journal('aisle rehearsal');
      journal.add('mark',()=>{actorMark = reference.marks.lead.pos});
      journal.add('control',()=>{control = 'original'});
      actorMark = fit.plan.marks.lead.pos;
      control = 'unexpected';
      const controlDrift = recovery.assess({move:{use:'continuity.analyse',report:trajectory(3)}},{
        watch:{actorMark:{before:reference.marks.lead.pos,now:actorMark,target:fit.plan.marks.lead.pos,tol:.05},
               control:{before:'original',now:control}},
        journal:{token:journal.token,changes:journal.entries()},
      });
      const undo = await intent.undo(journal.token);
      const final = recovery.verify(controlDrift,{undo,readings:{actorMark}});
      const stages = a => a.stages.map(s => [s.id,s.state,s.reportedSource??null]);
      return {
        layout:[crowded.state,fit.state,fit.shift,layout.state,layout.roles.lead.errorM,layout.visualConfirmed],
        angle:[angle.state,angle.source,angle.reviewOrder,angle.rays],
        first:[first.state,first.decision,stages(first),first.stages[1].value,first.semanticVerdict],
        second:[second.state,second.decision,stages(second),second.gained,second.next.id],
        cleanup:[controlDrift.decision,undo.ok,undo.undone,final.replay,final.state,final.decision,
          final.readings.map(r=>[r.id,r.state]),final.semanticVerdict],
      };
    `});
    const text = r.content.find(x => x.type === 'text').text;
    assert.ok(!r.isError, text);
    assert.equal(r._meta.requests, 0);
    assert.match(text, /0 request\(s\) to the game carrying 0 native call\(s\)/);
    const out = JSON.parse(text.slice(text.indexOf('=> ') + 3, text.lastIndexOf('\n(')));
    assert.deepEqual(out, {
      layout:['blocked','planned',[0,2,0],'compared',0,null],
      angle:['planned','supplied',[0],0],
      first:['contradicted','check',[
        ['angle','inconclusive','supplied'],['move','contradicted','provided'],
      ],6,null],
      second:['inconclusive','check',[
        ['angle','inconclusive','supplied'],['move','observed','provided'],
      ],['move'],'angle'],
      cleanup:['revert',true,['control','mark'],true,'unconfirmed','stop',[
        ['actorMark','observed'],['control','inconclusive'],
      ],null],
    });
  } finally { close(); }
});
