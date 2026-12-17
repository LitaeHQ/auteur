import {actor} from './actor-sight.mjs';
function legs(r){
  for(const [k,s] of [['L',-1],['R',1]]){
    r['hip'+k]={parent:'root',offset:[.16*s,0,0]};
    r['knee'+k]={parent:'hip'+k,offset:[0,0,-.43]};
    r['ankle'+k]={parent:'knee'+k,offset:[0,0,-.43]};
    r['sole'+k]={parent:'ankle'+k,offset:[0,0,-.08]};
  }
  r.heel.offset=[0,0,-.94];
}
const axis=(minDeg,maxDeg,preferDeg)=>[{axis:[1,0,0],minDeg,maxDeg,preferDeg}];
export function readingBench(){
  const source=actor('Reader arrives at the bench',[0,0],0);
  for(const t of Object.values(source.takes)){
    legs(t.rig);for(const w of t.frames)w.root=[0,0,.94];
  }
  for(const v of Object.values(source.venues))v.cueMarks.ready[2]=1.34;
  const rigControl={};
  for(const k of ['L','R']){
    rigControl['hip'+k]=axis(-75,110,38);
    rigControl['knee'+k]=axis(-145,5,-72);
    rigControl['ankle'+k]=axis(-100,110,34);
  }
  const chair={id:'center_bench',origin:[0,-.16,.65],half:[.29,.29],floorZ:0,feet:{left:[-.16,.16],right:[.16,.16]},
    obstacles:[{id:'rear_brace',min:[-.28,-.35,-.65],max:[.28,-.22,-.13]}]};
  const preview={roles:{torso:{joint:'root',min:[-.14,-.095,-.08],max:[.14,.095,.34],colour:'#6494e7'},
    l_upper:{joint:'hipL',min:[-.035,-.036,-.43],max:[.035,.035,0],colour:'#89b6ff'},
    l_lower:{joint:'kneeL',min:[-.028,-.025,-.43],max:[.027,.023,0],colour:'#92c4ff'},
    r_upper:{joint:'hipR',min:[-.035,-.036,-.43],max:[.035,.035,0],colour:'#8bb9ff'},
    r_lower:{joint:'kneeR',min:[-.028,-.025,-.43],max:[.027,.023,0],colour:'#8cbcfd'},
    sole1:{joint:'soleL',min:[-.073,-.055,0],max:[.073,.115,.058],colour:'#e9b960'},
    seat:{min:[-.29,-.29,-.09],max:[.29,.29,0],offset:[0,-.16,.65],colour:'#8e8067'}},
    view:{pos:[1.9,-1.7,1.42],target:[0,0,.67],fov:48},width:220,height:124};
  const brief={venue:'hall',range:[0,12],editRange:[3,11],seated:[6,8],root:{joint:'root',forward:[0,1,0]},
    center:{joint:'root',offset:[0,.08,0]},feet:{left:{joint:'soleL',half:[.09,.17]},right:{joint:'soleR',half:[.09,.17]}},
    limbs:[{id:'left_thigh',a:'hipL',b:'kneeL',radiusM:.026},{id:'left_shin',a:'kneeL',b:'ankleL',radiusM:.024},
      {id:'right_thigh',a:'hipR',b:'kneeR',radiusM:.026},{id:'right_shin',a:'kneeR',b:'ankleR',radiusM:.024}],
    controls:rigControl,chairs:[{...structuredClone(chair),id:'unregistered_bench',feet:{left:[-.16,.34],right:[.16,.34]}},chair],
    preview,limits:{footM:.018,footAngleDeg:3,seatM:.01,rootM:.006,repairKeys:5}};
  return {source,brief};
}
