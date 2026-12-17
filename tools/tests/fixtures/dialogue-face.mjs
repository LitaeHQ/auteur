import {actor} from './actor-sight.mjs';
export function conversation(){
  const fps='24000/1001',guide=actor('Guide line',[-.7,0],0,fps),guest=actor('Listener', [.7,0],180,fps);
  const scene={name:'Gallery welcome',clock:{fps,frames:12,firstFrame:100},
    actors:{guide:{venue:'hall',sourceSpan:[0,12],starts:[100],root:'root',aim:'aim',forward:[1,0,0]},
      guest:{venue:'hall',sourceSpan:[0,12],starts:[100],root:'root',aim:'aim',forward:[1,0,0]}},
    beats:[{id:'orient',actor:'guide',partner:'guest',fromFrame:100,byFrame:102,holdFrames:1,distanceM:[1,2],actorFacingDeg:4}]};
  const voice={sampleRate:24000,frames:12000,rates:[40,30,30,30],accel:[800,650,650,650],
    roles:{narrator:[
      {id:'word',within:[2400,3300],holdFrames:900,shapes:['open']},
      {id:'sealed',within:[5470,5690],holdFrames:220,shapes:['closed']}
    ]}};
  const speaker={markers:{upper:[0,0,.16],lower:[0,0,0]},
    features:{gap:{a:'upper',b:'lower',axis:[0,0,1]}},
    controls:{jaw:{deltas:{lower:[0,0,-8]},ratePerS:24},seal:{deltas:{lower:[0,0,1]},ratePerS:24}}};
  const listener={markers:{upper:[0,0,.16],lower:[0,0,0],base:[0,0,0],brow:[0,8,0]},
    features:{gap:{a:'upper',b:'lower',axis:[0,0,1]},brow:{a:'brow',b:'base',axis:[0,0,1]}},
    controls:{jaw:{deltas:{lower:[0,0,-8]},ratePerS:24},brow:{deltas:{brow:[0,0,2.8]},ratePerS:20}}};
  const face={sampleRange:[0,12000],extraFitKeys:7,roles:{
    guide:{headJoint:'aim',mouthRole:'narrator',rig:speaker,mapping:[{feature:'gap',gainMm:[8,0,0,0],toleranceMm:.78,fitToleranceMm:.045}],
      closure:{feature:'gap',bandMm:[-.025,.05]}},
    guest:{headJoint:'aim',rig:listener,
      protected:[{id:'silence',fromSample:0,toSample:12000,bands:{gap:[.13,.20]}},
        {id:'listening',fromSample:4050,toSample:8100,bands:{brow:[1.1,1.3]}}]}
  }};
  return {guide,guest,scene,voice,face};
}
