import {actor} from './actor-sight.mjs';
const R=Math.PI/180;
const yaw=d=>[0,0,Math.sin(d*R/2),Math.cos(d*R/2)];
export function greeting(){
  const X=.58,A=actor('Curator greeting',[-X,0],0),B=actor('Visitor greeting',[X,0],180);
  for(const a of [A,B])for(const t of Object.values(a.takes)){
    t.rig.shoulder={parent:'root',offset:[0,0,.24]};
    t.rig.elbow={parent:'shoulder',offset:[.34,0,0]};
    t.rig.wrist={parent:'elbow',offset:[.34,0,0]};
    for(const f of t.frames)Object.assign(f.rotations,{shoulder:yaw(47),elbow:yaw(-94),wrist:yaw(47)});
  }
  const scene={name:'Greeting across the entry hall',clock:{fps:'24/1',frames:12},
    actors:{guide:{venue:'hall',sourceSpan:[0,12],starts:[0],root:'root',aim:'aim',forward:[1,0,0],witnessJoints:['wrist','heel']},
      guest:{venue:'hall',sourceSpan:[0,12],starts:[0],root:'root',aim:'aim',forward:[1,0,0],witnessJoints:['wrist','heel']}},
    beats:[{id:'orient',actor:'guide',partner:'guest',fromFrame:0,byFrame:2,holdFrames:1,distanceM:[1,2.1],actorFacingDeg:4}]};
  const axes=[{axis:[0,0,1],minDeg:-60,maxDeg:60}];
  const body=sign=>({root:'root',hand:'wrist',normal:[1,0,0],sign,
    controls:{shoulder:axes,elbow:axes,wrist:axes},protect:[{joint:'heel',positionM:.001,angleDeg:.05}],previewJoints:['shoulder','elbow']});
  const duet={range:[0,12],editRange:[3,9],hold:[4,8],clear:[{fromFrame:0,endFrame:3,minGapM:.17},{fromFrame:9,endFrame:12,minGapM:.17}],
    actors:{guide:body(1),guest:body(-1)},
    options:[
      {id:'wrong_normal',center:[[4,[0,0,1.24]],[7,[0,0,1.24]]],normal:[0,0,1]},
      {id:'welcome',center:[[4,[0,0,1.24]],[6,[0,.09,1.24]],[7,[0,0,1.24]]],normal:[1,0,0]}
    ],limits:{fitPositionM:.011,fitAngleDeg:3,gapM:.014,maxPalmMoveM:.25,repairKeys:2}};
  const proxy={view:{pos:[.12,-2.5,1.8],target:[0,0,1.16],fov:43},width:230,height:128,
    roles:{guide:{actor:'guide',joint:'root',min:[-.13,-.11,-.26],max:[.13,.11,.26],colour:'#6494e7'},
      guide_palm:{actor:'guide',joint:'wrist',min:[-.07,-.04,-.04],max:[.07,.04,.04],colour:'#81c4ff'},
      guide_upper:{actor:'guide',joint:'shoulder',min:[0,-.025,-.025],max:[.34,.025,.025],colour:'#81c4ff'},
      guide_lower:{actor:'guide',joint:'elbow',min:[0,-.024,-.024],max:[.34,.024,.024],colour:'#85adff'},
      guest:{actor:'guest',joint:'root',min:[-.13,-.11,-.26],max:[.13,.11,.26],colour:'#f4ab5c'},
      guest_palm:{actor:'guest',joint:'wrist',min:[-.07,-.04,-.04],max:[.07,.04,.04],colour:'#ffc657'},
      guest_upper:{actor:'guest',joint:'shoulder',min:[0,-.025,-.025],max:[.34,.025,.025],colour:'#ffd883'},
      guest_lower:{actor:'guest',joint:'elbow',min:[0,-.024,-.024],max:[.34,.024,.024],colour:'#f6be67'}}};
  return {guide:A,guest:B,scene,duet,proxy};
}
