import {exhibit} from './prop-custody.mjs';
const rad=Math.PI/180;
function q(yaw){return [0,0,Math.sin(rad*yaw/2),Math.cos(rad*yaw/2)];}
export function wardrobe(){
  const p=exhibit(),guide=p.giver,guest=p.receiver;
  const F=24000,D=1001,fps='24000/1001';
  for(const a of [guide,guest]){
    a.clock.fps=fps;
    for(const t of Object.values(a.takes)){
      t.rig.shoulderL={parent:'root',offset:[-.18,-.21,.43]};
      t.rig.shoulderR={parent:'root',offset:[.18,-.21,.43]};
      t.frames=t.frames.map(w=>({...w,atS:Math.round(w.atS*24)*D/F}));
      if(a===guide){
        for(const [i,w] of t.frames.entries())w.rotations.root=q([0,24,24,58,58][i]);
      }
    }
    for(const v of Object.values(a.venues))if(v.rig)v.rig=Object.values(a.takes)[0].rig;
  }
  const scene={...p.scene,name:'Roving museum guide',clock:{fps,frames:12,firstFrame:60}};
  for(const [k,v] of Object.entries(scene.actors)){
    v.starts=[60];
    v.witnessJoints=k==='courier'?['shoulderL','shoulderR','grip']:['grip'];
  }
  scene.beats=[{id:'presence',actor:'courier',partner:'conservator',fromFrame:64,byFrame:69,holdFrames:1,distanceM:[1,2.2]}];
  const outfit={actor:'courier',pins:{left:{joint:'shoulderL'},right:{joint:'shoulderR'}},
    cloth:{size:[.36,.55],grid:[4,5],stepMs:10,maxStretch:.30,dampTailMs:40},
    spheres:{torso:{actor:'courier',joint:'root',offset:[0,.16,.16],radiusM:.13},
      other:{actor:'conservator',joint:'root',offset:[0,0,.2],radiusM:.12}},
    limits:{maxPinErrorM:.021,clearanceM:.004}};
  return {guide,guest,scene,outfit};
}
